import { File } from 'expo-file-system';

import type {
  EpubImportFile,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import { createImportProgressReporter } from '@services/epub/importProgress';
import {
  insertLocalHtmlChapter,
  insertLocalNovel,
} from '@services/local/insert';
import { showToast } from '@utils/showToast';
import NativeFile from '@modules/native-file';

import { extractPdfBook, type PdfBook } from './extract';

/**
 * Reads the text of a PDF. The platform extractor inflates the content
 * streams and decodes the drawn strings; it runs on a cached copy of the
 * document. The JavaScript extractor stays as a fallback for the documents the
 * native parser refuses (or when the native module is unavailable), so a
 * failure of either path never aborts the import on its own.
 */
const readPdfBook = async (uri: string): Promise<PdfBook> => {
  // Native path: copy the source into the cache and extract there.
  try {
    if (NativeFile && typeof NativeFile.copyFile === 'function') {
      const cachePath = `${
        NativeFile.ExternalCachesDirectoryPath
      }/import-${Date.now()}.pdf`;
      await NativeFile.copyFile(uri, cachePath);
      try {
        const native = await NativeFile.extractPdfText(cachePath);
        if (native?.chapters?.length) {
          return {
            title: native.title ?? '',
            author: native.author ?? '',
            pages: native.pages ?? 0,
            chapters: native.chapters.map(chapter => ({
              name: chapter.name,
              text: chapter.text,
            })),
          };
        }
      } finally {
        await NativeFile.unlink(cachePath).catch(() => {});
      }
    }
  } catch {
    // Fall through to the JavaScript extractor below.
  }

  const bytes = new Uint8Array(await new File(uri).arrayBuffer());
  return extractPdfBook(bytes);
};

export const importPdf = async (
  { uri, filename }: EpubImportFile,
  setMeta: TaskProgressUpdater,
) => {
  setMeta(meta => ({ ...meta, isRunning: true, progress: 0 }));

  try {
    const book = await readPdfBook(uri);
    const title =
      book.title.trim() ||
      filename.replace(/\.pdf$/i, '').trim() ||
      'Documento sin título';

    if (!book.chapters.length) {
      throw new Error(
        'Este documento no tiene texto legible (por ejemplo, un PDF escaneado).',
      );
    }

    const novelId = await insertLocalNovel(title, uri, undefined, book.author);

    const reportProgress = createImportProgressReporter(setMeta);
    for (let i = 0; i < book.chapters.length; i++) {
      const chapter = book.chapters[i];
      await insertLocalHtmlChapter(novelId, i, chapter.name, chapter.text);
      reportProgress(i + 1, book.chapters.length, chapter.name);
    }

    setMeta(meta => ({
      ...meta,
      progress: 1,
      progressText: `${book.chapters.length} partes`,
      isRunning: false,
    }));
  } catch (error) {
    showToast(
      'No se pudo importar el PDF',
      error instanceof Error ? error.message : String(error),
    );
    setMeta(meta => ({ ...meta, progress: 1, isRunning: false }));
    throw error;
  }
};
