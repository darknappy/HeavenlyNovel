import * as cheerio from 'cheerio';
import { NOVEL_STORAGE } from '@utils/Storages';
import { Plugin, PluginError } from '@plugins/types';
import { downloadFile } from '@plugins/helpers/fetch';
import { getPlugin } from '@plugins/pluginManager';
import { getString } from '@i18n/translations';
import { getChapter } from '@database/queries/ChapterQueries';
import { sleep } from '@utils/sleep';
import { getChapterDownloadCooldownMs } from '@hooks/persisted/useSettings';
import { getNovelById } from '@database/queries/NovelQueries';
import { dbManager } from '@database/db';
import { chapterSchema } from '@database/schema';
import type { DBNovelInfo } from '@database/types';
import type {
  BackgroundTaskExecutionContext,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import NativeFile from '@modules/native-file';
import { eq } from 'drizzle-orm';
import { parseDownloadCheckpoint } from './downloadCheckpoint';

const IMAGE_DOWNLOAD_CONCURRENCY = 4;
// Network latency dominates a chapter download, so a few requests in flight
// keep the connection busy. The configurable cooldown still spaces out the
// request starts, which caps how hard we hit each source.
const CHAPTER_DOWNLOAD_CONCURRENCY = 3;

type CachedNovel = Pick<DBNovelInfo, 'id' | 'pluginId'>;

const createChapterFolder = async (
  path: string,
  data: {
    pluginId: string;
    novelId: number;
    chapterId: number;
  },
): Promise<string> => {
  const { pluginId, novelId, chapterId } = data;
  const chapterFolder = `${path}/${pluginId}/${novelId}/${chapterId}`;
  await NativeFile.mkdir(chapterFolder);
  const nomediaPath = chapterFolder + '/.nomedia';
  await NativeFile.writeFile(nomediaPath, ',');
  return chapterFolder;
};

const downloadFiles = async (
  html: string,
  plugin: Plugin,
  novelId: number,
  chapterId: number,
): Promise<void> => {
  const folder = await createChapterFolder(NOVEL_STORAGE, {
    pluginId: plugin.id,
    novelId,
    chapterId,
  });
  const loadedCheerio = cheerio.load(html);
  const imgs = loadedCheerio('img').toArray();
  const imageDownloads = new Map<
    string,
    Promise<{ fileurl?: string; error?: string }>
  >();
  let nextImageJob = 0;
  let nextImageFile = 0;

  const downloadNextImage = async () => {
    while (nextImageJob < imgs.length) {
      const imageIndex = nextImageJob++;
      const elem = loadedCheerio(imgs[imageIndex]);
      const url = elem.attr('src');
      if (!url) {
        continue;
      }

      let absoluteURL: string;
      try {
        const parsed = new URL(url, plugin.site);
        // Inline images (data:) must stay in the HTML; file:// and blob:
        // sources cannot be fetched by the native downloader either.
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          continue;
        }
        absoluteURL = parsed.href;
      } catch {
        continue;
      }

      let download = imageDownloads.get(absoluteURL);
      if (!download) {
        const fileurl = `${folder}/${nextImageFile++}.b64.png`;
        download = downloadFile(
          absoluteURL,
          fileurl,
          plugin.imageRequestInit,
        ).then(
          () => ({ fileurl }),
          error => ({ error: String(error) }),
        );
        imageDownloads.set(absoluteURL, download);
      }

      // Repeated images (ads, decorations) are fetched once and reused.
      const result = await download;
      if (result.fileurl) {
        elem.attr('src', 'file://' + result.fileurl);
      } else {
        elem.attr('alt', result.error ?? '');
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(IMAGE_DOWNLOAD_CONCURRENCY, imgs.length) },
      downloadNextImage,
    ),
  );
  await NativeFile.writeFile(folder + '/index.html', loadedCheerio.html());
};

/**
 * Reserves request start slots. The cooldown is a minimum spacing between
 * chapter requests, not an extra pause after every download, so slow sources
 * do not pay the delay twice. A rate limit pauses every worker, not only the
 * one that received it.
 */
const createDownloadGate = (cooldownMs: number) => {
  let nextStart = 0;
  let pausedUntil = 0;

  return {
    backOff: (durationMs: number) => {
      pausedUntil = Math.max(pausedUntil, Date.now() + durationMs);
    },
    wait: async () => {
      const now = Date.now();
      const start = Math.max(now, nextStart, pausedUntil);
      nextStart = start + cooldownMs;
      if (start > now) {
        await sleep(start - now);
      }
    },
  };
};

const downloadChapter = async (
  chapterId: number,
  cachedNovel?: CachedNovel | null,
) => {
  const chapter = await getChapter(chapterId);
  if (!chapter) {
    throw new Error('Chapter not found with id: ' + chapterId);
  }
  if (chapter.isDownloaded) {
    return;
  }
  const novel =
    cachedNovel && cachedNovel.id === chapter.novelId
      ? cachedNovel
      : await getNovelById(chapter.novelId);
  if (!novel) {
    throw new Error('Novel not found for chapter: ' + chapter.name);
  }
  const plugin = getPlugin(novel.pluginId);
  if (!plugin) {
    throw new Error(getString('downloadScreen.pluginNotFound'));
  }
  const chapterText = await plugin.parseChapter(chapter.path);
  if (chapterText && chapterText.length) {
    await downloadFiles(chapterText, plugin, novel.id, chapter.id);

    await dbManager.write(async tx => {
      tx.update(chapterSchema)
        .set({ isDownloaded: true })
        .where(eq(chapterSchema.id, chapter.id))
        .run();
    });
  } else {
    throw new Error(getString('downloadScreen.chapterEmptyOrScrapeError'));
  }
};

const isRateLimitError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const { code, status } = error as { code?: unknown; status?: unknown };
  return code === PluginError.RateLimited || status === 429;
};

const formatErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const downloadChapters = async (
  {
    novelId,
    novelName,
    chapters,
  }: {
    novelId?: number;
    novelName: string;
    chapters: { chapterId: number; chapterName: string }[];
  },
  setMeta: TaskProgressUpdater,
  context: BackgroundTaskExecutionContext,
) => {
  if (!chapters.length) return;

  const checkpoint = parseDownloadCheckpoint(
    context.checkpoint,
    chapters.length,
  );
  const cooldownMs = getChapterDownloadCooldownMs();
  const downloadGate = createDownloadGate(cooldownMs);
  const cachedNovel = novelId !== undefined ? getNovelById(novelId) : undefined;
  const checkpointFailures = [...checkpoint.failures];
  const failures = new Map<number, string>();

  const listFailures = () => [
    ...checkpointFailures,
    ...[...failures.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, failure]) => failure),
  ];

  let nextIndex = checkpoint.nextIndex;
  let settledWatermark = checkpoint.nextIndex;
  const settled = new Set<number>();
  let completed = checkpoint.nextIndex;
  let interrupted = false;
  let interruption: unknown;

  const recordFailure = (index: number, error: unknown) => {
    failures.set(
      index,
      `${chapters[index].chapterName}: ${formatErrorMessage(error)}`,
    );
  };

  const settleChapter = async (index: number) => {
    settled.add(index);
    // Advance the checkpoint over every contiguous settled chapter, including
    // failures, so a resume does not retry them in order.
    while (settled.delete(settledWatermark)) {
      settledWatermark += 1;
    }
    completed += 1;
    await context.updateCheckpoint(
      JSON.stringify({
        nextIndex: settledWatermark,
        failures: listFailures(),
      }),
    );
  };

  const updateProgress = (index: number) => {
    setMeta(meta => ({
      ...meta,
      isRunning: true,
      progress: completed / chapters.length,
      progressText: `${index + 1}/${chapters.length} · ${
        chapters[index].chapterName
      }`,
    }));
  };

  const downloadOne = async (index: number) => {
    const chapter = chapters[index];
    await downloadGate.wait();
    if (interrupted) {
      return;
    }

    updateProgress(index);

    try {
      await downloadChapter(chapter.chapterId, cachedNovel);
    } catch (error) {
      if (isRateLimitError(error)) {
        downloadGate.backOff(Math.max(cooldownMs * 2, 3500));
        await downloadGate.wait();
        // Throws when the task was paused or cancelled while waiting.
        updateProgress(index);
        try {
          await downloadChapter(chapter.chapterId, cachedNovel);
        } catch (retryError) {
          recordFailure(index, retryError);
        }
      } else {
        recordFailure(index, error);
      }
    }

    await settleChapter(index);
  };

  const worker = async () => {
    while (!interrupted) {
      const index = nextIndex;
      if (index >= chapters.length) {
        return;
      }
      nextIndex += 1;
      try {
        await downloadOne(index);
      } catch (error) {
        interrupted = true;
        interruption = error;
        return;
      }
    }
  };

  await Promise.all(
    Array.from(
      {
        length: Math.min(
          CHAPTER_DOWNLOAD_CONCURRENCY,
          chapters.length - checkpoint.nextIndex,
        ),
      },
      worker,
    ),
  );

  if (interrupted) {
    throw interruption;
  }

  if (failures.size > 0) {
    const firstFailedIndex = Math.min(...failures.keys());
    await context.postWarning(
      getString('notifications.chapterDownloadFailed', { novelName }),
      failures.get(firstFailedIndex) as string,
    );
  }

  const failureList = listFailures();

  setMeta(meta => ({
    ...meta,
    progress: 1,
    isRunning: false,
  }));

  if (failureList.length) {
    throw new Error(
      `${failureList.length} of ${
        chapters.length
      } chapters failed: ${failureList.join('; ')}`,
    );
  }
};
