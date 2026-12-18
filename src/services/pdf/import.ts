import { File } from 'expo-file-system';

import { getString } from '@i18n/translations';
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

import { extractPdfBook } from './extract';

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
    const bytes = new Uint8Array(await new File(cachePath).arrayBuffer());

    let book: ReturnType<typeof extractPdfBook> | undefined;
    let jsError: unknown;
    try {
      book = extractPdfBook(bytes);
    } catch (error) {
      jsError = error;
    }

    if (!book?.chapters.length) {
      // The JS extractor is strict about streams/filters; the native
      // extractor (platform Inflater) copes with documents it rejects.
      try {
        const nativeBook = await NativeFile.extractPdfText(cachePath);
        const chapters = nativeBook.chapters.filter(
          chapter => chapter.text.trim().length > 0,
        );
        if (chapters.length) {
          book = {
            title: nativeBook.title || book?.title || '',
            author: nativeBook.author || book?.author || '',
            pages: nativeBook.pages || book?.pages || 0,
            chapters,
          };
        }
      } catch {
        // Keep the JS result/error below.
      }
    }

    if (!book) {
      throw jsError instanceof Error
        ? jsError
        : new Error(getString('pdfImport.corruptFile'));
    }
    const title =
      book.title.trim() ||
      filename.replace(/\.pdf$/i, '').trim() ||
      getString('pdfImport.untitled');

    if (!book.chapters.length) {
      throw new Error(getString('pdfImport.noReadableText'));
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
      progressText: getString('pdfImport.parts', {
        count: book.chapters.length,
      }),
      isRunning: false,
    }));
  } catch (error) {
    showToast(
      getString('pdfImport.importFailed'),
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
