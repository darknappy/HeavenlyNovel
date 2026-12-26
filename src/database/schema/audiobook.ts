import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const audiobook = sqliteTable('Audiobook', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  novelId: integer('novelId'),
  chapterId: integer('chapterId'),
  title: text('title').notNull(),
  filePath: text('filePath').notNull(),
  duration: integer('duration'),
  position: integer('position').default(0),
  importedAt: text('importedAt'),
});

export type AudiobookRow = typeof audiobook.$inferSelect;
export type AudiobookInsert = typeof audiobook.$inferInsert;
