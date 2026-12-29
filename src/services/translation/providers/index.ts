import type { TranslationSettings } from '../types';
import { decodeHtmlEntities, splitIntoChunks } from '../utils';
import { translateWithGemini } from './gemini';
import { translateWithGoogle, translateWithGoogleBatch } from './google';
import { translateWithLibre } from './libre';
import {
  translateWithMicrosoft,
  translateWithMicrosoftBatch,
} from './microsoft';

const SENTINEL = '\n\n<<<LNREADER_TRANSLATION_SEPARATOR>>>\n\n';
const SENTINEL_PATTERN = /\s*<<<LNREADER_TRANSLATION_SEPARATOR>>>\s*/g;

const CHUNK_SIZES: Record<TranslationSettings['provider'], number> = {
  google: 3600,
  libre: 4000,
  gemini: 12000,
  microsoft: 8000,
};

/**
 * Requests kept in flight at once. A chapter is a few chunks, and translating
 * them one after another is what made it feel slow; more than this starts
 * tripping the providers' rate limits, which is slower than waiting.
 */
const CONCURRENCY: Record<TranslationSettings['provider'], number> = {
  google: 3,
  libre: 2,
  gemini: 2,
  microsoft: 3,
};

const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  operation: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const worker = async () => {
    for (;;) {
      const index = nextIndex++;
      if (index >= items.length) {
        return;
      }
      results[index] = await operation(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
};

const splitLongText = (text: string, maxChars: number): string[] => {
  if (text.length <= maxChars) {
    return [text];
  }

  const paragraphs = text.split(/\n{2,}/);
  const parts: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim()) {
      parts.push(current);
    }
    current = '';
  };

  for (const paragraph of paragraphs) {
    if (paragraph.length > maxChars) {
      pushCurrent();
      const sentences = paragraph.match(/[^.!?…]+[.!?…]*(?:\s+|$)/g) ?? [
        paragraph,
      ];
      let sentenceGroup = '';
      for (const sentence of sentences) {
        if (sentenceGroup.length + sentence.length + 1 > maxChars) {
          if (sentenceGroup) {
            parts.push(sentenceGroup);
          }
          sentenceGroup = sentence;
        } else {
          sentenceGroup = sentenceGroup
            ? `${sentenceGroup} ${sentence}`
            : sentence;
        }
      }
      if (sentenceGroup) {
        parts.push(sentenceGroup);
      }
      continue;
    }

    if (current.length + paragraph.length + 2 > maxChars) {
      pushCurrent();
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  pushCurrent();

  return parts.length > 0 ? parts : [text];
};

const translateOne = async (
  text: string,
  settings: TranslationSettings,
): Promise<string> => {
  switch (settings.provider) {
    case 'libre':
      return translateWithLibre(
        text,
        settings.targetLanguage,
        settings.libreUrl,
        settings.libreApiKey,
      );
    case 'gemini': {
      const [translated] = await translateWithGemini(
        [text],
        settings.targetLanguage,
        settings.geminiApiKey,
        settings.geminiModel,
        settings.glossary,
        {
          requestsPerMinute: settings.requestsPerMinute,
          dailyRequestLimit: settings.dailyRequestLimit,
        },
      );
      return translated;
    }
    case 'microsoft':
      return translateWithMicrosoft(
        text,
        settings.targetLanguage,
        settings.microsoftApiKey,
      );
    default:
      return translateWithGoogle(text, settings.targetLanguage);
  }
};

const translateTextIndividually = async (
  texts: string[],
  settings: TranslationSettings,
): Promise<string[]> => {
  const results: string[] = [];
  for (const text of texts) {
    results.push(await translateOne(text, settings));
  }
  return results;
};

const translateBatch = async (
  texts: string[],
  settings: TranslationSettings,
): Promise<string[]> => {
  if (texts.length === 1) {
    return [await translateOne(texts[0], settings)];
  }

  if (settings.provider === 'gemini') {
    return translateWithGemini(
      texts,
      settings.targetLanguage,
      settings.geminiApiKey,
      settings.geminiModel,
      settings.glossary,
      {
        requestsPerMinute: settings.requestsPerMinute,
        dailyRequestLimit: settings.dailyRequestLimit,
      },
    );
  }

  if (settings.provider === 'google') {
    return translateWithGoogleBatch(texts, settings.targetLanguage);
  }

  if (settings.provider === 'microsoft') {
    return translateWithMicrosoftBatch(
      texts,
      settings.targetLanguage,
      settings.microsoftApiKey,
    );
  }

  const joined = texts.join(SENTINEL);
  const translated = await translateWithLibre(
    joined,
    settings.targetLanguage,
    settings.libreUrl,
    settings.libreApiKey,
  );

  const parts = translated.split(SENTINEL_PATTERN).map(part => part.trim());

  if (parts.length !== texts.length) {
    // Translators sometimes normalise the separator away. Falling back to
    // one request per paragraph is slower but keeps the chapter aligned.
    return translateTextIndividually(texts, settings);
  }

  return parts;
};

export const translateTexts = async (
  texts: string[],
  settings: TranslationSettings,
): Promise<string[]> => {
  const expanded: { index: number; key: string; part: string }[] = [];
  texts.forEach((text, index) => {
    const parts = splitLongText(text, CHUNK_SIZES[settings.provider]);
    parts.forEach((part, partIndex) => {
      expanded.push({ index, key: `${index}:${partIndex}`, part });
    });
  });

  const chunks = splitIntoChunks(
    expanded,
    CHUNK_SIZES[settings.provider],
    item => item.part.length,
  );

  // Microsoft accepts a list per request, but only within item limits as
  // well as character limits; cap both so short paragraphs cannot overflow.
  const cappedChunks =
    settings.provider === 'microsoft'
      ? chunks.flatMap(chunk => {
          const capped: (typeof chunk)[] = [];
          for (let start = 0; start < chunk.length; start += 50) {
            capped.push(chunk.slice(start, start + 50));
          }
          return capped;
        })
      : chunks;

  const translatedParts = new Map<string, string>();
  const chunkTranslations = await mapWithConcurrency(
    cappedChunks,
    CONCURRENCY[settings.provider],
    async chunk => {
      const chunkTexts = chunk.map(item => item.part);
      try {
        return await translateBatch(chunkTexts, settings);
      } catch (error) {
        // Relay: a blocked provider should not lose the chunk when another
        // keyless provider (Edge/Microsoft) can still take it.
        if (settings.provider === 'microsoft') {
          throw error;
        }
        return translateBatch(chunkTexts, {
          ...settings,
          provider: 'microsoft' as const,
        });
      }
    },
  );
  cappedChunks.forEach((chunk, chunkIndex) => {
    const translations = chunkTranslations[chunkIndex] ?? [];
    chunk.forEach((item, i) => {
      translatedParts.set(item.key, translations[i] ?? '');
    });
  });

  return texts.map((_, index) =>
    decodeHtmlEntities(
      expanded
        .filter(item => item.index === index)
        .map(item => translatedParts.get(item.key) ?? '')
        .join('\n\n'),
    ),
  );
};
