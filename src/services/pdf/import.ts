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
 * Reads the text of a PDF the same way the previous native app did: the
 * platform extractor inflates the content streams and decodes the drawn
 * strings. The JavaScript extractor stays as a fallback for the documents the
 * native parser refuses.
 */
const readPdfBook = async (path: string): Promise<PdfBook> => {
  try {
    const native = await NativeFile.extractPdfText(path);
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
  } catch {
    // Fall through to the JavaScript extractor below.
  }
  const bytes = new Uint8Array(await new File(path).arrayBuffer());
  return extractPdfBook(bytes);
};

export const importPdf = async (
  { uri, filename }: EpubImportFile,
  setMeta: TaskProgressUpdater,
) => {
  setMeta(meta => ({ ...meta, isRunning: true, progress: 0 }));

  const cachePath = `${
    NativeFile.ExternalCachesDirectoryPath
  }/import-${Date.now()}.pdf`;
  try {
    await NativeFile.copyFile(uri, cachePath);
    const book = await readPdfBook(cachePath);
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
  } finally {
    if (await NativeFile.exists(cachePath)) {
      await NativeFile.unlink(cachePath).catch(() => {});
    }
  }
};
