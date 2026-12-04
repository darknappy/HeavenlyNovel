import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const glossary = sqliteTable('Glossary', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  novelId: integer('novelId').notNull(),
  source: text('source').notNull(),
  target: text('target').notNull(),
  type: text('type').default('name'),
  notes: text('notes'),
  createdAt: text('createdAt'),
});

export type GlossaryRow = typeof glossary.$inferSelect;
export type GlossaryInsert = typeof glossary.$inferInsert;
