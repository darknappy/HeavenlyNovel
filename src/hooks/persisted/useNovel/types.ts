import { ChapterFilterKey, ChapterOrderKey } from '@database/constants';

export const NOVEL_PAGE_INDEX_PREFIX = 'NOVEL_PAGE_INDEX_PREFIX';
export const NOVEL_SETTINGS_PREFIX = 'NOVEL_SETTINGS';
export const LAST_READ_PREFIX = 'LAST_READ_PREFIX';

export const defaultNovelSettings: NovelSettingsWithoutSort = {
  showChapterTitles: true,
  filter: [],
  excludedScanlators: [],
};

export const defaultPageIndex = 0;

export const CHAPTER_BATCH_SIZE = 1000;

export interface NovelSettingsWithoutSort {
  filter: ChapterFilterKey[];
  showChapterTitles: boolean;
  sort?: ChapterOrderKey;
  excludedScanlators?: string[];
  /** Per-novel reader font override; falls back to the global font. */
  readerFontFamily?: string;
  /** Per-novel TTS rate override; falls back to the global rate. */
  ttsRate?: number;
  /** Per-novel TTS pitch override; falls back to the global pitch. */
  ttsPitch?: number;
}
export interface NovelSettings extends NovelSettingsWithoutSort {
  sort: ChapterOrderKey;
}

export interface BatchInfo {
  batch: number;
  total: number;
  totalChapters?: number;
}
