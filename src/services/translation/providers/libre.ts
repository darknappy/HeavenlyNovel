import { getString } from '@i18n/translations';

import { fetchWithRetry } from '../utils';

interface LibreResponse {
  translatedText?: string;
  translation?: string;
  error?: string;
}

export const translateWithLibre = async (
  text: string,
  targetLanguage: string,
  baseUrl: string,
  apiKey: string,
): Promise<string> => {
  if (!baseUrl.trim()) {
    throw new Error(getString('translationErrors.missingLibreUrl'));
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/translate`;
  const response = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: text,
        source: 'auto',
        target: targetLanguage,
        format: 'text',
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      }),
    },
    45000,
  );

  if (!response.ok) {
    throw new Error(
      getString('translationErrors.providerStatus', {
        provider: 'LibreTranslate',
        status: response.status,
      }),
    );
  }

  const data = (await response.json()) as LibreResponse;
  const translated = data.translatedText ?? data.translation;
  if (!translated?.trim()) {
    throw new Error(
      data.error ||
        getString('translationErrors.emptyTranslation', {
          provider: 'LibreTranslate',
        }),
    );
  }

  return translated;
};
