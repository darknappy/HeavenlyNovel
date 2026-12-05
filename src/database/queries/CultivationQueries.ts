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
  todayChapters: number;
  todayMinutes: number;
}

// Only chapters that were actually opened (readTime set) count towards
// cultivation, and only up to a daily cap, so marking a whole novel as read
// in one click or farming thousands of chapters in a day cannot inflate XP.
const DAILY_CHAPTER_XP_CAP = 40;
const MS_PER_MINUTE = 60_000;

export const getCultivationStatsFromDb =
  async (): Promise<CultivationDbStats> => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const [library, timeSpent, activity] = await Promise.all([
      dbManager
        .select({
          chaptersRead: sql<number>`COALESCE((
            SELECT SUM(daily_capped) FROM (
              SELECT MIN(COUNT(*), ${DAILY_CHAPTER_XP_CAP}) AS daily_capped
              FROM Chapter
              INNER JOIN Novel ON Chapter.novelId = Novel.id
              WHERE Novel.inLibrary = 1
                AND Chapter.readTime IS NOT NULL
              GROUP BY DATE(Chapter.readTime)
            )
          ), 0)`,
          completedNovels: sql<number>`COALESCE(SUM(
            CASE WHEN ${novelSchema.totalChapters} > 0
              AND (
                SELECT COUNT(*) FROM Chapter
                WHERE Chapter.novelId = Novel.id
                  AND Chapter.readTime IS NOT NULL
              ) >= Novel.totalChapters
            THEN 1 ELSE 0 END
          ), 0)`,
          todayChapters: sql<number>`COALESCE((
            SELECT COUNT(*) FROM Chapter
            INNER JOIN Novel ON Chapter.novelId = Novel.id
            WHERE Novel.inLibrary = 1
              AND Chapter.readTime IS NOT NULL
              AND DATE(Chapter.readTime) = ${todayKey}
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
      todayChapters: library?.todayChapters ?? 0,
      todayMinutes: Math.floor(activity.todaySeconds / 60),
    };
  };
