import { eq, sql } from 'drizzle-orm';

import { dbManager } from '@database/db';
import { chapterSchema, novelSchema } from '@database/schema';
import { getReadingActivity } from './ReadingSessionQueries';

export interface CultivationDbStats {
  chaptersRead: number;
  completedNovels: number;
  minutesRead: number;
  currentStreak: number;
  bestStreak: number;
}

const MS_PER_MINUTE = 60_000;

export const getCultivationStatsFromDb =
  async (): Promise<CultivationDbStats> => {
    const [library, timeSpent, activity] = await Promise.all([
      dbManager
        .select({
          chaptersRead: sql<number>`COALESCE(SUM(
            CASE WHEN ${novelSchema.totalChapters} > 0
              THEN MAX(${novelSchema.totalChapters} - ${novelSchema.chaptersUnread}, 0)
              ELSE 0 END
          ), 0)`,
          completedNovels: sql<number>`COALESCE(SUM(
            CASE WHEN ${novelSchema.totalChapters} > 0
              AND ${novelSchema.chaptersUnread} = 0 THEN 1 ELSE 0 END
          ), 0)`,
        })
        .from(novelSchema)
        .where(eq(novelSchema.inLibrary, true))
        .get(),
      dbManager
        .select({
          milliseconds: sql<number>`COALESCE(SUM(${chapterSchema.timeSpent}), 0)`,
        })
        .from(chapterSchema)
        .innerJoin(novelSchema, eq(chapterSchema.novelId, novelSchema.id))
        .where(eq(novelSchema.inLibrary, true))
        .get(),
      getReadingActivity(),
    ]);

    const minutesFromChapters = Math.floor(
      (timeSpent?.milliseconds ?? 0) / MS_PER_MINUTE,
    );
    const minutesFromSessions = Math.floor(activity.totalSeconds / 60);

    return {
      chaptersRead: library?.chaptersRead ?? 0,
      completedNovels: library?.completedNovels ?? 0,
      // Sessions and chapter timers can disagree after a crash; the larger
      // value avoids losing progress without ever double-counting.
      minutesRead: Math.max(minutesFromChapters, minutesFromSessions),
      currentStreak: activity.currentStreak,
      bestStreak: activity.bestStreak,
    };
  };
