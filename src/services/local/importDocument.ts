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
import { splitTextChapters } from '@services/local/textChapters';
import {
  parseFb2Xml,
  parseFilenameMetadata,
  parseHtmlDocument,
  parseRtf,
  type ParsedTextBook,
} from './parseDocument';
import { decodeTextBytes, parseMobiBook } from './mobi';
import { bytesToBase64, decodeBase64ToBytes } from '@services/pdf/import';
import { registerKosyncDocument } from '@services/sync/kosync';
import { showToast } from '@utils/showToast';
import NativeFile from '@modules/native-file';

export type LocalDocumentKind = 'txt' | 'rtf' | 'fb2' | 'mobi' | 'html';

export const getLocalDocumentKind = (
  filename: string,
): LocalDocumentKind | undefined => {
  const lower = filename.toLowerCase();
  if (/\.(txt|text)$/.test(lower)) return 'txt';
  if (lower.endsWith('.rtf')) return 'rtf';
  if (lower.endsWith('.fb2')) return 'fb2';
  if (/\.(html?|xhtml)$/.test(lower)) return 'html';
  if (/\.(mobi|azw|azw3|prc)$/.test(lower)) return 'mobi';
  return undefined;
};

/**
 * Imports a local TXT/RTF/FB2/MOBI/HTML book as a local novel with
 * detected chapters, through the same storage path as PDF imports.
 */
export const importLocalDocument = async (
  { uri, filename }: EpubImportFile,
  setMeta: TaskProgressUpdater,
  options?: { ephemeral?: boolean },
) => {
  const kind = getLocalDocumentKind(filename);
  if (!kind) {
    throw new Error(getString('localImport.unsupportedFormat'));
  }

  setMeta(meta => ({ ...meta, isRunning: true, progress: 0 }));
  const workDir = `${
    NativeFile.ExternalCachesDirectoryPath
  }/local-import-${Date.now()}`;
  try {
    await NativeFile.mkdir(workDir);
    const extension =
      kind === 'mobi'
        ? filename.split('.').pop()?.toLowerCase() ?? 'mobi'
        : kind;
    const filePath = `${workDir}/input.${extension}`;
    await NativeFile.copyFile(uri, filePath);

    let parsed: ParsedTextBook;
    let coverPath: string | undefined;

    const bytes = decodeBase64ToBytes(
      await NativeFile.readFileBase64(filePath),
    );
    if (kind === 'mobi') {
      const mobiBook = parseMobiBook(bytes);
      parsed = mobiBook;
      if (mobiBook.cover && NativeFile.writeFileBase64) {
        const coverCandidate = `${workDir}/cover.${mobiBook.cover.extension}`;
        try {
          await NativeFile.writeFileBase64(
            coverCandidate,
            bytesToBase64(mobiBook.cover.bytes),
          );
          coverPath = coverCandidate;
        } catch {
          // A cover that cannot be written must not abort importing the text.
          await NativeFile.unlink(coverCandidate).catch(() => {});
        }
      }
    } else {
      const text = decodeTextBytes(bytes).replace(/^\uFEFF/, '');
      parsed =
        kind === 'txt'
          ? { text }
          : kind === 'rtf'
          ? parseRtf(text)
          : kind === 'html'
          ? parseHtmlDocument(text)
          : parseFb2Xml(text);
    }

    const chapters = splitTextChapters(parsed.text, {
      partName: count => getString('localImport.partName', { count }),
      frontMatterName: getString('localImport.frontMatter'),
    });
    if (!chapters.length) {
      throw new Error(getString('localImport.noText'));
    }

    const fileMeta = parseFilenameMetadata(filename);
    const title =
      parsed.title?.trim() ||
      fileMeta.title ||
      filename.replace(/\.[^.]+$/, '').trim() ||
      getString('pdfImport.untitled');
    const novelId = await insertLocalNovel(
      title,
      uri,
      coverPath,
      parsed.author || fileMeta.author,
      undefined,
      undefined,
      options?.ephemeral ? { inLibrary: false } : undefined,
    );
    const pendingHash = await NativeFile.md5FirstMegabyte?.(filePath).catch(
      () => undefined,
    );
    if (pendingHash) {
      registerKosyncDocument(novelId, pendingHash);
    }

    const reportProgress = createImportProgressReporter(setMeta);

    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i];
      await insertLocalHtmlChapter(novelId, i, chapter.name, chapter.text);
      reportProgress(i + 1, chapters.length, chapter.name);
    }

    setMeta(meta => ({
      ...meta,
      progress: 1,
      progressText: getString('localImport.parts', {
        count: chapters.length,
      }),
      isRunning: false,
    }));
    return novelId;
  } catch (error) {
    showToast(
      getString('localImport.importFailed'),
      error instanceof Error ? error.message : String(error),
    );
    setMeta(meta => ({ ...meta, progress: 1, isRunning: false }));
    throw error;
  } finally {
    await NativeFile.unlink(workDir).catch(() => {});
  }
};
