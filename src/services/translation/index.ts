import { MMKVStorage } from '@utils/mmkv/mmkv';

import { getTranslationCacheKey } from './cache';
import { translateHtml } from './html';
import type { TranslationSettings } from './types';

export { clearTranslationCache, getTranslationCacheSize } from './cache';
export {
  DEFAULT_TRANSLATION_SETTINGS,
  PROVIDER_LABELS,
  TARGET_LANGUAGES,
  TRANSLATION_SETTINGS_KEY,
} from './constants';
export type {
  TranslationProvider,
  TranslationSettings,
  TranslationTargetLanguage,
} from './types';

export const translateChapterHtml = async (
  chapterId: number,
  html: string,
  settings: TranslationSettings,
): Promise<string> => {
  const cacheKey = getTranslationCacheKey(chapterId, html, settings);
  const cached = MMKVStorage.getString(cacheKey);
  if (cached) {
    return cached;
  }

  const translated = await translateHtml(html, settings);
  MMKVStorage.set(cacheKey, translated);
  return translated;
};
