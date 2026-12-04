import { category } from './category';
import { novel } from './novel';
import { chapter } from './chapter';
import { novelCategory } from './novelCategory';
import { repository } from './repository';
import { readingSession } from './readingSession';
import { glossary } from './glossary';
import { chapterTranslation } from './chapterTranslation';
import { audiobook } from './audiobook';

export {
  category as categorySchema,
  type CategoryRow,
  type CategoryInsert,
} from './category';
export { novel as novelSchema, type NovelRow, type NovelInsert } from './novel';
export {
  chapter as chapterSchema,
  type ChapterRow,
  type ChapterInsert,
} from './chapter';
export {
  novelCategory as novelCategorySchema,
  type NovelCategoryRow,
  type NovelCategoryInsert,
} from './novelCategory';
export {
  repository as repositorySchema,
  type RepositoryRow,
  type RepositoryInsert,
} from './repository';
export {
  readingSession as readingSessionSchema,
  type ReadingSessionRow,
  type ReadingSessionInsert,
} from './readingSession';
export {
  glossary as glossarySchema,
  type GlossaryRow,
  type GlossaryInsert,
} from './glossary';
export {
  chapterTranslation as chapterTranslationSchema,
  type ChapterTranslationRow,
  type ChapterTranslationInsert,
} from './chapterTranslation';
export {
  audiobook as audiobookSchema,
  type AudiobookRow,
  type AudiobookInsert,
} from './audiobook';

/**
 * Unified schema object containing all database tables
 * Use this with Drizzle ORM for type-safe database operations
 */
export const schema = {
  category,
  novel,
  chapter,
  novelCategory,
  repository,
  readingSession,
  glossary,
  chapterTranslation,
  audiobook,
} as const;

export type Schema = typeof schema;
