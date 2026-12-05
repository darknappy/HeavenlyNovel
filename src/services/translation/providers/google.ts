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

  throw new Error('Google Translate devolvió una respuesta inesperada');
};

const requestPost = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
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
    throw new Error(`Google Translate respondió ${response.status}`);
  }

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
    throw new Error(`Google Translate respondió ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  const items = Array.isArray(data) ? data : [data];
  const translations = items.map(extractClients5Text);

  if (
    translations.length !== texts.length ||
    translations.some(translation => !translation.trim())
  ) {
    throw new Error('Google Translate devolvió una respuesta inesperada');
  }

  return translations;
};

const requestGoogleApi = async (
  text: string,
  targetLanguage: string,
): Promise<string> => {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: targetLanguage,
    dt: 't',
  });
  params.append('q', text);

  const response = await fetchWithRetry(POST_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': USER_AGENT,
    },
    body: params.toString(),
  });

  if (!response.ok) {
    throw new Error(`Google Translate respondió ${response.status}`);
  }

  const [translated] = parseBatch(await response.json(), 1);
  if (!translated.trim()) {
    throw new Error('Google Translate devolvió una traducción vacía');
  }
  return translated;
};

const translateWithGoogleApi = async (
  text: string,
  targetLanguage: string,
): Promise<string> => {
  try {
    return await requestGoogleApi(text, targetLanguage);
  } catch (error) {
    // Rate limits are the usual failure; one retry after a short pause is
    // enough without slowing down normal loads.
    if (error instanceof Error && error.message.includes('429')) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      return requestGoogleApi(text, targetLanguage);
    }
    throw error;
  }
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

const GOOGLE_NEW_BATCH_ENDPOINT =
  'https://translate-pa.googleapis.com/v1/translateHtml';
const GOOGLE_NEW_BATCH_API_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';

const requestNewBatch = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  const response = await fetchWithRetry(GOOGLE_NEW_BATCH_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json+protobuf',
      'X-Goog-Api-Key': GOOGLE_NEW_BATCH_API_KEY,
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify([
      [texts.map(text => text.trim()), 'auto', targetLanguage],
      'wt_lib',
    ]),
  });

  if (!response.ok) {
    throw new Error(`Google Translate (nuevo) respondió ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error(
      'Google Translate (nuevo) devolvió una respuesta inesperada',
    );
  }

  const translations = (data[0] as unknown[]).map(item =>
    typeof item === 'string' ? item : '',
  );

  if (
    translations.length !== texts.length ||
    translations.some(translation => !translation.trim())
  ) {
    throw new Error(
      'Google Translate (nuevo) devolvió una respuesta incompleta',
    );
  }

  return translations;
};

const translateBatch = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  try {
    return await requestNewBatch(texts, targetLanguage);
  } catch {
    // Fall back to the classic endpoints when the new method is unavailable.
  }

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
    if (texts.length === 1) {
      throw postError instanceof Error
        ? postError
        : new Error(String(postError));
    }
    const translations: string[] = [];
    for (const text of texts) {
      translations.push(await translateWithGoogleApi(text, targetLanguage));
    }
    return translations;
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
