import { getString } from '@i18n/translations';
import { MMKVStorage } from '@utils/mmkv/mmkv';

import { fetchWithRetry } from '../utils';

interface GeminiResponse {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  error?: { message?: string };
}

const buildPrompt = (
  texts: string[],
  targetLanguage: string,
  glossary?: { source: string; target: string }[],
) => {
  const glossaryBlock = glossary?.length
    ? `\nGlossary (keep these translations exactly):\n${glossary
        .map(entry => `- ${entry.source} => ${entry.target}`)
        .join('\n')}\n`
    : '';
  return `You are a professional literary translator.
${glossaryBlock}
Translate every string in the JSON array below into the language with ISO code "${targetLanguage}".
Rules:
- Preserve the original meaning, tone, names, and formatting.
- Keep line breaks inside each string.
- Do not merge, split, reorder, or omit strings.
- Return ONLY a valid JSON array of translated strings, with the same length and order as the input.
- Do not add explanations, markdown fences, or extra keys.

Input:
${JSON.stringify(texts)}`;
};

export interface GeminiRateLimits {
  requestsPerMinute?: number;
  dailyRequestLimit?: number;
}

let nextGeminiRequestAt = 0;

/**
 * Free API tiers cap requests per minute/day (Gemini: 15/min, 500/day).
 * Spacing request starts and refusing once the daily budget is spent keeps
 * translations flowing instead of burning retries against a 429 wall.
 */
const waitForGeminiSlot = async (limits?: GeminiRateLimits): Promise<void> => {
  const dailyLimit = limits?.dailyRequestLimit ?? 0;
  if (dailyLimit > 0) {
    const key = `GEMINI_API_USAGE_${new Date().toISOString().slice(0, 10)}`;
    const used = Number(MMKVStorage.getString(key) ?? 0);
    if (used >= dailyLimit) {
      throw new Error(getString('translationErrors.dailyLimitReached'));
    }
    MMKVStorage.set(key, String(used + 1));
  }
  const perMinute = limits?.requestsPerMinute ?? 0;
  if (perMinute > 0) {
    const now = Date.now();
    const start = Math.max(now, nextGeminiRequestAt);
    nextGeminiRequestAt = start + Math.ceil(60_000 / perMinute);
    if (start > now) {
      await new Promise(resolve => {
        setTimeout(resolve, start - now);
      });
    }
  }
};

export const translateWithGemini = async (
  texts: string[],
  targetLanguage: string,
  apiKey: string,
  model: string,
  glossary?: { source: string; target: string }[],
  limits?: GeminiRateLimits,
): Promise<string[]> => {
  if (!apiKey.trim()) {
    throw new Error(getString('translationErrors.missingGeminiKey'));
  }

  const modelId = model.trim() || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelId,
  )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  await waitForGeminiSlot(limits);

  const response = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: buildPrompt(texts, targetLanguage, glossary) }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 8192,
        },
      }),
    },
    90000,
  );

  const data = (await response.json()) as GeminiResponse;
  if (!response.ok) {
    throw new Error(
      data.error?.message ||
        getString('translationErrors.providerStatus', {
          provider: 'Gemini',
          status: response.status,
        }),
    );
  }

  const raw =
    data.candidates?.[0]?.content?.parts
      ?.map(part => part.text ?? '')
      .join('') ?? '';
  const cleaned = raw
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error(getString('translationErrors.geminiNotJson'));
  }

  if (
    !Array.isArray(parsed) ||
    parsed.length !== texts.length ||
    !parsed.every(item => typeof item === 'string')
  ) {
    throw new Error(getString('translationErrors.geminiInvalidList'));
  }

  return parsed as string[];
};
