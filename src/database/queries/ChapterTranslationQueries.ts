import { and, eq } from 'drizzle-orm';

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
