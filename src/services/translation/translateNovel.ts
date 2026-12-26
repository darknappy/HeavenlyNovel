import NativeFile from '@modules/native-file';
import { getString } from '@i18n/translations';
import { getPlugin } from '@plugins/pluginManager';
import { NOVEL_STORAGE } from '@utils/Storages';
import type {
  BackgroundTaskExecutionContext,
  TaskProgressUpdater,
  TranslateNovelTask,
} from '@services/backgroundTasks/contracts';

import { parseTranslationCheckpoint } from './checkpoint';
import { translateChapterHtml } from './index';

const formatErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const readDownloadedChapter = async (
  pluginId: string,
  novelId: number,
  chapterId: number,
): Promise<string | undefined> => {
  const chapterPath = `${NOVEL_STORAGE}/${pluginId}/${novelId}/${chapterId}/index.html`;
  try {
    if (await NativeFile.exists(chapterPath)) {
      return await NativeFile.readFile(chapterPath);
    }
  } catch {
    // A missing or unreadable copy falls back to the plugin below.
  }
  return undefined;
};

/**
 * Translates every pending chapter of a novel.
 *
 * Downloaded chapters are read from disk so a translation queued after a
 * download works offline. The rest are fetched with the source plugin.
 * Chapters already stored for the same language and provider are returned
 * from the translation cache by `translateChapterHtml`, so resuming a paused
 * task never repeats finished work.
 */
export const translateNovel = async (
  {
    novelId,
    novelName,
    pluginId,
    settings,
    chapters,
  }: TranslateNovelTask['data'],
  setMeta: TaskProgressUpdater,
  context: BackgroundTaskExecutionContext,
) => {
  if (!chapters.length) {
    setMeta(meta => ({ ...meta, isRunning: false, progress: 1 }));
    return;
  }

  const checkpoint = parseTranslationCheckpoint(
    context.checkpoint,
    chapters.length,
  );
  const failures = [...checkpoint.failures];

  let plugin: ReturnType<typeof getPlugin> | undefined;
  let pluginResolved = false;

  for (let index = checkpoint.nextIndex; index < chapters.length; index++) {
    const chapter = chapters[index];

    setMeta(meta => ({
      ...meta,
      isRunning: true,
      progress: index / chapters.length,
      progressText: `${index + 1}/${chapters.length} · ${chapter.chapterName}`,
    }));

    try {
      let html = await readDownloadedChapter(
        pluginId,
        novelId,
        chapter.chapterId,
      );

      if (!html) {
        if (!pluginResolved) {
          plugin = getPlugin(pluginId);
          pluginResolved = true;
        }
        if (!plugin) {
          throw new Error(getString('translationScreen.pluginNotFound'));
        }
        html = await plugin.parseChapter(chapter.path);
      }

      if (!html) {
        throw new Error(getString('translationScreen.emptyChapter'));
      }

      await translateChapterHtml(chapter.chapterId, html, settings);
    } catch (error) {
      const failure = `${chapter.chapterName}: ${formatErrorMessage(error)}`;
      failures.push(failure);
      await context.postWarning(
        getString('notifications.chapterTranslationFailed', { novelName }),
        failure,
      );
    }

    await context.updateCheckpoint(
      JSON.stringify({ nextIndex: index + 1, failures }),
    );
  }

  setMeta(meta => ({
    ...meta,
    isRunning: false,
    progress: 1,
    completionText: getString('notifications.novelTranslationCompleted', {
      count: chapters.length,
    }),
  }));

  if (failures.length) {
    throw new Error(
      `${failures.length} of ${
        chapters.length
      } chapters failed: ${failures.join('; ')}`,
    );
  }
};
