import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const chapterTranslation = sqliteTable(
  'ChapterTranslation',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    chapterId: integer('chapterId').notNull(),
    targetLanguage: text('targetLanguage').notNull(),
    provider: text('provider').notNull(),
    content: text('content').notNull(),
    createdAt: text('createdAt'),
    updatedAt: text('updatedAt'),
  },
  table => [
    uniqueIndex('chapter_translation_unique').on(
      table.chapterId,
      table.targetLanguage,
      table.provider,
    ),
  ],
);

export type ChapterTranslationRow = typeof chapterTranslation.$inferSelect;
export type ChapterTranslationInsert = typeof chapterTranslation.$inferInsert;
