import { getString } from '@i18n/translations';

import { fetchWithRetry } from '../utils';

/**
 * Google's classic `translate_a/single` endpoint takes a POST form with one
 * `q` per paragraph, so a whole chapter fits in a handful of requests instead
 * of one request per paragraph. `clients5` is kept as a fallback for the times
 * the classic endpoint changes shape or rate-limits us.
 */
const POST_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const CLIENTS5_ENDPOINT = 'https://clients5.google.com/translate_a/t';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

/** Paragraphs per request, and the character budget the endpoint tolerates. */
export const GOOGLE_BATCH_SIZE = 40;
export const GOOGLE_BATCH_CHARS = 3600;

/** Rare phrases and names repeat across chapters; remembering them ends the trip. */
const MEMORY_LIMIT = 2000;
const memory = new Map<string, string>();

/** Longest a fallback GET URL is allowed to grow before using POST singles. */
const CLIENTS5_MAX_CHARS = 1200;

/**
 * Minimum spacing between Google request starts, shared by every batch in
 * flight. Without it, parallel chunks burst into 429s and the retry/fallback
 * cascade makes a chapter take minutes; spacing starts is far cheaper.
 */
const GOOGLE_MIN_INTERVAL_MS = 600;
const GOOGLE_MAX_INTERVAL_MS = 8000;
let googleIntervalMs = GOOGLE_MIN_INTERVAL_MS;
let nextGoogleRequestAt = 0;
let googleRateLimitedUntil = 0;
let googleCooldownMs = 30_000;

const waitForGoogleSlot = async (): Promise<void> => {
  if (Date.now() < googleRateLimitedUntil) {
    const error = new Error('HTTP 429') as Error & {
      status?: number;
      cooldown?: boolean;
    };
    error.status = 429;
    error.cooldown = true;
    throw error;
  }
  const now = Date.now();
  const start = Math.max(now, nextGoogleRequestAt);
  nextGoogleRequestAt = start + googleIntervalMs;
  if (start > now) {
    await new Promise(resolve => {
      setTimeout(resolve, start - now);
    });
  }
};

const memoryKey = (text: string, targetLanguage: string) =>
  `${targetLanguage}|${text
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()}`;

export const clearGoogleTranslationMemory = () => {
  memory.clear();
};

const readMemory = (text: string, targetLanguage: string) =>
  memory.get(memoryKey(text, targetLanguage));

const writeMemory = (
  text: string,
  translated: string,
  targetLanguage: string,
) => {
  if (!translated.trim()) {
    return;
  }
  const key = memoryKey(text, targetLanguage);
  memory.delete(key);
  memory.set(key, translated);
  if (memory.size > MEMORY_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) {
      memory.delete(oldest);
    }
  }
};

/** Joins one response block (`[["Hola","Hello",…], …]`) into a single string. */
const joinSentences = (rows: unknown): string => {
  if (!Array.isArray(rows)) {
    return '';
  }
  let translated = '';
  for (const row of rows) {
    if (Array.isArray(row) && typeof row[0] === 'string') {
      translated += row[0];
    }
  }
  return translated;
};

/** The endpoint answered, but not with one translation per text. */
class GoogleBatchShapeError extends Error {}

/** Reads one translation per `q`, whichever shape the endpoint answers with. */
const parseBatch = (data: unknown, expected: number): string[] => {
  const items = Array.isArray(data) ? data : [data];

  if (items.length === expected && Array.isArray(items[0])) {
    const translations = items.map(joinSentences);
    if (translations.every(translation => translation.trim())) {
      return translations;
    }
  }

  if (expected === 1) {
    const single = joinSentences(items[0]);
    if (single.trim()) {
      return [single];
    }
  }

  throw new GoogleBatchShapeError(
    getString('translationErrors.googleUnexpected'),
  );
};

const requestPost = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  await waitForGoogleSlot();
  const form = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: targetLanguage,
    dt: 't',
  });
  texts.forEach(text => form.append('q', text));

  const response = await fetchWithRetry(POST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': USER_AGENT,
    },
    body: form.toString(),
  });

  if (!response.ok) {
    const error = new Error(
      getString('translationErrors.providerStatus', {
        provider: 'Google Translate',
        status: response.status,
      }),
    ) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  googleIntervalMs = Math.max(GOOGLE_MIN_INTERVAL_MS, googleIntervalMs * 0.98);
  googleCooldownMs = 30_000;
  googleRateLimitedUntil = 0;

  return parseBatch(await response.json(), texts.length);
};

const extractClients5Text = (item: unknown): string => {
  if (typeof item === 'string') {
    return item;
  }
  if (!item || typeof item !== 'object' || !('value' in item)) {
    return '';
  }
  const value = (item as { value?: unknown }).value;
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    const first = value[0];
    if (typeof first === 'string') {
      return first;
    }
    if (Array.isArray(first)) {
      return first
        .filter((part): part is string => typeof part === 'string')
        .join('');
    }
  }
  return '';
};

const requestClients5 = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  await waitForGoogleSlot();
  const params = new URLSearchParams({
    client: 'dict-chrome-ex',
    sl: 'auto',
    tl: targetLanguage,
  });
  texts.forEach(text => params.append('q', text));

  const response = await fetchWithRetry(
    `${CLIENTS5_ENDPOINT}?${params.toString()}`,
    { headers: { 'User-Agent': USER_AGENT } },
  );

  if (!response.ok) {
    throw new Error(
      getString('translationErrors.providerStatus', {
        provider: 'Google Translate',
        status: response.status,
      }),
    );
  }

  const data = (await response.json()) as unknown;
  const items = Array.isArray(data) ? data : [data];
  const translations = items.map(extractClients5Text);

  if (
    translations.length !== texts.length ||
    translations.some(translation => !translation.trim())
  ) {
    throw new Error(getString('translationErrors.googleUnexpected'));
  }

  return translations;
};

/** Splits texts into the largest batches the endpoint accepts. */
const buildBatches = (texts: string[]): string[][] => {
  const batches: string[][] = [];
  let current: string[] = [];
  let chars = 0;

  for (const text of texts) {
    const tooMany =
      current.length >= GOOGLE_BATCH_SIZE ||
      (current.length > 0 && chars + text.length > GOOGLE_BATCH_CHARS);
    if (tooMany) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(text);
    chars += text.length;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
};

// Do not add API-key based endpoints here: the app is public, so any bundled
// Google key would be extracted and abused. These endpoints are keyless.
const translateBatch = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  try {
    return await requestPost(texts, targetLanguage);
  } catch (postError) {
    const chars = texts.reduce((total, text) => total + text.length, 0);
    try {
      // A short batch still fits a GET, which is a different endpoint and a
      // different rate limit.
      if (chars <= CLIENTS5_MAX_CHARS) {
        return await requestClients5(texts, targetLanguage);
      }
    } catch {
      // Fall through to the per-paragraph path below.
    }
    // Rate limits fail fast and arm a cooldown: retrying into a 429 only
    // deepens it. Shape mismatches are the only failures worth splitting.
    const status = (postError as { status?: number })?.status;
    const isRateLimited =
      status === 429 ||
      (postError instanceof Error && postError.message.includes('429'));
    if (isRateLimited) {
      const wasCooldown = (postError as { cooldown?: boolean })?.cooldown;
      if (!wasCooldown) {
        googleRateLimitedUntil = Date.now() + googleCooldownMs;
        googleCooldownMs = Math.min(300_000, googleCooldownMs * 2);
        googleIntervalMs = Math.min(
          GOOGLE_MAX_INTERVAL_MS,
          Math.max(googleIntervalMs * 2, 1000),
        );
      }
      throw postError;
    }
    if (texts.length === 1) {
      throw postError instanceof Error
        ? postError
        : new Error(String(postError));
    }
    // Only a shape mismatch means "this batch did not fit": splitting is
    // the fix. HTTP/network failures (429 above all) would only multiply
    // requests and deepen the rate limit, so they fail fast instead.
    if (!(postError instanceof GoogleBatchShapeError)) {
      throw postError;
    }
    const middle = Math.floor(texts.length / 2);
    const [first, second] = await Promise.all([
      translateBatch(texts.slice(0, middle), targetLanguage),
      translateBatch(texts.slice(middle), targetLanguage),
    ]);
    return [...first, ...second];
  }
};

/**
 * Translates every text with as few requests as possible, reusing anything
 * already seen and keeping the result order aligned with the input.
 */
export const translateWithGoogleBatch = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  const translations: string[] = texts.map(() => '');
  const pending: number[] = [];

  texts.forEach((text, index) => {
    if (!text.trim()) {
      return;
    }
    const remembered = readMemory(text, targetLanguage);
    if (remembered !== undefined) {
      translations[index] = remembered;
      return;
    }
    pending.push(index);
  });

  const batches = buildBatches(pending.map(index => texts[index]));
  let cursor = 0;
  for (const batch of batches) {
    const indexes = pending.slice(cursor, cursor + batch.length);
    cursor += batch.length;

    const translated = await translateBatch(batch, targetLanguage);
    translated.forEach((value, i) => {
      const index = indexes[i];
      if (index === undefined) {
        return;
      }
      translations[index] = value;
      writeMemory(texts[index], value, targetLanguage);
    });
  }

  return translations;
};

export const translateWithGoogle = async (
  text: string,
  targetLanguage: string,
): Promise<string> => {
  const [translated] = await translateWithGoogleBatch([text], targetLanguage);
  return translated;
};
