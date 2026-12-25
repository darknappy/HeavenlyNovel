/**
 * Detects likely duplicate novels in the library: the same work followed
 * from two different sources. Matching is by normalized title plus author
 * (last word), so small punctuation/article differences still group.
 */

export interface DuplicateNovelCandidate {
  id: number;
  name: string;
  author?: string | null;
  pluginId: string;
  totalChapters?: number | null;
  chaptersUnread?: number | null;
}

export interface DuplicateGroup {
  key: string;
  novels: DuplicateNovelCandidate[];
}

const ARTICLES = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'the',
  'a',
  'an',
]);

const normalizeText = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

const normalizeTitle = (value: string): string => {
  const tokens = normalizeText(value).split(' ').filter(Boolean);
  while (tokens.length > 1 && ARTICLES.has(tokens[0])) {
    tokens.shift();
  }
  return tokens.join(' ');
};

const normalizeAuthorKey = (author?: string | null): string => {
  if (!author?.trim()) {
    return '';
  }
  const firstAuthor = author.split(/[,;|]|\s+&\s+|\s+y\s+|\s+and\s+/i)[0];
  const tokens = normalizeText(firstAuthor).split(' ').filter(Boolean);
  return tokens[tokens.length - 1] ?? '';
};

export const findDuplicateGroups = (
  novels: readonly DuplicateNovelCandidate[],
): DuplicateGroup[] => {
  const groups = new Map<string, DuplicateNovelCandidate[]>();
  for (const novel of novels) {
    const title = normalizeTitle(novel.name);
    if (!title) {
      continue;
    }
    const key = `${title}|${normalizeAuthorKey(novel.author)}`;
    const group = groups.get(key) ?? [];
    group.push(novel);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => ({ key, novels: group }))
    .sort((a, b) => a.novels[0].name.localeCompare(b.novels[0].name));
};

/** The copy to keep when merging: most read, then most chapters, then newest. */
export const pickDuplicateKeeper = (
  group: DuplicateGroup,
): DuplicateNovelCandidate => {
  const readCount = (novel: DuplicateNovelCandidate) =>
    Math.max(0, (novel.totalChapters ?? 0) - (novel.chaptersUnread ?? 0));
  return [...group.novels].sort(
    (a, b) =>
      readCount(b) - readCount(a) ||
      (b.totalChapters ?? 0) - (a.totalChapters ?? 0) ||
      b.id - a.id,
  )[0];
};
