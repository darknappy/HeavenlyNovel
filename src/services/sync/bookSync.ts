import { getNovelChapters } from '@database/queries/ChapterQueries';
import { updateNovelRating } from '@database/queries/NovelQueries';
import type { ChapterInfo } from '@database/types';
import { getOpdsSettings } from '@services/opds/settings';

import {
  getKavitaBookLink,
  getKavitaChapterProgress,
  getKavitaSeriesRating,
  updateKavitaChapterProgress,
  updateKavitaSeriesRating,
} from './kavita';
import {
  getKosyncDocumentHash,
  getKosyncSettings,
  getKosyncProgress,
  updateKosyncProgress,
  type KosyncSettings,
} from './kosync';

/**
 * Orchestrates the two progress backends for locally imported books:
 * Kavita (when the book came from a Kavita OPDS catalog) and KOReader
 * kosync (when the user configured a kosync server). Both ultimately work
 * with an overall 0..1 ratio for the book; Kavita chapters imported from
 * OPDS are single files, so the local novel ratio matches the Kavita
 * chapter ratio directly.
 */

export type RemoteProgressSource = 'kavita' | 'kosync';

export interface RemoteBookProgress {
  ratio: number;
  source: RemoteProgressSource;
}

export const sortChaptersForReading = (
  chapters: ChapterInfo[],
): ChapterInfo[] =>
  [...chapters].sort((a, b) => {
    const positionA = a.position ?? a.id;
    const positionB = b.position ?? b.id;
    return positionA - positionB || a.id - b.id;
  });

export const computeOverallRatio = (
  chapters: ChapterInfo[],
  chapterId: number,
  chapterProgressPercent: number,
): number | undefined => {
  const total = chapters.length;
  if (!total) {
    return undefined;
  }
  const index = chapters.findIndex(chapter => chapter.id === chapterId);
  if (index < 0) {
    return undefined;
  }
  const within = Math.min(1, Math.max(0, chapterProgressPercent / 100));
  return (index + within) / total;
};

export const locateChapterAtRatio = (
  chapters: ChapterInfo[],
  ratio: number,
):
  | { chapter: ChapterInfo; index: number; intraPercent: number }
  | undefined => {
  const total = chapters.length;
  if (!total) {
    return undefined;
  }
  const clamped = Math.min(0.999999, Math.max(0, ratio));
  const index = Math.floor(clamped * total);
  return {
    chapter: chapters[index],
    index,
    intraPercent: (clamped * total - index) * 100,
  };
};

const kavitaSyncEnabled = (): boolean =>
  getOpdsSettings()?.syncProgress ?? true;

const kosyncUsable = (
  settings: KosyncSettings | undefined,
): settings is KosyncSettings =>
  !!settings?.enabled && !!settings.username && !!settings.userKey;

export const getRemoteBookProgress = async (
  novelId: number,
): Promise<RemoteBookProgress | undefined> => {
  if (kavitaSyncEnabled()) {
    const link = getKavitaBookLink(novelId);
    if (link) {
      try {
        const ratio = await getKavitaChapterProgress(novelId, link);
        if (ratio !== undefined) {
          return { ratio, source: 'kavita' };
        }
      } catch {
        // Fall through to kosync / local progress.
      }
    }
  }

  const settings = getKosyncSettings();
  if (kosyncUsable(settings)) {
    const hash = getKosyncDocumentHash(novelId);
    if (hash) {
      try {
        const remote = await getKosyncProgress(hash, settings);
        if (remote) {
          return {
            ratio: Math.min(1, Math.max(0, remote.percentage)),
            source: 'kosync',
          };
        }
      } catch {
        // Offline: keep reading locally.
      }
    }
  }
  return undefined;
};

/** Pulls the Kavita user rating into the local novel (best effort). */
export const pullKavitaRatingForNovel = async (
  novelId: number,
): Promise<number | undefined> => {
  if (!kavitaSyncEnabled()) {
    return undefined;
  }
  const link = getKavitaBookLink(novelId);
  if (!link) {
    return undefined;
  }
  try {
    const rating = await getKavitaSeriesRating(link);
    if (rating !== undefined && rating > 0) {
      await updateNovelRating(novelId, rating);
    }
    return rating;
  } catch {
    return undefined;
  }
};

export const pushKavitaRatingForNovel = async (
  novelId: number,
  rating: number,
): Promise<boolean> => {
  if (!kavitaSyncEnabled()) {
    return false;
  }
  const link = getKavitaBookLink(novelId);
  if (!link) {
    return false;
  }
  try {
    return await updateKavitaSeriesRating(link, rating);
  } catch {
    return false;
  }
};

export const pushBookProgress = async (
  novelId: number,
  ratio: number,
  progressLabel?: string,
): Promise<void> => {
  const clamped = Math.min(1, Math.max(0, ratio));
  if (kavitaSyncEnabled()) {
    const link = getKavitaBookLink(novelId);
    if (link) {
      await updateKavitaChapterProgress(novelId, link, clamped).catch(
        () => false,
      );
      return;
    }
  }

  const settings = getKosyncSettings();
  if (kosyncUsable(settings)) {
    const hash = getKosyncDocumentHash(novelId);
    if (hash) {
      await updateKosyncProgress(
        {
          document: hash,
          percentage: clamped,
          progress: progressLabel,
          device: 'Heavenly Novel',
        },
        settings,
      ).catch(() => false);
    }
  }
};

const PUSH_INTERVAL_MS = 15000;
const lastPushAt = new Map<number, number>();
const lastPushedRatio = new Map<number, number>();

/**
 * Fire-and-forget progress push from the reader's saveProgress path.
 * Throttled so scrolling does not hammer the server, and silent on any
 * failure (offline reading must never break).
 */
export const scheduleBookProgressSync = (
  novelId: number,
  chapterId: number,
  chapterProgressPercent: number,
): void => {
  // Cheap early exit: most books have no sync backend configured at all.
  const hasKavita = kavitaSyncEnabled() && !!getKavitaBookLink(novelId);
  const kosyncSettings = getKosyncSettings();
  const hasKosync =
    kosyncUsable(kosyncSettings) && !!getKosyncDocumentHash(novelId);
  if (!hasKavita && !hasKosync) {
    return;
  }
  const now = Date.now();
  const lastAt = lastPushAt.get(novelId) ?? 0;
  if (now - lastAt < PUSH_INTERVAL_MS) {
    return;
  }
  lastPushAt.set(novelId, now);
  void (async () => {
    try {
      const chapters = sortChaptersForReading(await getNovelChapters(novelId));
      const ratio = computeOverallRatio(
        chapters,
        chapterId,
        chapterProgressPercent,
      );
      if (ratio === undefined) {
        return;
      }
      const previous = lastPushedRatio.get(novelId);
      if (previous !== undefined && Math.abs(previous - ratio) < 0.002) {
        return;
      }
      lastPushedRatio.set(novelId, ratio);
      await pushBookProgress(novelId, ratio, `chapter-${chapterId}`);
    } catch {
      // Sync is best-effort only.
    }
  })();
};
