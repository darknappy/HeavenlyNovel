export type TranslationProvider = 'google' | 'libre' | 'gemini';

export interface TranslationSettings {
  autoTranslate: boolean;
  provider: TranslationProvider;
  targetLanguage: string;
  libreUrl: string;
  libreApiKey: string;
  geminiApiKey: string;
  geminiModel: string;
}

export interface TranslationTargetLanguage {
  code: string;
  label: string;
}
