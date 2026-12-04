import { fetchWithRetry } from '../utils';

interface MicrosoftTranslation {
  text?: string;
}

interface MicrosoftResponseItem {
  translations?: MicrosoftTranslation[];
}

const AUTH_ENDPOINT = 'https://edge.microsoft.com/translate/auth';
const TRANSLATE_ENDPOINT =
  'https://api-edge.cognitive.microsofttranslator.com/translate';

let cachedToken: { value: string; expiresAt: number } | null = null;

const getToken = async (): Promise<string> => {
  if (cachedToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken.value;
  }
  const response = await fetchWithRetry(AUTH_ENDPOINT, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36',
    },
  });
  if (!response.ok) {
    throw new Error(`Edge Translator auth respondió ${response.status}`);
  }
  const value = (await response.text()).trim();
  if (!value) {
    throw new Error('Edge Translator devolvió un token vacío');
  }
  // Tokens typically last ~10 minutes; refresh a bit early.
  cachedToken = { value, expiresAt: Date.now() + 8 * 60 * 1000 };
  return value;
};

const mapLanguage = (code: string): string => {
  // Microsoft uses BCP-47-ish codes; keep simple mapping for common ones.
  const normalized = code.trim().toLowerCase();
  if (normalized === 'zh') return 'zh-Hans';
  return normalized;
};

export const translateWithMicrosoft = async (
  text: string,
  targetLanguage: string,
  apiKey = '',
): Promise<string> => {
  const [translated] = await translateWithMicrosoftBatch(
    [text],
    targetLanguage,
    apiKey,
  );
  return translated;
};

export const translateWithMicrosoftBatch = async (
  texts: string[],
  targetLanguage: string,
  apiKey = '',
): Promise<string[]> => {
  const results: string[] = texts.map(() => '');

  // Official Microsoft Translator with a key.
  if (apiKey.trim()) {
    const endpoint = `https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=${encodeURIComponent(
      mapLanguage(targetLanguage),
    )}`;
    const response = await fetchWithRetry(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Ocp-Apim-Subscription-Key': apiKey.trim(),
      },
      body: JSON.stringify(texts.map(t => ({ Text: t }))),
    });
    if (!response.ok) {
      throw new Error(`Microsoft Translator respondió ${response.status}`);
    }
    const data = (await response.json()) as MicrosoftResponseItem[];
    data.forEach((item, index) => {
      results[index] = item.translations?.[0]?.text ?? texts[index];
    });
    return results;
  }

  // Keyless Edge endpoint.
  const token = await getToken();
  const params = new URLSearchParams({
    'api-version': '3.0',
    to: mapLanguage(targetLanguage),
  });
  const response = await fetchWithRetry(
    `${TRANSLATE_ENDPOINT}?${params.toString()}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(texts.map(t => ({ Text: t }))),
    },
  );
  if (!response.ok) {
    throw new Error(`Edge Translator respondió ${response.status}`);
  }
  const data = (await response.json()) as MicrosoftResponseItem[];
  data.forEach((item, index) => {
    results[index] = item.translations?.[0]?.text ?? texts[index];
  });
  return results;
};
