import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

/** Private per-novel reading journal notes, stored locally in MMKV. */

const JOURNAL_KEY = 'NOVEL_JOURNAL_V1';
type JournalMap = Record<string, string>;

const readAll = (): JournalMap => {
  try {
    return getMMKVObject<JournalMap>(JOURNAL_KEY) ?? {};
  } catch {
    return {};
  }
};

export const getNovelJournal = (novelId: number): string =>
  readAll()[String(novelId)] ?? '';

export const setNovelJournal = (novelId: number, text: string): void => {
  const all = readAll();
  const trimmed = text.trim();
  if (trimmed) {
    all[String(novelId)] = trimmed;
  } else {
    delete all[String(novelId)];
  }
  setMMKVObject(JOURNAL_KEY, all);
};

export const removeNovelJournal = (novelId: number): void => {
  const all = readAll();
  const key = String(novelId);
  if (!(key in all)) {
    return;
  }
  delete all[key];
  setMMKVObject(JOURNAL_KEY, all);
};
