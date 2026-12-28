import { getString } from '@i18n/translations';
import type {
  EpubImportFile,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import { createImportProgressReporter } from '@services/epub/importProgress';
import {
  insertLocalHtmlChapter,
  insertLocalNovel,
  insertLocalRichChapter,
  textToHtml,
} from '@services/local/insert';
import { NOVEL_STORAGE } from '@utils/Storages';
import { showToast } from '@utils/showToast';
import { splitTextChapters } from '@services/local/textChapters';
import { registerKosyncDocument } from '@services/sync/kosync';
import NativeFile from '@modules/native-file';

import { extractPdfBookAsync, type PdfBook } from './extract';

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// Above this size even the yielding JS extractor would hold too much of
// the file in memory at once; the native extractor runs off-thread instead
// (text only, no images). Below it, extraction yields between pages so the
// UI stays responsive without losing illustrations or layout.
const JS_EXTRACT_MAX_BYTES = 48 * 1024 * 1024;
const BASE64_LOOKUP: Int16Array = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

/** Decodes base64 (as returned by the native readFileBase64) into bytes. */
export const decodeBase64ToBytes = (base64: string): Uint8Array => {
  const cleaned = base64.replace(/\s+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const dataLength = cleaned.length - padding;
  const output = new Uint8Array(((cleaned.length * 3) >> 2) - padding);
  let outputIndex = 0;

  for (let i = 0; i < dataLength; i += 4) {
    const remaining = dataLength - i;
    const v0 = BASE64_LOOKUP[cleaned.charCodeAt(i)] ?? 0;
    const v1 = BASE64_LOOKUP[cleaned.charCodeAt(i + 1)] ?? 0;
    const v2 =
      remaining > 2 ? BASE64_LOOKUP[cleaned.charCodeAt(i + 2)] ?? 0 : 0;
    const v3 =
      remaining > 3 ? BASE64_LOOKUP[cleaned.charCodeAt(i + 3)] ?? 0 : 0;
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;

    if (outputIndex < output.length) {
      output[outputIndex++] = (triple >> 16) & 0xff;
    }
    if (remaining > 2 && outputIndex < output.length) {
      output[outputIndex++] = (triple >> 8) & 0xff;
    }
    if (remaining > 3 && outputIndex < output.length) {
      output[outputIndex++] = triple & 0xff;
    }
  }

  return output;
};

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let result = '';
  // Chunk size must be a multiple of 3 so btoa padding only appears at the
  // very end; padding in the middle is rejected by Android's Base64 decoder.
  const chunkSize = 0x7ffe;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    let binary = '';
    for (const byte of chunk) {
      binary += String.fromCharCode(byte);
    }
    result += btoa(binary);
  }
  return result;
};

export const importPdf = async (
  { uri, filename }: EpubImportFile,
  setMeta: TaskProgressUpdater,
  options?: { ephemeral?: boolean },
) => {
  setMeta(meta => ({ ...meta, isRunning: true, progress: 0 }));

  const cachePath = `${
    NativeFile.ExternalCachesDirectoryPath
  }/import-${Date.now()}.pdf`;
  let coverPath: string | undefined;
  try {
    await NativeFile.copyFile(uri, cachePath);
    const fileSize = await NativeFile.fileSize(cachePath).catch(() => 0);

    let book: PdfBook | undefined;
    let jsError: unknown;
    if (fileSize <= JS_EXTRACT_MAX_BYTES) {
      // Read through the native module instead of expo-file-system: a bare
      // cache path (no file:// scheme) gets rejected by FileSystemFile.bytes().
      const bytes = decodeBase64ToBytes(
        await NativeFile.readFileBase64(cachePath),
      );
      try {
        book = await extractPdfBookAsync(bytes, fraction => {
          setMeta(meta => ({ ...meta, progress: fraction * 0.5 }));
        });
      } catch (error) {
        jsError = error;
      }
    }

    if (!book?.chapters.length) {
      // The JS extractor is strict about streams/filters; the native
      // extractor (platform Inflater) copes with documents it rejects.
      try {
        const nativeBook = await NativeFile.extractPdfText(cachePath);
        // Re-split the native plain text with the shared chapter detection
        // instead of trusting its fixed-size "Parte N" chunks.
        const nativeText = nativeBook.chapters
          .map(chapter => chapter.text)
          .join('\n\n');
        const chapters = splitTextChapters(nativeText, {
          partName: count => getString('pdfImport.partName', { count }),
          frontMatterName: getString('pdfImport.frontMatter'),
        });
        const fallbackChapters = nativeBook.chapters.filter(
          chapter => chapter.text.trim().length > 0,
        );
        if (chapters.length || fallbackChapters.length) {
          book = {
            title: nativeBook.title || book?.title || '',
            author: nativeBook.author || book?.author || '',
            pages: nativeBook.pages || book?.pages || 0,
            chapters: chapters.length ? chapters : fallbackChapters,
            cover: book?.cover,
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

    if (book.cover && NativeFile.writeFileBase64) {
      const coverCandidate = `${
        NativeFile.ExternalCachesDirectoryPath
      }/import-cover-${Date.now()}.${book.cover.extension}`;
      try {
        await NativeFile.writeFileBase64(
          coverCandidate,
          bytesToBase64(book.cover.bytes),
        );
        coverPath = coverCandidate;
      } catch {
        // A cover that cannot be written must not abort importing the text.
        await NativeFile.unlink(coverCandidate).catch(() => {});
      }
    }

    const novelId = await insertLocalNovel(
      title,
      uri,
      coverPath,
      book.author,
      undefined,
      undefined,
      options?.ephemeral ? { inLibrary: false } : undefined,
    );
    const pendingHash = await NativeFile.md5FirstMegabyte?.(cachePath).catch(
      () => undefined,
    );
    if (pendingHash) {
      registerKosyncDocument(novelId, pendingHash);
    }

    // Extraction already reported the first half of the progress range.
    const reportProgress = createImportProgressReporter(transformer => {
      setMeta(meta => {
        const next = transformer(meta);
        return { ...next, progress: 0.5 + (next.progress ?? 0) * 0.5 };
      });
    });

    // Inline illustrations for outline-delimited chapters: write each
    // needed page image once and reference it from the chapter HTML.
    const pageImageUrls = new Map<number, string[]>();
    if (book.pageImages && book.pageTexts && NativeFile.writeFileBase64) {
      const neededPages = new Set<number>();
      for (const chapter of book.chapters) {
        if (chapter.pageStart !== undefined && chapter.pageEnd !== undefined) {
          for (let page = chapter.pageStart; page < chapter.pageEnd; page++) {
            neededPages.add(page);
          }
        }
      }
      if (neededPages.size) {
        const imagesDir = `${NOVEL_STORAGE}/local/${novelId}/images`;
        await NativeFile.mkdir(imagesDir).catch(() => undefined);
        for (const page of neededPages) {
          const urls: string[] = [];
          const images = book.pageImages[page] ?? [];
          for (let index = 0; index < images.length; index++) {
            const image = images[index];
            const filePath = `${imagesDir}/page-${page}-${index}.${image.extension}`;
            try {
              await NativeFile.writeFileBase64(
                filePath,
                bytesToBase64(image.bytes),
              );
              urls.push(`file://${filePath}`);
            } catch {
              // A missing illustration must not block the text.
            }
          }
          if (urls.length) {
            pageImageUrls.set(page, urls);
          }
        }
      }
    }

    for (let i = 0; i < book.chapters.length; i++) {
      const chapter = book.chapters[i];
      if (
        chapter.pageStart !== undefined &&
        chapter.pageEnd !== undefined &&
        book.pageTexts
      ) {
        const html = book.pageTexts
          .slice(chapter.pageStart, chapter.pageEnd)
          .map((pageText, offset) => {
            const page = chapter.pageStart! + offset;
            const images = (pageImageUrls.get(page) ?? [])
              .map(url => `<p><img src="${url}" /></p>`)
              .join('\n');
            return [images, textToHtml(pageText)].filter(Boolean).join('\n');
          })
          .filter(Boolean)
          .join('\n');
        await insertLocalRichChapter(novelId, i, chapter.name, html);
      } else {
        await insertLocalHtmlChapter(novelId, i, chapter.name, chapter.text);
      }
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
    return novelId;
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
    if (coverPath && (await NativeFile.exists(coverPath))) {
      await NativeFile.unlink(coverPath).catch(() => {});
    }
  }
};
