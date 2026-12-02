import { useMMKVObject } from 'react-native-mmkv';

import {
  DEFAULT_TRANSLATION_SETTINGS,
  TRANSLATION_SETTINGS_KEY,
} from '@services/translation/constants';
import type { TranslationSettings } from '@services/translation/types';
import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

export const getTranslationSettings = (): TranslationSettings => ({
  ...DEFAULT_TRANSLATION_SETTINGS,
  ...getMMKVObject<Partial<TranslationSettings>>(TRANSLATION_SETTINGS_KEY),
});

export const useTranslationSettings = () => {
  const [storedSettings = DEFAULT_TRANSLATION_SETTINGS] =
    useMMKVObject<TranslationSettings>(TRANSLATION_SETTINGS_KEY);

  const settings = { ...DEFAULT_TRANSLATION_SETTINGS, ...storedSettings };

  const setTranslationSettings = (values: Partial<TranslationSettings>) => {
    setMMKVObject(TRANSLATION_SETTINGS_KEY, { ...settings, ...values });
  };

  return { ...settings, setTranslationSettings };
};
