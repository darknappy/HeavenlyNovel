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
import { splitTextChapters } from '@services/local/textChapters';
import {
  parseDocxXmlAsync,
  parseFb2Xml,
  parseFilenameMetadata,
  parseHtmlDocument,
  parseOdtXml,
  parseRtf,
  type ParsedTextBook,
} from './parseDocument';
import { decodeTextBytes, parseMobiBook } from './mobi';
import { bytesToBase64, decodeBase64ToBytes } from '@services/pdf/import';
import { registerKosyncDocument } from '@services/sync/kosync';
import { showToast } from '@utils/showToast';
import NativeFile from '@modules/native-file';
import NativeZipArchive from '@modules/native-zip-archive';

export type LocalDocumentKind =
  | 'txt'
  | 'docx'
  | 'odt'
  | 'rtf'
  | 'fb2'
  | 'mobi'
  | 'html';

export const getLocalDocumentKind = (
  filename: string,
): LocalDocumentKind | undefined => {
  const lower = filename.toLowerCase();
  if (/\.(txt|text)$/.test(lower)) return 'txt';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.odt')) return 'odt';
  if (lower.endsWith('.rtf')) return 'rtf';
  if (lower.endsWith('.fb2')) return 'fb2';
  if (/\.(html?|xhtml)$/.test(lower)) return 'html';
  if (/\.(mobi|azw|azw3|prc)$/.test(lower)) return 'mobi';
  return undefined;
};

const IMAGE_EXTENSION = /\.(jpe?g|png|webp)$/i;

const readTextFile = async (path: string): Promise<string> => {
  try {
    return await NativeFile.readFile(path);
  } catch {
    return '';
  }
};

const firstImageIn = async (directory: string): Promise<string | undefined> => {
  try {
    const entries = await NativeFile.readDir(directory);
    const images = entries
      .filter(entry => !entry.isDirectory && IMAGE_EXTENSION.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    return images[0]?.path;
  } catch {
    return undefined;
  }
};

const parseDocxImageTargets = (relsText: string): Record<string, string> => {
  const imageTargets: Record<string, string> = {};
  const relPattern = /<Relationship\b[^>]*>/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relPattern.exec(relsText))) {
    const id = /Id="([^"]+)"/.exec(relMatch[0])?.[1];
    const target = /Target="([^"]+)"/.exec(relMatch[0])?.[1];
    if (id && target) {
      imageTargets[id] = target;
    }
  }
  return imageTargets;
};

const normalizeArchivePath = (path: string): string =>
  path
    .replace(/\\/g, '/')
    .split('/')
    .reduce<string[]>((parts, part) => {
      if (part === '..') {
        parts.pop();
      } else if (part && part !== '.') {
        parts.push(part);
      }
      return parts;
    }, [])
    .join('/');

const archiveTextOrNull = async (
  handle: number,
  path: string,
): Promise<string | null> => {
  try {
    return await NativeZipArchive.readArchiveFile(handle, path);
  } catch {
    return null;
  }
};

const extractArchiveEntry = async (
  handle: number,
  entryPath: string,
  destPath: string,
): Promise<string | undefined> => {
  try {
    await NativeZipArchive.extractArchiveFile(handle, entryPath, destPath);
    return destPath;
  } catch {
    return undefined;
  }
};

const usedImageTargets = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\[\[IMAGE:([^\]]+)]]/g)].map(match => match[1]),
  ),
];

const extractUsedArchiveImages = async (
  handle: number,
  targets: string[],
  entryPathFor: (target: string) => string,
  mediaDir: string,
  imageSources: Map<string, string>,
) => {
  if (!targets.length) {
    return;
  }
  await NativeFile.mkdir(mediaDir).catch(() => undefined);
  for (const target of targets) {
    const entryPath = entryPathFor(target);
    if (!entryPath) {
      continue;
    }
    const dest = `${mediaDir}/${entryPath.split('/').pop()}`;
    const extracted = await extractArchiveEntry(handle, entryPath, dest);
    if (extracted) {
      imageSources.set(target, extracted);
    }
  }
};

const extractFirstArchiveImage = async (
  handle: number,
  directory: string,
  workDir: string,
): Promise<string | undefined> => {
  try {
    const entries = await NativeZipArchive.readArchiveDir(handle, directory);
    const first = entries
      .filter(entry => !entry.isDirectory && IMAGE_EXTENSION.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name))[0];
    const extension = first?.name.split('.').pop()?.toLowerCase();
    if (!first || !extension) {
      return undefined;
    }
    return await extractArchiveEntry(
      handle,
      first.path,
      `${workDir}/cover.${extension}`,
    );
  } catch {
    return undefined;
  }
};

interface ZipDocumentResult {
  parsed: ParsedTextBook;
  coverPath?: string;
}

/**
 * Reads a DOCX/ODT in place (main XML plus only the images actually used)
 * instead of extracting the whole archive: documents with large embedded
 * media otherwise spend minutes copying files that are never referenced.
 * Returns null when the archive cannot be read this way (not seekable,
 * main XML over the read limit, corrupt) so the caller can fall back to
 * extracting it.
 */
const importZipDocumentInPlace = async (
  filePath: string,
  workDir: string,
  kind: 'docx' | 'odt',
  imageSources: Map<string, string>,
): Promise<ZipDocumentResult | null> => {
  let handle: number | undefined;
  try {
    handle = await NativeZipArchive.openArchive(filePath);
    const mediaDir = `${workDir}/media`;
    if (kind === 'docx') {
      const imageTargets = parseDocxImageTargets(
        (await archiveTextOrNull(handle, 'word/_rels/document.xml.rels')) ?? '',
      );
      const documentXml = await archiveTextOrNull(handle, 'word/document.xml');
      if (documentXml == null) {
        return null;
      }
      const coreXml = await archiveTextOrNull(handle, 'docProps/core.xml');
      const parsed = await parseDocxXmlAsync(
        documentXml,
        coreXml ?? undefined,
        imageTargets,
      );
      await extractUsedArchiveImages(
        handle,
        usedImageTargets(parsed.text),
        target =>
          normalizeArchivePath(
            target.startsWith('word/') ? target : `word/${target}`,
          ),
        mediaDir,
        imageSources,
      );
      const coverPath = await extractFirstArchiveImage(
        handle,
        'word/media',
        workDir,
      );
      return { parsed, coverPath };
    }

    const contentXml = await archiveTextOrNull(handle, 'content.xml');
    if (contentXml == null) {
      return null;
    }
    const metaXml = await archiveTextOrNull(handle, 'meta.xml');
    const parsed = parseOdtXml(contentXml, metaXml ?? undefined);
    await extractUsedArchiveImages(
      handle,
      usedImageTargets(parsed.text),
      target => normalizeArchivePath(target),
      mediaDir,
      imageSources,
    );
    const coverPath = await extractFirstArchiveImage(
      handle,
      'Pictures',
      workDir,
    );
    return { parsed, coverPath };
  } catch {
    return null;
  } finally {
    if (handle !== undefined) {
      await NativeZipArchive.closeArchive(handle).catch(() => {});
    }
  }
};

/**
 * Imports a local TXT/DOCX/ODT/RTF/FB2/MOBI book as a local novel with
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
    const imageSources = new Map<string, string>();

    if (kind === 'docx' || kind === 'odt') {
      const inPlace = await importZipDocumentInPlace(
        filePath,
        workDir,
        kind,
        imageSources,
      );
      if (inPlace) {
        parsed = inPlace.parsed;
        coverPath = inPlace.coverPath;
      } else {
        const extractDir = `${workDir}/extracted`;
        await NativeFile.mkdir(extractDir);
        await NativeZipArchive.unzip(filePath, extractDir);
        if (kind === 'docx') {
          const imageTargets = parseDocxImageTargets(
            await readTextFile(`${extractDir}/word/_rels/document.xml.rels`),
          );
          parsed = await parseDocxXmlAsync(
            await readTextFile(`${extractDir}/word/document.xml`),
            await readTextFile(`${extractDir}/docProps/core.xml`),
            imageTargets,
          );
          coverPath = await firstImageIn(`${extractDir}/word/media`);
          for (const target of Object.values(imageTargets)) {
            imageSources.set(target, `${extractDir}/word/${target}`);
          }
        } else {
          parsed = parseOdtXml(
            await readTextFile(`${extractDir}/content.xml`),
            await readTextFile(`${extractDir}/meta.xml`),
          );
          coverPath = await firstImageIn(`${extractDir}/Pictures`);
          for (const match of parsed.text.matchAll(/\[\[IMAGE:([^\]]+)]]/g)) {
            imageSources.set(match[1], `${extractDir}/${match[1]}`);
          }
        }
      }
    } else {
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

    // Inline images (DOCX/ODT): copy referenced media into the novel
    // folder and point the generated chapter HTML at the copies.
    const imageUrls = new Map<string, string>();
    const usedTargets = [
      ...new Set(
        [...parsed.text.matchAll(/\[\[IMAGE:([^\]]+)]]/g)].map(m => m[1]),
      ),
    ];
    if (usedTargets.length) {
      const imagesDir = `${NOVEL_STORAGE}/local/${novelId}/images`;
      await NativeFile.mkdir(imagesDir).catch(() => undefined);
      for (const target of usedTargets) {
        const source = imageSources.get(target);
        if (!source) {
          continue;
        }
        const dest = `${imagesDir}/${target.split('/').pop()}`;
        try {
          await NativeFile.copyFile(source, dest);
          imageUrls.set(target, `file://${dest}`);
        } catch {
          // A missing illustration must not block the text.
        }
      }
    }

    for (let i = 0; i < chapters.length; i++) {
      const chapter = chapters[i];
      if (chapter.text.includes('[[IMAGE:')) {
        const html = textToHtml(chapter.text).replace(
          /<p>\[\[IMAGE:([^\]]+)]]<\/p>/g,
          (_match, target: string) => {
            const url = imageUrls.get(target);
            return url ? `<p><img src="${url}" /></p>` : '';
          },
        );
        await insertLocalRichChapter(novelId, i, chapter.name, html);
      } else {
        await insertLocalHtmlChapter(novelId, i, chapter.name, chapter.text);
      }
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
