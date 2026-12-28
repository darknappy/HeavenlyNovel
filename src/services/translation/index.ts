import { MMKVStorage } from '@utils/mmkv/mmkv';

import {
  clearChapterTranslationCache,
  getTranslationCacheKey,
  hashString,
} from './cache';
import { translateHtml } from './html';
import { clearGoogleTranslationMemory } from './providers/google';
import type { TranslationSettings } from './types';
import {
  deleteNovelTranslations,
  getChapterTranslation,
  saveChapterTranslation,
} from '@database/queries/ChapterTranslationQueries';
import { getChapter } from '@database/queries/ChapterQueries';
import { getGlossary } from '@database/queries/GlossaryQueries';
import { recordDataUsage, estimateTextBytes } from '@services/dataUsage';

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

const inFlightTranslations = new Map<string, Promise<string>>();

const translationFlightKey = (
  chapterId: number,
  html: string,
  settings: TranslationSettings,
): string =>
  [
    chapterId,
    settings.provider,
    settings.targetLanguage,
    settings.provider === 'libre' ? settings.libreUrl : '',
    settings.provider === 'gemini' ? settings.geminiModel : '',
    hashString(html),
  ].join('|');

/**
 * Concurrent requests for the same chapter (reader preload plus a
 * background translation task, say) share one provider call instead of
 * each missing the cache and hitting the provider twice.
 */
export const translateChapterHtml = async (
  chapterId: number,
  html: string,
  settings: TranslationSettings,
): Promise<string> => {
  const key = translationFlightKey(chapterId, html, settings);
  const existing = inFlightTranslations.get(key);
  if (existing) {
    return existing;
  }
  const promise = translateChapterHtmlUncached(chapterId, html, settings);
  inFlightTranslations.set(key, promise);
  try {
    return await promise;
  } finally {
    if (inFlightTranslations.get(key) === promise) {
      inFlightTranslations.delete(key);
    }
  }
};

const translateChapterHtmlUncached = async (
  chapterId: number,
  html: string,
  settings: TranslationSettings,
): Promise<string> => {
  // Inject the novel's glossary into the translation settings when available.
  const enrichedSettings = { ...settings };
  try {
    const chapter = await getChapter(chapterId);
    if (chapter?.novelId) {
      const entries = await getGlossary(chapter.novelId);
      enrichedSettings.glossary = entries.map(entry => ({
        source: entry.source,
        target: entry.target,
      }));
    }
  } catch {
    // Glossary is optional; never block translation.
  }

  // Prefer a previously stored (offline) translation.
  const stored = await getChapterTranslation(
    chapterId,
    enrichedSettings.targetLanguage,
    enrichedSettings.provider,
  );
  if (stored?.content) {
    return stored.content;
  }

  const cacheKey = getTranslationCacheKey(chapterId, html, enrichedSettings);
  const cached = MMKVStorage.getString(cacheKey);
  if (cached) {
    // Promote the in-memory cache to durable storage.
    await saveChapterTranslation({
      chapterId,
      targetLanguage: enrichedSettings.targetLanguage,
      provider: enrichedSettings.provider,
      content: cached,
    });
    return cached;
  }

  recordDataUsage('translations', estimateTextBytes(html));
  const translated = await translateHtml(html, enrichedSettings);
  MMKVStorage.set(cacheKey, translated);
  await saveChapterTranslation({
    chapterId,
    targetLanguage: enrichedSettings.targetLanguage,
    provider: enrichedSettings.provider,
    content: translated,
  });
  return translated;
};

export const getStoredTranslation = async (
  chapterId: number,
  settings: TranslationSettings,
): Promise<string | null> => {
  const stored = await getChapterTranslation(
    chapterId,
    settings.targetLanguage,
    settings.provider,
  );
  return stored?.content ?? null;
};

/**
 * Throws away everything that could return an old translation for a novel:
 * the durable rows, the MMKV entries of its chapters and the provider memory.
 * The next `translateNovel` run then translates from the current glossary.
 */
export const invalidateNovelTranslations = async (
  novelId: number,
  chapterIds: Iterable<number>,
  settings: TranslationSettings,
): Promise<void> => {
  await deleteNovelTranslations(
    novelId,
    settings.targetLanguage,
    settings.provider,
  );
  clearChapterTranslationCache(chapterIds);
  clearGoogleTranslationMemory();
};

export type BulkTranslateProgress = (done: number, total: number) => void;

export const bulkTranslateChapters = async (
  chapters: { chapterId: number; html: string }[],
  settings: TranslationSettings,
  onProgress?: BulkTranslateProgress,
): Promise<void> => {
  let done = 0;
  for (const chapter of chapters) {
    try {
      await translateChapterHtml(chapter.chapterId, chapter.html, settings);
    } catch {
      // Keep going so one failure does not abort the whole novel.
    }
    done += 1;
    onProgress?.(done, chapters.length);
  }
};
