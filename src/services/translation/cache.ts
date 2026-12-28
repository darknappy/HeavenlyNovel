import { MMKVStorage } from '@utils/mmkv/mmkv';

import {
  TRANSLATION_CACHE_PREFIX,
  TRANSLATION_SETTINGS_KEY,
} from './constants';
import type { TranslationSettings } from './types';

export const hashString = (value: string): string => {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 33) ^ value.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
};

const getProviderSignature = (settings: TranslationSettings) =>
  [
    settings.provider,
    settings.targetLanguage,
    settings.provider === 'libre' ? settings.libreUrl : '',
    settings.provider === 'gemini' ? settings.geminiModel : '',
  ].join('|');

export const getTranslationCacheKey = (
  chapterId: number,
  html: string,
  settings: TranslationSettings,
): string =>
  `${TRANSLATION_CACHE_PREFIX}${chapterId}_${hashString(
    `${getProviderSignature(settings)}|${html}`,
  )}`;

export const readTranslationSettings = (): TranslationSettings => {
  try {
    const stored = MMKVStorage.getString(TRANSLATION_SETTINGS_KEY);
    return stored ? JSON.parse(stored) : ({} as TranslationSettings);
  } catch {
    return {} as TranslationSettings;
  }
};

export const clearTranslationCache = () => {
  const keys = MMKVStorage.getAllKeys();
  let removed = 0;
  for (const key of keys) {
    if (key.startsWith(TRANSLATION_CACHE_PREFIX)) {
      MMKVStorage.remove(key);
      removed++;
    }
  }
  return removed;
};

export const getTranslationCacheSize = () => {
  return MMKVStorage.getAllKeys().filter(key =>
    key.startsWith(TRANSLATION_CACHE_PREFIX),
  ).length;
};

/** Removes the MMKV entries of the given chapters, whatever their settings. */
export const clearChapterTranslationCache = (
  chapterIds: Iterable<number>,
): number => {
  const ids = new Set(chapterIds);
  if (ids.size === 0) {
    return 0;
  }
  let removed = 0;
  for (const key of MMKVStorage.getAllKeys()) {
    if (!key.startsWith(TRANSLATION_CACHE_PREFIX)) {
      continue;
    }
    const separator = key.indexOf('_', TRANSLATION_CACHE_PREFIX.length);
    if (separator < 0) {
      continue;
    }
    if (
      ids.has(Number(key.slice(TRANSLATION_CACHE_PREFIX.length, separator)))
    ) {
      MMKVStorage.remove(key);
      removed++;
    }
  }
  return removed;
};
