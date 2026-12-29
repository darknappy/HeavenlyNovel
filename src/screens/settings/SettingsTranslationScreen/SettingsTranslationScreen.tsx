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
    requestsPerMinute,
    dailyRequestLimit,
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
        ? getString('translationSettings.cacheCleared')
        : getString('translationSettings.cacheAlreadyEmpty'),
    );
  };

  return (
    <SafeAreaView excludeTop>
      <Appbar
        mode="small"
        title={getString('translationSettings.title')}
        handleGoBack={navigation.goBack}
        theme={theme}
      />
      <ScrollView contentContainerStyle={styles.paddingBottom}>
        <List.Section>
          <List.SubHeader theme={theme}>
            {getString('translationSettings.chaptersSection')}
          </List.SubHeader>
          <SettingSwitch
            label={getString('translationSettings.autoTranslate')}
            description={getString('translationSettings.autoTranslateDesc')}
            value={autoTranslate}
            onPress={() =>
              setTranslationSettings({ autoTranslate: !autoTranslate })
            }
            theme={theme}
          />
          <List.Item
            title={getString('translationSettings.provider')}
            description={PROVIDER_LABELS[provider]}
            onPress={() => setProviderDialog(true)}
            theme={theme}
          />
          <List.Item
            title={getString('translationSettings.targetLanguage')}
            description={targetLanguageLabel}
            onPress={() => setLanguageDialog(true)}
            theme={theme}
          />
          <List.Item
            title={getString('translationSettings.clearCache')}
            description={getString('translationSettings.cachedChapters', {
              count: cacheCount,
            })}
            onPress={handleClearCache}
            theme={theme}
          />
        </List.Section>

        {provider === 'libre' ? (
          <List.Section>
            <List.SubHeader theme={theme}>LibreTranslate</List.SubHeader>
            <List.Item
              title={getString('translationSettings.serverUrl')}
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
              placeholder={getString('translationSettings.apiKeyOptional')}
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
              title={getString('translationSettings.libreInfo')}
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
              placeholder={getString('translationSettings.geminiApiKey')}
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
              placeholder="gemini-3.5-flash-lite"
              placeholderTextColor={theme.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <List.Item
              title={getString('translationSettings.requestsPerMinute')}
              theme={theme}
            />
            <TextInput
              value={String(requestsPerMinute ?? 0)}
              onChangeText={value => {
                const parsed = Number.parseInt(value.replace(/\D/g, ''), 10);
                setTranslationSettings({
                  requestsPerMinute: Number.isFinite(parsed) ? parsed : 0,
                });
              }}
              placeholder="15"
              placeholderTextColor={theme.onSurfaceVariant}
              keyboardType="number-pad"
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <List.Item
              title={getString('translationSettings.dailyRequestLimit')}
              theme={theme}
            />
            <TextInput
              value={String(dailyRequestLimit ?? 0)}
              onChangeText={value => {
                const parsed = Number.parseInt(value.replace(/\D/g, ''), 10);
                setTranslationSettings({
                  dailyRequestLimit: Number.isFinite(parsed) ? parsed : 0,
                });
              }}
              placeholder="500"
              placeholderTextColor={theme.onSurfaceVariant}
              keyboardType="number-pad"
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                { color: theme.onSurface, borderColor: theme.outline },
              ]}
            />
            <List.InfoItem
              title={getString('translationSettings.geminiInfo')}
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
              placeholder={getString(
                'translationSettings.microsoftApiKeyOptional',
              )}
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
              title={getString('translationSettings.microsoftInfo')}
              theme={theme}
            />
          </List.Section>
        ) : null}

        {provider === 'google' ? (
          <List.InfoItem
            title={getString('translationSettings.googleInfo')}
            theme={theme}
          />
        ) : null}
      </ScrollView>

      <Dialog.Root
        visible={providerDialog}
        onDismiss={() => setProviderDialog(false)}
      >
        <Dialog.Title>
          {getString('translationSettings.providerDialogTitle')}
        </Dialog.Title>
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
        <Dialog.Title>
          {getString('translationSettings.targetLanguage')}
        </Dialog.Title>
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
