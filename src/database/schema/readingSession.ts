import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * One row per calendar day, with the milliseconds spent reading that day. The
 * chapter-level `timeSpent` column is cumulative, so it cannot answer
 * questions like "how much did I read this week?".
 *
 * Milliseconds (not seconds) keep the small chunks reported on every tap or
 * scroll from rounding down to zero.
 */
export const readingSession = sqliteTable('ReadingSession', {
  day: text('day').primaryKey(),
  milliseconds: integer('milliseconds').notNull().default(0),
});

export type ReadingSessionRow = typeof readingSession.$inferSelect;
export type ReadingSessionInsert = typeof readingSession.$inferInsert;
