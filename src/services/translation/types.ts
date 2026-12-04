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
  glossary?: { source: string; target: string }[];
}

export interface TranslationTargetLanguage {
  code: string;
  label: string;
}
