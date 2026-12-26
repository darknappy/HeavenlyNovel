import type { NovelItem } from '@plugins/types';

/**
 * Appends a page without repeating novels already in the list. Some sources
 * repeat entries across pages (or the challenge fallback resolves to page 1);
 * LegendList renders duplicate keys as missing cells with blank gaps.
 */
export const mergeSourceNovels = (
  current: NovelItem[],
  incoming: NovelItem[],
): NovelItem[] => {
  const seen = new Set(
    current.map(novel => novel.path).filter(path => Boolean(path)),
  );
  const merged = [...current];

  for (const novel of incoming) {
    const path = novel.path;
    if (path) {
      if (seen.has(path)) {
        continue;
      }
      seen.add(path);
    }
    merged.push(novel);
  }

  return merged;
};
