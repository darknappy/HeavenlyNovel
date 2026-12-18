import { desc, eq, sql } from 'drizzle-orm';

import { dbManager } from '@database/db';
import { chapterSchema, novelSchema } from '@database/schema';

import {
  getAllReadingDays,
  getReadingActivity,
  type ReadingActivity,
  type ReadingDay,
} from './ReadingSessionQueries';

export interface ChaptersByDay {
  day: string;
  chapters: number;
}

export interface NovelsReadByYear {
  year: number;
  novels: number;
}

export interface PeriodNovel {
  id: number;
  name: string;
  author: string | null;
  cover: string | null;
  path: string;
  pluginId: string;
  /** Chapters of this novel opened in the period (by last opening day). */
  chaptersOpened: number;
  totalChapters: number;
  readChapters: number;
  timeSpentMilliseconds: number;
  completed: boolean;
  lastReadAt: string | null;
}

export interface CurrentBookProgress {
  id: number;
  name: string;
  author: string | null;
  cover: string | null;
  path: string;
  pluginId: string;
  totalChapters: number;
  readChapters: number;
  timeSpentMilliseconds: number;
  /** Chapters opened in the last 30 days, for the reading pace estimate. */
  pace30Chapters: number;
  lastReadAt: string | null;
  completed: boolean;
}

export interface ReadingInsightsDbData {
  activity: ReadingActivity;
  /** Every day with recorded reading time, oldest first. */
  allDays: ReadingDay[];
  /** Chapters opened per local day, oldest first. */
  chaptersByDay: ChaptersByDay[];
  /** Chapters opened per hour of day (index 0-23), from the last opening. */
  chaptersByHour: number[];
  chaptersRead: number;
  distinctNovelsRead: number;
  completedNovels: number;
  completedThisYear: number;
  /** Author of each completed novel, for the author-variety achievements. */
  completedAuthors: string[];
  maxBookMilliseconds: number;
  novelsReadByYear: NovelsReadByYear[];
  /** Most recently read novel still in the library, if any. */
  currentBook: CurrentBookProgress | null;
}

const completedCaseSql = sql<number>`CASE WHEN ${novelSchema.totalChapters} > 0
  AND (
    SELECT COUNT(*) FROM Chapter
    WHERE Chapter.novelId = Novel.id
      AND Chapter.readTime IS NOT NULL
  ) >= Novel.totalChapters
THEN 1 ELSE 0 END`;

const completedThisYearSql = sql<number>`CASE WHEN ${novelSchema.totalChapters} > 0
  AND (
    SELECT COUNT(*) FROM Chapter
    WHERE Chapter.novelId = Novel.id
      AND Chapter.readTime IS NOT NULL
  ) >= Novel.totalChapters
  AND CAST(strftime('%Y', (
    SELECT MAX(Chapter.readTime) FROM Chapter
    WHERE Chapter.novelId = Novel.id
  )) AS INTEGER) = CAST(strftime('%Y', 'now', 'localtime') AS INTEGER)
THEN 1 ELSE 0 END`;

/**
 * Novels opened in a local day range (`YYYY-MM-DD` inclusive), most opened
 * first. Chapter counts are by last opening day (`readTime`), so they are a
 * proxy: rereading a chapter moves it to the later period.
 */
export const getNovelsInPeriodFromDb = async (
  fromDay: string,
  toDay: string,
): Promise<PeriodNovel[]> => {
  const rows = await dbManager
    .select({
      id: novelSchema.id,
      name: novelSchema.name,
      author: novelSchema.author,
      cover: novelSchema.cover,
      path: novelSchema.path,
      pluginId: novelSchema.pluginId,
      chaptersOpened: sql<number>`COUNT(*)`,
      totalChapters: novelSchema.totalChapters,
      readChapters: sql<number>`(
        SELECT COUNT(*) FROM Chapter AS all_ch
        WHERE all_ch.novelId = Novel.id AND all_ch.readTime IS NOT NULL
      )`,
      timeSpentMilliseconds: sql<number>`COALESCE((
        SELECT SUM(all_ch.timeSpent) FROM Chapter AS all_ch
        WHERE all_ch.novelId = Novel.id
      ), 0)`,
      completedFlag: completedCaseSql,
      lastReadAt: sql<string | null>`MAX(${chapterSchema.readTime})`,
    })
    .from(chapterSchema)
    .innerJoin(novelSchema, eq(chapterSchema.novelId, novelSchema.id))
    .where(
      sql`${novelSchema.inLibrary} = 1
        AND ${chapterSchema.readTime} IS NOT NULL
        AND DATE(${chapterSchema.readTime}) BETWEEN ${fromDay} AND ${toDay}`,
    )
    .groupBy(novelSchema.id)
    .orderBy(
      desc(sql<number>`COUNT(*)`),
      desc(sql`MAX(${chapterSchema.readTime})`),
    )
    .limit(60)
    .all();

  return rows.map(row => ({
    id: row.id,
    name: row.name,
    author: row.author,
    cover: row.cover,
    path: row.path,
    pluginId: row.pluginId,
    chaptersOpened: row.chaptersOpened,
    totalChapters: row.totalChapters ?? 0,
    readChapters: row.readChapters,
    timeSpentMilliseconds: row.timeSpentMilliseconds,
    completed: row.completedFlag === 1,
    lastReadAt: row.lastReadAt,
  }));
};

/** The novel read most recently (by `lastReadAt`), with pace data. */
export const getCurrentBookProgressFromDb =
  async (): Promise<CurrentBookProgress | null> => {
    const row = await dbManager
      .select({
        id: novelSchema.id,
        name: novelSchema.name,
        author: novelSchema.author,
        cover: novelSchema.cover,
        path: novelSchema.path,
        pluginId: novelSchema.pluginId,
        totalChapters: novelSchema.totalChapters,
        // MAX(readTime) per novel instead of the lastReadAt column, which a
        // trigger only maintains on chapter updates.
        lastReadAt: sql<string | null>`(
          SELECT MAX(Chapter.readTime) FROM Chapter
          WHERE Chapter.novelId = Novel.id
        )`,
        completedFlag: completedCaseSql,
        readChapters: sql<number>`(
          SELECT COUNT(*) FROM Chapter
          WHERE Chapter.novelId = Novel.id AND Chapter.readTime IS NOT NULL
        )`,
        timeSpentMilliseconds: sql<number>`COALESCE((
          SELECT SUM(Chapter.timeSpent) FROM Chapter
          WHERE Chapter.novelId = Novel.id
        ), 0)`,
        pace30Chapters: sql<number>`(
          SELECT COUNT(*) FROM Chapter
          WHERE Chapter.novelId = Novel.id
            AND Chapter.readTime IS NOT NULL
            AND DATE(Chapter.readTime) >= DATE('now', 'localtime', '-30 days')
        )`,
      })
      .from(novelSchema)
      .where(
        sql`${novelSchema.inLibrary} = 1 AND EXISTS (
          SELECT 1 FROM Chapter
          WHERE Chapter.novelId = Novel.id AND Chapter.readTime IS NOT NULL
        )`,
      )
      .orderBy(
        desc(sql`(
          SELECT MAX(Chapter.readTime) FROM Chapter
          WHERE Chapter.novelId = Novel.id
        )`),
      )
      .limit(1)
      .get();

    if (!row) {
      return null;
    }
    return {
      id: row.id,
      name: row.name,
      author: row.author,
      cover: row.cover,
      path: row.path,
      pluginId: row.pluginId,
      totalChapters: row.totalChapters ?? 0,
      readChapters: row.readChapters,
      timeSpentMilliseconds: row.timeSpentMilliseconds,
      pace30Chapters: row.pace30Chapters,
      lastReadAt: row.lastReadAt,
      completed: row.completedFlag === 1,
    };
  };

export const getReadingInsightsDataFromDb =
  async (): Promise<ReadingInsightsDbData> => {
    const daySql = sql<string>`DATE(${chapterSchema.readTime})`;

    const [
      activity,
      allDays,
      chaptersByDayRows,
      chaptersByHourRows,
      totals,
      novelsByYearRows,
      completedAuthorRows,
      currentBook,
    ] = await Promise.all([
      getReadingActivity(),
      getAllReadingDays(),
      dbManager
        .select({ day: daySql, chapters: sql<number>`COUNT(*)` })
        .from(chapterSchema)
        .innerJoin(novelSchema, eq(chapterSchema.novelId, novelSchema.id))
        .where(
          sql`${novelSchema.inLibrary} = 1 AND ${chapterSchema.readTime} IS NOT NULL`,
        )
        .groupBy(daySql)
        .orderBy(daySql)
        .all(),
      dbManager
        .select({
          hour: sql<number>`CAST(strftime('%H', ${chapterSchema.readTime}) AS INTEGER)`,
          chapters: sql<number>`COUNT(*)`,
        })
        .from(chapterSchema)
        .innerJoin(novelSchema, eq(chapterSchema.novelId, novelSchema.id))
        .where(
          sql`${novelSchema.inLibrary} = 1 AND ${chapterSchema.readTime} IS NOT NULL`,
        )
        .groupBy(
          sql`CAST(strftime('%H', ${chapterSchema.readTime}) AS INTEGER)`,
        )
        .all(),
      dbManager
        .select({
          chaptersRead: sql<number>`COALESCE((
            SELECT COUNT(*) FROM Chapter
            INNER JOIN Novel ON Chapter.novelId = Novel.id
            WHERE Novel.inLibrary = 1 AND Chapter.readTime IS NOT NULL
          ), 0)`,
          distinctNovelsRead: sql<number>`COALESCE((
            SELECT COUNT(DISTINCT Chapter.novelId) FROM Chapter
            INNER JOIN Novel ON Chapter.novelId = Novel.id
            WHERE Novel.inLibrary = 1 AND Chapter.readTime IS NOT NULL
          ), 0)`,
          completedNovels: sql<number>`COALESCE(SUM(${completedCaseSql}), 0)`,
          completedThisYear: sql<number>`COALESCE(SUM(${completedThisYearSql}), 0)`,
          maxBookMilliseconds: sql<number>`COALESCE((
            SELECT MAX(book_time) FROM (
              SELECT SUM(Chapter.timeSpent) AS book_time FROM Chapter
              INNER JOIN Novel ON Chapter.novelId = Novel.id
              WHERE Novel.inLibrary = 1
              GROUP BY Chapter.novelId
            )
          ), 0)`,
        })
        .from(novelSchema)
        .where(eq(novelSchema.inLibrary, true))
        .get(),
      dbManager
        .select({
          year: sql<number>`CAST(strftime('%Y', ${chapterSchema.readTime}) AS INTEGER)`,
          novels: sql<number>`COUNT(DISTINCT ${chapterSchema.novelId})`,
        })
        .from(chapterSchema)
        .innerJoin(novelSchema, eq(chapterSchema.novelId, novelSchema.id))
        .where(
          sql`${novelSchema.inLibrary} = 1 AND ${chapterSchema.readTime} IS NOT NULL`,
        )
        .groupBy(
          sql`CAST(strftime('%Y', ${chapterSchema.readTime}) AS INTEGER)`,
        )
        .orderBy(
          desc(sql`CAST(strftime('%Y', ${chapterSchema.readTime}) AS INTEGER)`),
        )
        .all(),
      dbManager
        .select({
          author: novelSchema.author,
          completed: completedCaseSql,
        })
        .from(novelSchema)
        .where(
          sql`${novelSchema.inLibrary} = 1 AND ${novelSchema.author} IS NOT NULL AND TRIM(${novelSchema.author}) != ''`,
        )
        .all(),
      getCurrentBookProgressFromDb(),
    ]);

    const chaptersByHour = Array.from({ length: 24 }, () => 0);
    for (const row of chaptersByHourRows) {
      if (row.hour >= 0 && row.hour < 24) {
        chaptersByHour[row.hour] = row.chapters;
      }
    }

    return {
      activity,
      allDays: allDays.filter(day => day.seconds > 0),
      chaptersByDay: chaptersByDayRows.filter(row => row.day != null),
      chaptersByHour,
      chaptersRead: totals?.chaptersRead ?? 0,
      distinctNovelsRead: totals?.distinctNovelsRead ?? 0,
      completedNovels: totals?.completedNovels ?? 0,
      completedThisYear: totals?.completedThisYear ?? 0,
      completedAuthors: completedAuthorRows
        .filter(row => row.completed === 1 && row.author?.trim())
        .map(row => row.author as string),
      maxBookMilliseconds: totals?.maxBookMilliseconds ?? 0,
      novelsReadByYear: novelsByYearRows.filter(row => row.year != null),
      currentBook,
    };
  };
