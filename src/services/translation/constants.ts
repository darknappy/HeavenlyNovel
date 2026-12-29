import type { TranslationSettings, TranslationTargetLanguage } from './types';

export const TRANSLATION_SETTINGS_KEY = 'TRANSLATION_SETTINGS';
export const TRANSLATION_CACHE_PREFIX = 'TRANSLATION_CACHE_';

export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  autoTranslate: false,
  provider: 'google',
  targetLanguage: 'es',
  libreUrl: 'https://libretranslate.com',
  libreApiKey: '',
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  microsoftApiKey: '',
  requestsPerMinute: 0,
  dailyRequestLimit: 0,
};

export const TARGET_LANGUAGES: TranslationTargetLanguage[] = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'zh', label: '中文' },
  { code: 'ru', label: 'Русский' },
  { code: 'ar', label: 'العربية' },
];

export const PROVIDER_LABELS: Record<TranslationSettings['provider'], string> =
  {
    google: 'Google Translate',
    libre: 'LibreTranslate',
    gemini: 'Google Gemini',
    microsoft: 'Microsoft / Edge',
  };
