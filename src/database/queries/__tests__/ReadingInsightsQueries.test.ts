/**
 * Tests for ReadingInsightsQueries
 *
 * These tests use a real in-memory database to verify actual data returned by queries.
 */

import './mockDb';
import { setupTestDatabase, getTestDb, teardownTestDatabase } from './setup';
import { insertTestNovel, insertTestChapter, clearAllTables } from './testData';

import { readingSessionSchema } from '@database/schema';
import {
  getCurrentBookProgressFromDb,
  getNovelsInPeriodFromDb,
  getReadingInsightsDataFromDb,
} from '../ReadingInsightsQueries';

describe('ReadingInsightsQueries', () => {
  beforeEach(() => {
    const testDb = setupTestDatabase();
    clearAllTables(testDb);
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it('aggregates sessions, chapters and completed novels from the library only', async () => {
    const testDb = getTestDb();
    const year = new Date().getFullYear();

    const novelId = await insertTestNovel(testDb, {
      inLibrary: true,
      author: 'Autor Uno',
      name: 'Novela completada',
    });
    await insertTestChapter(testDb, novelId, {
      readTime: `${year}-01-05 02:30:00`,
      unread: false,
      timeSpent: 3_600_000,
    });
    await insertTestChapter(testDb, novelId, {
      readTime: `${year}-01-05 03:10:00`,
      unread: false,
      timeSpent: 1_800_000,
    });
    await insertTestChapter(testDb, novelId, {
      readTime: `${year}-02-01 12:15:00`,
      unread: false,
      timeSpent: 600_000,
    });

    const otherNovelId = await insertTestNovel(testDb, {
      inLibrary: true,
      name: 'Novela en curso',
    });
    await insertTestChapter(testDb, otherNovelId, {
      readTime: `${year}-02-01 09:00:00`,
      unread: false,
      timeSpent: 300_000,
    });
    // An unread chapter keeps this novel from counting as completed.
    await insertTestChapter(testDb, otherNovelId, { unread: true });

    const outsideId = await insertTestNovel(testDb, {
      inLibrary: false,
      name: 'Fuera de la biblioteca',
    });
    await insertTestChapter(testDb, outsideId, {
      readTime: `${year}-01-05 02:00:00`,
      unread: false,
      timeSpent: 9_999_999,
    });

    await testDb.drizzleDb.insert(readingSessionSchema).values([
      { day: `${year}-01-05`, milliseconds: 5_400_000 },
      { day: `${year}-02-01`, milliseconds: 900_000 },
      { day: `${year}-02-02`, milliseconds: 0 },
    ]);

    const result = await getReadingInsightsDataFromDb();

    expect(result.allDays).toEqual([
      { day: `${year}-01-05`, seconds: 5400 },
      { day: `${year}-02-01`, seconds: 900 },
    ]);
    expect(result.chaptersByDay).toEqual([
      { day: `${year}-01-05`, chapters: 2 },
      { day: `${year}-02-01`, chapters: 2 },
    ]);
    // 02:30 and 03:10 openings, plus 09:00 and 12:15.
    expect(result.chaptersByHour[2]).toBe(1);
    expect(result.chaptersByHour[3]).toBe(1);
    expect(result.chaptersByHour[9]).toBe(1);
    expect(result.chaptersByHour[12]).toBe(1);

    expect(result.chaptersRead).toBe(4);
    expect(result.distinctNovelsRead).toBe(2);
    expect(result.completedNovels).toBe(1);
    expect(result.completedThisYear).toBe(1);
    expect(result.completedAuthors).toEqual(['Autor Uno']);
    expect(result.maxBookMilliseconds).toBe(3_600_000 + 1_800_000 + 600_000);
    expect(result.novelsReadByYear).toEqual([{ year, novels: 2 }]);
  });

  it('lists novels opened in a period and the current book', async () => {
    const testDb = getTestDb();
    const year = new Date().getFullYear();

    const novelId = await insertTestNovel(testDb, {
      inLibrary: true,
      author: 'Autor Uno',
      name: 'Novela completada',
      cover: 'file:///covers/uno.png',
    });
    await insertTestChapter(testDb, novelId, {
      readTime: `${year}-01-05 02:30:00`,
      unread: false,
      timeSpent: 3_600_000,
    });
    await insertTestChapter(testDb, novelId, {
      readTime: `${year}-01-05 03:10:00`,
      unread: false,
      timeSpent: 1_800_000,
    });
    await insertTestChapter(testDb, novelId, {
      readTime: `${year}-02-01 12:15:00`,
      unread: false,
      timeSpent: 600_000,
    });

    const otherNovelId = await insertTestNovel(testDb, {
      inLibrary: true,
      name: 'Novela en curso',
    });
    await insertTestChapter(testDb, otherNovelId, {
      readTime: `${year}-02-01 09:00:00`,
      unread: false,
      timeSpent: 300_000,
    });
    await insertTestChapter(testDb, otherNovelId, { unread: true });

    const january = await getNovelsInPeriodFromDb(
      `${year}-01-01`,
      `${year}-01-31`,
    );
    expect(january).toHaveLength(1);
    expect(january[0]).toMatchObject({
      id: novelId,
      name: 'Novela completada',
      chaptersOpened: 2,
      readChapters: 3,
      timeSpentMilliseconds: 6_000_000,
      completed: true,
    });

    const february = await getNovelsInPeriodFromDb(
      `${year}-02-01`,
      `${year}-02-28`,
    );
    expect(february.map(novel => novel.name)).toEqual([
      'Novela completada',
      'Novela en curso',
    ]);

    const current = await getCurrentBookProgressFromDb();
    expect(current).toMatchObject({
      id: novelId,
      name: 'Novela completada',
      readChapters: 3,
      timeSpentMilliseconds: 6_000_000,
      completed: true,
    });

    const data = await getReadingInsightsDataFromDb();
    expect(data.currentBook?.id).toBe(novelId);
  });

  it('returns zeros for an empty library', async () => {
    const result = await getReadingInsightsDataFromDb();

    expect(result.allDays).toEqual([]);
    expect(result.chaptersByDay).toEqual([]);
    expect(result.chaptersByHour).toHaveLength(24);
    expect(result.chaptersRead).toBe(0);
    expect(result.completedNovels).toBe(0);
    expect(result.completedThisYear).toBe(0);
    expect(result.maxBookMilliseconds).toBe(0);
  });
});
