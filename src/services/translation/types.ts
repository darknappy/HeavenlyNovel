export type TranslationProvider = 'google' | 'libre' | 'gemini' | 'microsoft';

export interface TranslationSettings {
  autoTranslate: boolean;
  provider: TranslationProvider;
  targetLanguage: string;
  libreUrl: string;
  libreApiKey: string;
  geminiApiKey: string;
  geminiModel: string;
  microsoftApiKey: string;
  /** Max API requests per minute (0 = no limit). */
  requestsPerMinute?: number;
  /** Max API requests per local day (0 = no limit). */
  dailyRequestLimit?: number;
  glossary?: { source: string; target: string }[];
}

export interface TranslationTargetLanguage {
  code: string;
  label: string;
}
