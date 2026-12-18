import { fetchNovel, fetchPage } from '../plugin/fetch';
import { ChapterItem, SourceNovel } from '@plugins/types';
import { getPlugin, LOCAL_PLUGIN_ID } from '@plugins/pluginManager';
import { NOVEL_STORAGE } from '@utils/Storages';
import { downloadFile } from '@plugins/helpers/fetch';
import type { BackgroundTaskEnqueuer } from '@services/backgroundTasks/contracts';
import { dbManager } from '@database/db';
import { novelSchema, chapterSchema } from '@database/schema';
import { eq, and, inArray } from 'drizzle-orm';
import NativeFile from '@modules/native-file';
import { insertChapters } from '@database/queries/ChapterQueries';
import { updateNovelSchedule } from './novelSchedule';
import { isMissingCover, resolveCoverValue } from './cover';

const getStoredCover = async (novelId: number): Promise<string | null> => {
  const result = await dbManager
    .select({ cover: novelSchema.cover })
    .from(novelSchema)
    .where(eq(novelSchema.id, novelId))
    .get();
  return result?.cover ?? null;
};

/**
 * Downloads a remote cover next to the stored one first. Only a complete
 * download replaces `cover.png`, so a failed or interrupted download can
 * never truncate or delete the cover that is already on disk.
 */
const downloadCoverToFile = async (
  pluginId: string,
  novelId: number,
  remoteCover: string,
): Promise<string | undefined> => {
  const novelDir = `${NOVEL_STORAGE}/${pluginId}/${novelId}`;
  if (!(await NativeFile.exists(novelDir))) {
    await NativeFile.mkdir(novelDir);
  }
  const coverPath = `${novelDir}/cover.png`;
  const tempPath = `${coverPath}.tmp-${Date.now()}`;
  try {
    await downloadFile(
      remoteCover,
      tempPath,
      getPlugin(pluginId)?.imageRequestInit,
    );
    if (!(await NativeFile.exists(tempPath))) {
      return undefined;
    }
    await NativeFile.moveFile(tempPath, coverPath);
    return `file://${coverPath}?${Date.now()}`;
  } catch {
    await NativeFile.unlink(tempPath).catch(() => undefined);
    return undefined;
  }
};

const fetchDownloadedCover = async (
  pluginId: string,
  novelId: number,
  remoteCover: string | undefined,
): Promise<string | undefined> =>
  remoteCover && !isMissingCover(remoteCover)
    ? downloadCoverToFile(pluginId, novelId, remoteCover)
    : undefined;

/**
 * Update novel metadata in the database including cover image.
 *
 * The stored cover is stable: it is only replaced when a download succeeded
 * and either it was missing/remote, or this is a manual refresh of this
 * novel. A source without a cover (or a failed download) never clears it.
 */
const updateNovelMetadata = async (
  pluginId: string,
  novelId: number,
  novel: SourceNovel,
  options: { manual?: boolean } = {},
) => {
  const { name, summary, author, artist, genres, status, totalPages } = novel;

  const [existingCover, downloadedCover] = await Promise.all([
    getStoredCover(novelId),
    fetchDownloadedCover(pluginId, novelId, novel.cover),
  ]);
  const cover = resolveCoverValue(
    existingCover,
    downloadedCover,
    options.manual,
  );

  await dbManager.write(async tx => {
    await tx
      .update(novelSchema)
      .set({
        name,
        ...(cover !== undefined ? { cover } : {}),
        summary: summary || null,
        author: author || 'unknown',
        artist: artist || null,
        genres: genres || null,
        status: status || null,
        totalPages: totalPages || 0,
      })
      .where(eq(novelSchema.id, novelId))
      .run();
  });
};

/**
 * Refresh only the cover of a novel, with the same stability rules as
 * `updateNovelMetadata`: never clear an existing cover, and only replace a
 * local one on a manual refresh of this novel.
 */
const updateNovelCoverOnly = async (
  pluginId: string,
  novelId: number,
  novel: SourceNovel,
  options: { manual?: boolean } = {},
) => {
  const [existingCover, downloadedCover] = await Promise.all([
    getStoredCover(novelId),
    fetchDownloadedCover(pluginId, novelId, novel.cover),
  ]);
  const cover = resolveCoverValue(
    existingCover,
    downloadedCover,
    options.manual,
  );
  if (cover === undefined) {
    return;
  }
  await dbManager.write(async tx => {
    await tx
      .update(novelSchema)
      .set({ cover })
      .where(eq(novelSchema.id, novelId))
      .run();
  });
};

/**
 * Update only the total pages count for a novel.
 */
const updateNovelTotalPages = async (novelId: number, totalPages: number) => {
  await dbManager.write(async tx => {
    await tx
      .update(novelSchema)
      .set({ totalPages })
      .where(eq(novelSchema.id, novelId))
      .run();
  });
};

/**
 * Update or insert chapters for a novel.
 * Distinguishes between new chapters (triggers download) and existing chapters (updates metadata).
 * Returns how many new chapters were inserted.
 */
const updateNovelChapters = async (
  pluginId: string,
  novelName: string,
  novelId: number,
  chapters: ChapterItem[],
  downloadNewChapters?: boolean,
  page?: string,
  enqueue?: BackgroundTaskEnqueuer,
): Promise<number> => {
  if (!chapters.length) {
    return 0;
  }

  const incomingPaths = Array.from(
    new Set(chapters.map(chapter => chapter.path)),
  );
  const existingChapters = incomingPaths.length
    ? await dbManager
        .select({ path: chapterSchema.path })
        .from(chapterSchema)
        .where(
          and(
            eq(chapterSchema.novelId, novelId),
            inArray(chapterSchema.path, incomingPaths),
          ),
        )
        .all()
    : [];

  const existingPathSet = new Set(
    existingChapters.map(chapter => chapter.path),
  );
  const newPaths = incomingPaths.filter(path => !existingPathSet.has(path));

  await insertChapters(novelId, chapters, {
    page,
    touchUpdatedTime: true,
  });

  if (downloadNewChapters && newPaths.length && enqueue) {
    const insertedNewChapters = await dbManager
      .select({
        id: chapterSchema.id,
        path: chapterSchema.path,
        name: chapterSchema.name,
      })
      .from(chapterSchema)
      .where(
        and(
          eq(chapterSchema.novelId, novelId),
          inArray(chapterSchema.path, newPaths),
        ),
      )
      .all();

    const chapterNameByPath = new Map(
      chapters.map((chapter, index) => [
        chapter.path,
        chapter.name || `Chapter ${index + 1}`,
      ]),
    );

    if (insertedNewChapters.length) {
      enqueue({
        name: 'DOWNLOAD_CHAPTER',
        data: {
          novelName,
          novelId,
          pluginId,
          chapters: insertedNewChapters.map(insertedChapter => ({
            chapterId: insertedChapter.id,
            chapterName:
              chapterNameByPath.get(insertedChapter.path) ||
              insertedChapter.name,
          })),
        },
      });
    }
  }

  return newPaths.length;
};

export interface UpdateNovelOptions {
  downloadNewChapters?: boolean;
  refreshNovelMetadata?: boolean;
  /** Refresh the cover even when full metadata refresh is off. */
  refreshCover?: boolean;
  enqueue?: BackgroundTaskEnqueuer;
  /** The user refreshed this novel, so its release schedule is always worked out again. */
  manual?: boolean;
}

const getStoredNovelCounts = async (novelId: number) => {
  const result = await dbManager
    .select({
      totalPages: novelSchema.totalPages,
      totalChapters: novelSchema.totalChapters,
    })
    .from(novelSchema)
    .where(eq(novelSchema.id, novelId))
    .get();

  return {
    totalPages: result?.totalPages ?? 0,
    totalChapters: result?.totalChapters ?? 0,
  };
};

/**
 * Main function to update a novel's metadata and chapters.
 */
const updateNovel = async (
  pluginId: string,
  novelPath: string,
  novelId: number,
  options: UpdateNovelOptions,
) => {
  if (pluginId === LOCAL_PLUGIN_ID) {
    return;
  }
  const {
    downloadNewChapters,
    refreshNovelMetadata,
    refreshCover,
    enqueue,
    manual,
  } = options;

  const { totalPages: oldTotalPages, totalChapters: oldTotalChapters } =
    await getStoredNovelCounts(novelId);
  let newChapters = 0;

  const novel = await fetchNovel(pluginId, novelPath);

  if (refreshNovelMetadata) {
    await updateNovelMetadata(pluginId, novelId, novel, { manual });
  } else {
    if (refreshCover) {
      await updateNovelCoverOnly(pluginId, novelId, novel, { manual });
    }
    if (novel.totalPages) {
      await updateNovelTotalPages(novelId, novel.totalPages);
    }
  }
  newChapters += await updateNovelChapters(
    pluginId,
    novel.name,
    novelId,
    novel.chapters || [],
    downloadNewChapters,
    undefined,
    enqueue,
  );

  // For paged novels: re-fetch the last known page and fetch any new pages
  if (novel.totalPages && novel.totalPages > 1) {
    const plugin = getPlugin(pluginId);
    if (plugin?.parsePage) {
      // Re-fetch the last known page to check for new chapters
      if (oldTotalPages > 1) {
        try {
          const sourcePage = await fetchPage(
            pluginId,
            novelPath,
            String(oldTotalPages),
          );
          newChapters += await updateNovelChapters(
            pluginId,
            novel.name,
            novelId,
            sourcePage.chapters || [],
            downloadNewChapters,
            String(oldTotalPages),
            enqueue,
          );
        } catch {}
      }

      // Fetch any new pages that were added
      for (let page = oldTotalPages + 1; page <= novel.totalPages; page++) {
        try {
          const sourcePage = await fetchPage(pluginId, novelPath, String(page));
          newChapters += await updateNovelChapters(
            pluginId,
            novel.name,
            novelId,
            sourcePage.chapters || [],
            downloadNewChapters,
            String(page),
            enqueue,
          );
        } catch {}
      }
    }
  }

  // A novel's first fetch is its back catalogue, not a release
  await updateNovelSchedule(novelId, {
    foundRelease: oldTotalChapters > 0 && newChapters > 0,
    manual,
  });
};

/**
 * Update a specific page of chapters for a novel.
 */
const updateNovelPage = async (
  pluginId: string,
  novelName: string,
  novelPath: string,
  novelId: number,
  page: string,
  options: Pick<UpdateNovelOptions, 'downloadNewChapters' | 'enqueue'>,
) => {
  const { downloadNewChapters } = options;
  const sourcePage = await fetchPage(pluginId, novelPath, page);

  await updateNovelChapters(
    pluginId,
    novelName,
    novelId,
    sourcePage.chapters || [],
    downloadNewChapters,
    page,
    options.enqueue,
  );
};

export { updateNovel, updateNovelPage };
