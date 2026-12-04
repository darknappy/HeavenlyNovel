import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput } from 'react-native';

import { Appbar, Dialog, List, RadioButton, SafeAreaView } from '@components';
import { useTheme, useTranslationSettings } from '@hooks/persisted';
import {
  PROVIDER_LABELS,
  TARGET_LANGUAGES,
  type TranslationProvider,
} from '@services/translation';
import {
  clearTranslationCache,
  getTranslationCacheSize,
} from '@services/translation/cache';
import { getString } from '@i18n/translations';
import { showToast } from '@utils/showToast';
import { SettingsStackParamList } from '@navigators/types';
import { NativeStackScreenProps } from '@react-navigation/native-stack';

import SettingSwitch from '../components/SettingSwitch';

type TranslationSettingsScreenProps = NativeStackScreenProps<
  SettingsStackParamList,
  'TranslationSettings'
>;

const PROVIDERS: TranslationProvider[] = [
  'google',
  'libre',
  'gemini',
  'microsoft',
];

const SettingsTranslationScreen = ({
  navigation,
}: TranslationSettingsScreenProps) => {
  const theme = useTheme();
  const {
    autoTranslate,
    provider,
    targetLanguage,
    libreUrl,
    libreApiKey,
    geminiApiKey,
    geminiModel,
    microsoftApiKey,
    setTranslationSettings,
  } = useTranslationSettings();

  const [providerDialog, setProviderDialog] = useState(false);
  const [languageDialog, setLanguageDialog] = useState(false);
  const [cacheCount, setCacheCount] = useState(getTranslationCacheSize);

  const targetLanguageLabel = useMemo(
    () =>
      TARGET_LANGUAGES.find(language => language.code === targetLanguage)
        ?.label ?? targetLanguage,
    [targetLanguage],
  );

  const handleClearCache = () => {
    const removed = clearTranslationCache();
    setCacheCount(getTranslationCacheSize());
    showToast(
      removed > 0
        ? `Caché de traducción borrada (${removed})`
        : 'La caché ya estaba vacía',
    );
  };

  return (
    <SafeAreaView excludeTop>
      <Appbar
        mode="small"
        title="Traducción"
        handleGoBack={navigation.goBack}
        theme={theme}
      />
      <ScrollView contentContainerStyle={styles.paddingBottom}>
        <List.Section>
          <List.SubHeader theme={theme}>Traducción de capítulos</List.SubHeader>
          <SettingSwitch
            label="Traducir automáticamente"
            description="Traduce cada capítulo al abrirlo. Si se desactiva, puedes traducirlo manualmente desde el lector."
            value={autoTranslate}
            onPress={() =>
              setTranslationSettings({ autoTranslate: !autoTranslate })
            }
            theme={theme}
          />
          <List.Item
            title="Proveedor"
            description={PROVIDER_LABELS[provider]}
            onPress={() => setProviderDialog(true)}
            theme={theme}
          />
          <List.Item
            title="Idioma de destino"
            description={targetLanguageLabel}
            onPress={() => setLanguageDialog(true)}
            theme={theme}
          />
          <List.Item
            title="Borrar caché de traducción"
            description={`${cacheCount} capítulos guardados`}
            onPress={handleClearCache}
            theme={theme}
          />
        </List.Section>

        {provider === 'libre' ? (
          <List.Section>
            <List.SubHeader theme={theme}>LibreTranslate</List.SubHeader>
            <List.Item
              title="URL del servidor"
              description={libreUrl}
              theme={theme}
            />
            <TextInput
              value={libreUrl}
              onChangeText={value =>
                setTranslationSettings({ libreUrl: value })
              }
              placeholder="https://libretranslate.com"
              placeholderTextColor={theme.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <TextInput
              value={libreApiKey}
              onChangeText={value =>
                setTranslationSettings({ libreApiKey: value })
              }
              placeholder="Clave de API (opcional)"
              placeholderTextColor={theme.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <List.InfoItem
              title="Puedes usar una instancia pública o alojar la tuya. Algunas instancias públicas requieren clave."
              theme={theme}
            />
          </List.Section>
        ) : null}

        {provider === 'gemini' ? (
          <List.Section>
            <List.SubHeader theme={theme}>Google Gemini</List.SubHeader>
            <TextInput
              value={geminiApiKey}
              onChangeText={value =>
                setTranslationSettings({ geminiApiKey: value })
              }
              placeholder="Clave de API de Gemini"
              placeholderTextColor={theme.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <TextInput
              value={geminiModel}
              onChangeText={value =>
                setTranslationSettings({ geminiModel: value })
              }
              placeholder="gemini-2.5-flash"
              placeholderTextColor={theme.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <List.InfoItem
              title="Gemini traduce el capítulo completo de una vez y suele dar mejor calidad literaria. Necesitas una clave gratuita de Google AI Studio."
              theme={theme}
            />
          </List.Section>
        ) : null}

        {provider === 'microsoft' ? (
          <List.Section>
            <List.SubHeader theme={theme}>Microsoft / Edge</List.SubHeader>
            <TextInput
              value={microsoftApiKey}
              onChangeText={value =>
                setTranslationSettings({ microsoftApiKey: value })
              }
              placeholder="Clave de Microsoft Translator (opcional, vacío = Edge)"
              placeholderTextColor={theme.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <List.InfoItem
              title="Si dejas la clave vacía se usa el endpoint gratuito de Edge (sin registro). Con una clave de Microsoft Translator se usa el servicio oficial."
              theme={theme}
            />
          </List.Section>
        ) : null}

        {provider === 'google' ? (
          <List.InfoItem
            title="Google Translate es gratuito y no necesita configuración, pero puede limitar la velocidad si traduces muchos capítulos seguidos."
            theme={theme}
          />
        ) : null}
      </ScrollView>

      <Dialog.Root
        visible={providerDialog}
        onDismiss={() => setProviderDialog(false)}
      >
        <Dialog.Title>Proveedor de traducción</Dialog.Title>
        <Dialog.List>
          {PROVIDERS.map(item => (
            <RadioButton
              key={item}
              label={PROVIDER_LABELS[item]}
              status={provider === item}
              onPress={() => {
                setTranslationSettings({ provider: item });
                setProviderDialog(false);
              }}
              theme={theme}
            />
          ))}
        </Dialog.List>
        <Dialog.Actions>
          <Dialog.Action
            title={getString('common.cancel')}
            onPress={() => setProviderDialog(false)}
          />
        </Dialog.Actions>
      </Dialog.Root>

      <Dialog.Root
        visible={languageDialog}
        onDismiss={() => setLanguageDialog(false)}
      >
        <Dialog.Title>Idioma de destino</Dialog.Title>
        <Dialog.List>
          {TARGET_LANGUAGES.map(language => (
            <RadioButton
              key={language.code}
              label={language.label}
              status={targetLanguage === language.code}
              onPress={() => {
                setTranslationSettings({ targetLanguage: language.code });
                setLanguageDialog(false);
              }}
              theme={theme}
            />
          ))}
        </Dialog.List>
        <Dialog.Actions>
          <Dialog.Action
            title={getString('common.cancel')}
            onPress={() => setLanguageDialog(false)}
          />
        </Dialog.Actions>
      </Dialog.Root>
    </SafeAreaView>
  );
};

export default SettingsTranslationScreen;

const styles = StyleSheet.create({
  paddingBottom: {
    paddingBottom: 24,
  },
  input: {
    marginHorizontal: 16,
    marginBottom: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 8,
    fontSize: 16,
  },
});
