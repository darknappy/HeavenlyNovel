import { getString } from '@i18n/translations';

import { fetchWithRetry } from '../utils';

const MICROSOFT_ENDPOINT = 'https://edge.microsoft.com/translate/translatetext';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const mapLanguage = (code: string): string => {
  const normalized = code.trim().toLowerCase();
  if (normalized === 'zh') return 'zh-Hans';
  return normalized;
};

interface MicrosoftTranslation {
  text?: string;
}

interface MicrosoftResponseItem {
  translations?: MicrosoftTranslation[];
  detectedLanguage?: { language?: string };
}

export const translateWithMicrosoft = async (
  text: string,
  targetLanguage: string,
  _apiKey = '',
): Promise<string> => {
  const [translated] = await translateWithMicrosoftBatch(
    [text],
    targetLanguage,
    _apiKey,
  );
  return translated;
};

export const translateWithMicrosoftBatch = async (
  texts: string[],
  targetLanguage: string,
  _apiKey = '',
): Promise<string[]> => {
  const results: string[] = texts.map(() => '');

  const params = new URLSearchParams({
    'isEnterpriseClient': 'false',
    'to': mapLanguage(targetLanguage),
  });

  const response = await fetchWithRetry(
    `${MICROSOFT_ENDPOINT}?${params.toString()}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify(texts),
    },
  );

  if (!response.ok) {
    throw new Error(
      getString('translationErrors.providerStatus', {
        provider: 'Edge Translator',
        status: response.status,
      }),
    );
  }

  const data = (await response.json()) as MicrosoftResponseItem[];
  data.forEach((item, index) => {
    results[index] = item.translations?.[0]?.text ?? texts[index];
  });

  if (results.some((value, index) => !value.trim() && texts[index].trim())) {
    throw new Error(
      getString('translationErrors.emptyTranslation', {
        provider: 'Edge Translator',
      }),
    );
  }

  return results;
};
