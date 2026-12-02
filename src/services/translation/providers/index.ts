import type { TranslationSettings } from '../types';
import { splitIntoChunks } from '../utils';
import { translateWithGemini } from './gemini';
import { translateWithGoogle, translateWithGoogleBatch } from './google';
import { translateWithLibre } from './libre';

const SENTINEL = '\n\n<<<LNREADER_TRANSLATION_SEPARATOR>>>\n\n';
const SENTINEL_PATTERN = /\s*<<<LNREADER_TRANSLATION_SEPARATOR>>>\s*/g;

const CHUNK_SIZES: Record<TranslationSettings['provider'], number> = {
  google: 1200,
  libre: 4000,
  gemini: 12000,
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
      );
      return translated;
    }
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
    );
  }

  if (settings.provider === 'google') {
    return translateWithGoogleBatch(texts, settings.targetLanguage);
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

  const translatedParts = new Map<string, string>();
  for (const chunk of chunks) {
    const chunkTranslations = await translateBatch(
      chunk.map(item => item.part),
      settings,
    );
    chunk.forEach((item, i) => {
      translatedParts.set(item.key, chunkTranslations[i] ?? '');
    });
  }

  return texts.map((_, index) =>
    expanded
      .filter(item => item.index === index)
      .map(item => translatedParts.get(item.key) ?? '')
      .join('\n\n'),
  );
};
