import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

/**
 * Position bookmarks with a note, stored per novel in MMKV. Unlike the
 * per-chapter bookmark flag, these remember the exact reading position
 * (chapter + percent) so the reader can jump back to it later.
 */

export interface PositionBookmark {
  id: string;
  novelId: number;
  chapterId: number;
  chapterName?: string;
  /** 0..100 within the chapter. */
  percent: number;
  note: string;
  createdAt: number;
}

const BOOKMARKS_KEY = 'READING_BOOKMARKS_V1';

type BookmarksByNovel = Record<string, PositionBookmark[]>;

const readAll = (): BookmarksByNovel => {
  try {
    return getMMKVObject<BookmarksByNovel>(BOOKMARKS_KEY) ?? {};
  } catch {
    return {};
  }
};

const writeAll = (bookmarks: BookmarksByNovel): void => {
  setMMKVObject(BOOKMARKS_KEY, bookmarks);
};

export const getPositionBookmarks = (novelId: number): PositionBookmark[] => {
  const entries = readAll()[String(novelId)] ?? [];
  return [...entries].sort((a, b) => b.createdAt - a.createdAt);
};

export const addPositionBookmark = (bookmark: {
  novelId: number;
  chapterId: number;
  chapterName?: string;
  percent: number;
  note: string;
}): PositionBookmark => {
  const entry: PositionBookmark = {
    ...bookmark,
    percent: Math.min(100, Math.max(0, bookmark.percent)),
    note: bookmark.note.trim(),
    id: `${Date.now()}-${Math.floor(Math.random() * 1e9).toString(36)}`,
    createdAt: Date.now(),
  };
  const all = readAll();
  const key = String(bookmark.novelId);
  all[key] = [entry, ...(all[key] ?? [])];
  writeAll(all);
  return entry;
};

export const deletePositionBookmark = (
  novelId: number,
  bookmarkId: string,
): void => {
  const all = readAll();
  const key = String(novelId);
  if (!all[key]) {
    return;
  }
  all[key] = all[key].filter(entry => entry.id !== bookmarkId);
  if (!all[key].length) {
    delete all[key];
  }
  writeAll(all);
};

/** Removes every bookmark of a novel (used by the full library purge). */
export const removeNovelPositionBookmarks = (novelId: number): void => {
  const all = readAll();
  const key = String(novelId);
  if (!(key in all)) {
    return;
  }
  delete all[key];
  writeAll(all);
};
