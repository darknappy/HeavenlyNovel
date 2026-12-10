// references:
// https://en.wikipedia.org/wiki/IETF_language_tag
// https://en.wikipedia.org/wiki/List_of_language_names

import { getString } from '@i18n/translations';

export const languagesMapping: Record<string, string> = {
  'id': 'Bahasa Indonesia',
  'en': 'English',
  'es': 'Español',
  'fr': 'Français',
  'pl': 'Polski',
  'pt': 'Português',
  'vi': 'Tiếng Việt',
  'tr': 'Türkçe',
  'ru': 'Русский',
  'uk': 'Українська',
  'ab': '‎العربية',
  'th': 'ไทย',
  'zh': '中文, 汉语, 漢語',
  'ja': '日本語',
  'ko': '조선말, 한국어',
  'multi': 'Multi',
};

export const languages = Object.values(languagesMapping);

export const getLocaleLanguageName = (lang: string): string => {
  if (lang !== 'Multi') return lang;
  return getString('browseSettingsScreen.multi');
};

const languageTags: Record<string, string> = {
  'english': 'en',
  'español': 'es',
  'français': 'fr',
  'polski': 'pl',
  'português': 'pt',
  'bahasa indonesia': 'id',
  'tiếng việt': 'vi',
  'türkçe': 'tr',
  'русский': 'ru',
  'українська': 'uk',
  'العربية': 'ar',
  'ไทย': 'th',
  '中文': 'zh',
  '日本語': 'ja',
  '조선말': 'ko',
  '한국어': 'ko',
};

const CONTROL_CHARACTERS = /[\u200e\u200f\u202a-\u202e]/g;
const BCP47_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

const normalizeLanguage = (language: string) =>
  language.replace(CONTROL_CHARACTERS, '').trim().toLowerCase();

/**
 * Converts the language names used by plugin repositories (for example
 * `Español`) or a BCP 47 tag into a tag suitable for EPUB metadata.
 */
export const getLanguageTag = (
  language?: string | null,
): string | undefined => {
  if (!language) {
    return undefined;
  }

  const trimmed = language.replace(CONTROL_CHARACTERS, '').trim();
  if (!trimmed) {
    return undefined;
  }

  const normalized = normalizeLanguage(trimmed);
  const directMatch = languageTags[normalized];
  if (directMatch) {
    return directMatch;
  }

  const [firstPart] = normalized.split(',');
  const firstMatch = firstPart ? languageTags[firstPart.trim()] : undefined;
  if (firstMatch) {
    return firstMatch;
  }

  return BCP47_TAG.test(trimmed) ? trimmed : undefined;
};
