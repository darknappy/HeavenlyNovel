import { getString } from '@i18n/translations';

const escapeSqlString = (value: string) => value.replace(/'/g, "''");

// if category with id = 2 exists, nothing in db.ts file is executed
export const createCategoryDefaultQuery = `
INSERT OR IGNORE INTO Category (id, name, sort) VALUES 
  (1, '${escapeSqlString(getString('categories.default'))}', 1),
  (2, '${escapeSqlString(getString('categories.local'))}', 2)
`;

export const repairDefaultCategoryNameQuery = `
UPDATE Category
SET name = '${escapeSqlString(getString('categories.default'))}'
WHERE id = 1 AND TRIM(name) = ''
`;

/**
 * A fork-only table for one-time migrations that do not belong to the
 * upstream schema. It is created outside drizzle so upstream migrations stay
 * untouched.
 */
export const createAppMetaTableQuery = `
CREATE TABLE IF NOT EXISTS AppMeta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT
)
`;

export const DEFAULT_PLUGIN_REPOSITORY_URL =
  'https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json';

/**
 * Seeds the official plugin repository the first time this build runs, so the
 * app has sources without asking the user to paste a URL. The AppMeta marker
 * keeps a repository the user deleted from coming back on every launch.
 */
export const seedDefaultRepositoryQuery = `
INSERT OR IGNORE INTO Repository (url)
SELECT '${escapeSqlString(DEFAULT_PLUGIN_REPOSITORY_URL)}'
WHERE NOT EXISTS (
  SELECT 1 FROM AppMeta WHERE key = 'default_repository_seeded'
)
`;

export const markDefaultRepositorySeededQuery = `
INSERT OR REPLACE INTO AppMeta (key, value)
VALUES ('default_repository_seeded', '1')
`;
