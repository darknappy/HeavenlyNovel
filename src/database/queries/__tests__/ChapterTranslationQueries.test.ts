import './mockDb';
import { setupTestDatabase, getTestDb, teardownTestDatabase } from './setup';
import { insertTestNovel, insertTestChapter, clearAllTables } from './testData';
import { chapterTranslationSchema } from '@database/schema';

import {
  deleteNovelTranslations,
  getTranslatedChapterIds,
} from '../ChapterTranslationQueries';

const insertTranslation = async (
  chapterId: number,
  targetLanguage: string,
  provider: string,
) => {
  await getTestDb()
    .drizzleDb.insert(chapterTranslationSchema)
    .values({
      chapterId,
      targetLanguage,
      provider,
      content: '<p>Traducido</p>',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .run();
};

describe('ChapterTranslationQueries', () => {
  beforeEach(() => {
    const testDb = setupTestDatabase();
    clearAllTables(testDb);
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it('returns only the chapters of the novel translated by that provider and language', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, { inLibrary: true });
    const otherNovelId = await insertTestNovel(testDb, { inLibrary: true });
    const chapterOne = await insertTestChapter(testDb, novelId);
    const chapterTwo = await insertTestChapter(testDb, novelId);
    const otherChapter = await insertTestChapter(testDb, otherNovelId);

    await insertTranslation(chapterOne, 'es', 'google');
    await insertTranslation(chapterTwo, 'fr', 'google');
    await insertTranslation(otherChapter, 'es', 'google');

    const translated = await getTranslatedChapterIds(novelId, 'es', 'google');

    expect(translated).toEqual(new Set([chapterOne]));
  });

  it('distinguishes providers', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, { inLibrary: true });
    const chapterId = await insertTestChapter(testDb, novelId);

    await insertTranslation(chapterId, 'es', 'gemini');

    expect(await getTranslatedChapterIds(novelId, 'es', 'google')).toEqual(
      new Set(),
    );
    expect(await getTranslatedChapterIds(novelId, 'es', 'gemini')).toEqual(
      new Set([chapterId]),
    );
  });

  it('deletes only the chosen novel, language and provider', async () => {
    const testDb = getTestDb();
    const novelId = await insertTestNovel(testDb, { inLibrary: true });
    const otherNovelId = await insertTestNovel(testDb, { inLibrary: true });
    const chapterId = await insertTestChapter(testDb, novelId);
    const otherChapter = await insertTestChapter(testDb, otherNovelId);

    await insertTranslation(chapterId, 'es', 'google');
    await insertTranslation(chapterId, 'es', 'gemini');
    await insertTranslation(chapterId, 'fr', 'google');
    await insertTranslation(otherChapter, 'es', 'google');

    await deleteNovelTranslations(novelId, 'es', 'google');

    expect(await getTranslatedChapterIds(novelId, 'es', 'google')).toEqual(
      new Set(),
    );
    expect(await getTranslatedChapterIds(novelId, 'es', 'gemini')).toEqual(
      new Set([chapterId]),
    );
    expect(await getTranslatedChapterIds(novelId, 'fr', 'google')).toEqual(
      new Set([chapterId]),
    );
    expect(await getTranslatedChapterIds(otherNovelId, 'es', 'google')).toEqual(
      new Set([otherChapter]),
    );
  });
});
