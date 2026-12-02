import { fetchWithTimeout } from '../utils';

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
    throw new Error('Falta la URL de LibreTranslate');
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/translate`;
  const response = await fetchWithTimeout(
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
    throw new Error(`LibreTranslate respondió ${response.status}`);
  }

  const data = (await response.json()) as LibreResponse;
  const translated = data.translatedText ?? data.translation;
  if (!translated?.trim()) {
    throw new Error(
      data.error || 'LibreTranslate devolvió una traducción vacía',
    );
  }

  return translated;
};
