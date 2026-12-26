import { and, eq, inArray } from 'drizzle-orm';

import { dbManager } from '@database/db';
import { chapterSchema, chapterTranslationSchema } from '@database/schema';

export const getChapterTranslation = async (
  chapterId: number,
  targetLanguage: string,
  provider: string,
) =>
  dbManager
    .select()
    .from(chapterTranslationSchema)
    .where(
      and(
        eq(chapterTranslationSchema.chapterId, chapterId),
        eq(chapterTranslationSchema.targetLanguage, targetLanguage),
        eq(chapterTranslationSchema.provider, provider),
      ),
    )
    .get();

export const getTranslatedChapterIds = async (
  novelId: number,
  targetLanguage: string,
  provider: string,
): Promise<Set<number>> => {
  const rows = await dbManager
    .select({ chapterId: chapterTranslationSchema.chapterId })
    .from(chapterTranslationSchema)
    .innerJoin(
      chapterSchema,
      eq(chapterTranslationSchema.chapterId, chapterSchema.id),
    )
    .where(
      and(
        eq(chapterSchema.novelId, novelId),
        eq(chapterTranslationSchema.targetLanguage, targetLanguage),
        eq(chapterTranslationSchema.provider, provider),
      ),
    )
    .all();

  return new Set(rows.map(row => row.chapterId));
};

export const saveChapterTranslation = async (entry: {
  chapterId: number;
  targetLanguage: string;
  provider: string;
  content: string;
}) => {
  const now = new Date().toISOString();
  await dbManager.write(async tx => {
    await tx
      .insert(chapterTranslationSchema)
      .values({
        chapterId: entry.chapterId,
        targetLanguage: entry.targetLanguage,
        provider: entry.provider,
        content: entry.content,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          chapterTranslationSchema.chapterId,
          chapterTranslationSchema.targetLanguage,
          chapterTranslationSchema.provider,
        ],
        set: { content: entry.content, updatedAt: now },
      })
      .run();
  });
};

export const deleteChapterTranslations = async (chapterId: number) => {
  await dbManager.write(async tx => {
    await tx
      .delete(chapterTranslationSchema)
      .where(eq(chapterTranslationSchema.chapterId, chapterId))
      .run();
  });
};

/**
 * Drops the stored translations of a whole novel for one language/provider,
 * so the next run translates from the current glossary instead of returning
 * the previous result. The subquery keeps this working for novels with more
 * chapters than SQLite's bound-parameter limit.
 */
export const deleteNovelTranslations = async (
  novelId: number,
  targetLanguage: string,
  provider: string,
) => {
  await dbManager.write(async tx => {
    await tx
      .delete(chapterTranslationSchema)
      .where(
        and(
          inArray(
            chapterTranslationSchema.chapterId,
            tx
              .select({ id: chapterSchema.id })
              .from(chapterSchema)
              .where(eq(chapterSchema.novelId, novelId)),
          ),
          eq(chapterTranslationSchema.targetLanguage, targetLanguage),
          eq(chapterTranslationSchema.provider, provider),
        ),
      )
      .run();
  });
};
