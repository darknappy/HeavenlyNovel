import { fetchWithTimeout } from '../utils';

/**
 * Two unofficial Google endpoints. The `clients5` one accepts several `q`
 * parameters and answers with one translation per parameter, so a chapter can
 * be translated in a handful of requests. `translate.googleapis.com` is the
 * classic fallback when the first endpoint changes shape or goes away.
 */
const CLIENTS5_ENDPOINT = 'https://clients5.google.com/translate_a/t';
const GOOGLE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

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

  const response = await fetchWithTimeout(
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
    q: text,
  });

  const response = await fetchWithTimeout(
    `${GOOGLE_ENDPOINT}?${params.toString()}`,
    { headers: { 'User-Agent': USER_AGENT } },
  );

  if (!response.ok) {
    throw new Error(`Google Translate respondió ${response.status}`);
  }

  const data = (await response.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Google Translate devolvió una respuesta inesperada');
  }

  const translated = (data[0] as unknown[])
    .map(segment =>
      Array.isArray(segment) && typeof segment[0] === 'string'
        ? segment[0]
        : '',
    )
    .join('');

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
    // Rate limits are the usual failure on the classic endpoint; one retry
    // after a short pause is enough without slowing down normal loads.
    if (error instanceof Error && error.message.includes('429')) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      return requestGoogleApi(text, targetLanguage);
    }
    throw error;
  }
};

export const translateWithGoogleBatch = async (
  texts: string[],
  targetLanguage: string,
): Promise<string[]> => {
  try {
    return await requestClients5(texts, targetLanguage);
  } catch (batchError) {
    try {
      const translations: string[] = [];
      for (const text of texts) {
        translations.push(await translateWithGoogleApi(text, targetLanguage));
      }
      return translations;
    } catch {
      throw batchError instanceof Error
        ? batchError
        : new Error(String(batchError));
    }
  }
};

export const translateWithGoogle = async (
  text: string,
  targetLanguage: string,
): Promise<string> => {
  const [translated] = await translateWithGoogleBatch([text], targetLanguage);
  return translated;
};
