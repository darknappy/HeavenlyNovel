import dayjs from 'dayjs';

import {
  updateNovelCategoryById,
  updateNovelInfo,
} from '@database/queries/NovelQueries';
import { LOCAL_PLUGIN_ID } from '@plugins/pluginManager';
import { getString } from '@i18n/translations';
import { NOVEL_STORAGE } from '@utils/Storages';
import { dbManager } from '@database/db';
import { novelSchema, chapterSchema } from '@database/schema';
import NativeFile from '@modules/native-file';
import { splitTextIntoParagraphs } from './textChapters';

const decodePath = (path: string) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

export const insertLocalNovel = async (
  name: string,
  path: string,
  cover?: string,
  author?: string,
  artist?: string,
  summary?: string,
  options?: { inLibrary?: boolean },
) => {
  const { insertId } = await dbManager.write(async tx => {
    return tx
      .insert(novelSchema)
      .values({
        name,
        path,
        pluginId: 'local',
        inLibrary: options?.inLibrary ?? true,
        isLocal: true,
      })
      .run();
  });

  if (insertId !== undefined && insertId >= 0) {
    await updateNovelCategoryById(insertId, [2]);
    const novelDir = NOVEL_STORAGE + '/local/' + insertId;
    await NativeFile.mkdir(novelDir);
    const newCoverPath = `file://${novelDir}/${cover?.split(/[/\\]/).pop()}`;

    let storedCover: string | undefined;
    if (cover) {
      const decodedPath = decodePath(cover);
      if (await NativeFile.exists(decodedPath)) {
        await NativeFile.moveFile(decodedPath, newCoverPath);
        // Only point the database at the file once it really exists there;
        // a phantom path would show a permanent placeholder. (exists()
        // takes a raw path, not a file:// URI.)
        const destPath = `${novelDir}/${cover.split(/[/\\]/).pop()}`;
        storedCover = (await NativeFile.exists(destPath))
          ? newCoverPath
          : undefined;
      }
    }
    await updateNovelInfo({
      id: insertId,
      pluginId: LOCAL_PLUGIN_ID,
      author: author,
      artist: artist,
      summary: summary,
      path: NOVEL_STORAGE + '/local/' + insertId,
      cover: storedCover,
      name: name,
      inLibrary: true,
      isLocal: true,
      totalPages: 0,
    });
    return insertId;
  }
  throw new Error(getString('advancedSettingsScreen.novelInsertFailed'));
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Extracted text uses single newlines for wrapped visual lines and blank
 * lines between paragraphs. Joining the wrapped lines back into flowing
 * paragraphs keeps the original separations instead of one welded block.
 */
export const textToHtml = (text: string): string =>
  splitTextIntoParagraphs(text)
    .map(paragraph => `<p>${escapeHtml(paragraph)}</p>`)
    .join('\n');

/**
 * Creates a chapter whose content already lives in memory (PDF text, or any
 * importer that does not have an HTML file to copy).
 */
const insertLocalChapterContent = async (
  novelId: number,
  position: number,
  name: string,
  html: string,
  releaseTime: string,
) => {
  const { insertId } = await dbManager.write(async tx => {
    return tx
      .insert(chapterSchema)
      .values({
        novelId,
        name,
        path: `${NOVEL_STORAGE}/local/${novelId}/${position}`,
        releaseTime,
        position,
        isDownloaded: true,
      })
      .run();
  });

  if (insertId === undefined || insertId < 0) {
    throw new Error(getString('advancedSettingsScreen.chapterInsertFailed'));
  }

  const chapterDir = `${NOVEL_STORAGE}/local/${novelId}/${insertId}`;
  await NativeFile.mkdir(chapterDir);
  await NativeFile.writeFile(`${chapterDir}/index.html`, html);
};

export const insertLocalHtmlChapter = async (
  novelId: number,
  position: number,
  name: string,
  text: string,
  releaseTime = dayjs().toISOString(),
) => {
  await insertLocalChapterContent(
    novelId,
    position,
    name,
    textToHtml(text),
    releaseTime,
  );
};

/**
 * Creates a chapter from generated HTML (paragraphs plus inline images).
 * Only for HTML built by our own importers from extracted content.
 */
export const insertLocalRichChapter = async (
  novelId: number,
  position: number,
  name: string,
  html: string,
  releaseTime = dayjs().toISOString(),
) => {
  await insertLocalChapterContent(novelId, position, name, html, releaseTime);
};
