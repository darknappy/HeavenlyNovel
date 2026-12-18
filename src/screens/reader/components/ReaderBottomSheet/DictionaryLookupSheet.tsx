import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Color from 'color';
import { TextInput } from 'react-native-paper';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import { Dialog } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString, localization } from '@i18n/translations';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import {
  getLocalDictionaries,
  importLocalDictionary,
  lookupLocal,
  lookupOnlineDefinition,
  lookupTranslation,
  removeLocalDictionary,
  type LocalDictionary,
  type LocalLookupResult,
} from '@services/dictionary';
import {
  classifyDictionaryUrl,
  downloadDictionaryFromUrl,
  getRemoteSize,
} from '@services/dictionary/download';

interface DictionaryLookupSheetProps {
  visible: boolean;
  text: string;
  onDismiss: () => void;
}

/**
 * Word/phrase lookup opened from the text selection actions. Local
 * dictionaries are searched automatically (no data used); the online
 * definition/translation buttons run only when tapped and are cached.
 */
const DictionaryLookupSheet = ({
  visible,
  text,
  onDismiss,
}: DictionaryLookupSheetProps) => {
  const theme = useTheme();
  const [localResults, setLocalResults] = useState<LocalLookupResult[]>([]);
  const [dictionaries, setDictionaries] = useState<LocalDictionary[]>([]);
  const [searching, setSearching] = useState(false);
  const [onlineDefinition, setOnlineDefinition] = useState<{
    text: string;
    value: string | null;
  } | null>(null);
  const [definitionLoading, setDefinitionLoading] = useState(false);
  const [translation, setTranslation] = useState<{
    text: string;
    value: string | null;
  } | null>(null);
  const [translationLoading, setTranslationLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState('');
  const [pendingSize, setPendingSize] = useState<{
    url: string;
    size: number | null;
  } | null>(null);
  const [checkingSize, setCheckingSize] = useState(false);
  const [downloadingDictionary, setDownloadingDictionary] = useState(false);
  const [showManage, setShowManage] = useState(false);

  const refreshLocal = useCallback(async (value: string) => {
    setSearching(true);
    try {
      const [results, dictionariesList] = await Promise.all([
        lookupLocal(value),
        Promise.resolve(getLocalDictionaries()),
      ]);
      setLocalResults(results);
      setDictionaries(dictionariesList);
    } catch {
      setLocalResults([]);
      setDictionaries(getLocalDictionaries());
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    if (!visible || !text.trim()) {
      return;
    }
    void refreshLocal(text);
  }, [visible, text, refreshLocal]);

  const handleImport = useCallback(async () => {
    if (importing) {
      return;
    }
    setImporting(true);
    try {
      const result = await importLocalDictionary();
      if (result.status === 'imported') {
        showToast(getString('dictionary.imported'));
        await refreshLocal(text);
      } else if (result.status === 'unsupported') {
        showToast(
          getString(
            result.reason === 'dz'
              ? 'dictionary.dzUnsupported'
              : 'dictionary.importUnsupported',
          ),
        );
      }
    } catch (error) {
      showToast(getErrorMessage(error));
    } finally {
      setImporting(false);
    }
  }, [importing, refreshLocal, text]);

  const formatSize = useCallback(
    (bytes: number): string =>
      `${(bytes / 1048576).toLocaleString(localization, {
        maximumFractionDigits: 1,
      })} MB`,
    [],
  );

  const handleCheckSize = useCallback(async () => {
    const url = downloadUrl.trim();
    let valid = false;
    try {
      valid = Boolean(new URL(url));
    } catch {
      valid = false;
    }
    if (!valid) {
      showToast(getString('dictionary.invalidUrl'));
      return;
    }
    if (classifyDictionaryUrl(url) === 'unsupported') {
      showToast(getString('dictionary.unsupportedFormat'));
      return;
    }
    setCheckingSize(true);
    try {
      const size = await getRemoteSize(url);
      setPendingSize({ url, size });
    } finally {
      setCheckingSize(false);
    }
  }, [downloadUrl]);

  const handleConfirmDownload = useCallback(async () => {
    if (!pendingSize || downloadingDictionary) {
      return;
    }
    setDownloadingDictionary(true);
    try {
      const result = await downloadDictionaryFromUrl(pendingSize.url);
      if (result.status === 'imported') {
        showToast(getString('dictionary.imported'));
        setDownloadUrl('');
        await refreshLocal(text);
      } else if (result.status === 'unsupported-format') {
        showToast(getString('dictionary.unsupportedFormat'));
      } else if (result.status === 'unsupported') {
        showToast(
          getString(
            result.reason === 'dz'
              ? 'dictionary.dzUnsupported'
              : 'dictionary.importUnsupported',
          ),
        );
      }
    } catch {
      showToast(getString('dictionary.downloadFailed'));
    } finally {
      setDownloadingDictionary(false);
      setPendingSize(null);
    }
  }, [downloadingDictionary, pendingSize, refreshLocal, text]);

  const handleRemove = useCallback(
    (id: string) => {
      removeLocalDictionary(id);
      showToast(getString('dictionary.removed'));
      void refreshLocal(text);
    },
    [refreshLocal, text],
  );

  const handleOnlineDefinition = useCallback(async () => {
    setDefinitionLoading(true);
    try {
      setOnlineDefinition({ text, value: await lookupOnlineDefinition(text) });
    } catch {
      setOnlineDefinition({ text, value: null });
    } finally {
      setDefinitionLoading(false);
    }
  }, [text]);

  const handleTranslation = useCallback(async () => {
    setTranslationLoading(true);
    try {
      setTranslation({ text, value: await lookupTranslation(text) });
    } catch {
      setTranslation({ text, value: null });
    } finally {
      setTranslationLoading(false);
    }
  }, [text]);

  const shownTranslation =
    translation && translation.text === text ? translation.value : null;
  const shownDefinition =
    onlineDefinition && onlineDefinition.text === text
      ? onlineDefinition.value
      : null;

  const buttonStyle = (disabled: boolean) => [
    styles.actionButton,
    {
      backgroundColor: disabled
        ? theme.surfaceVariant
        : Color(theme.primary).alpha(0.16).string(),
      borderColor: disabled ? theme.outlineVariant : theme.primary,
      opacity: disabled ? 0.6 : 1,
    },
  ];

  return (
    <Dialog.Root visible={visible} onDismiss={onDismiss}>
      <Dialog.Header>
        <Dialog.Title>{getString('dictionary.title')}</Dialog.Title>
        <Dialog.Description numberOfLines={3}>{text}</Dialog.Description>
      </Dialog.Header>
      <Dialog.Content>
        <ScrollView
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.section, { color: theme.primary }]}>
            {getString('dictionary.localDefinitions')}
          </Text>
          {searching ? (
            <Text style={[styles.body, { color: theme.onSurfaceVariant }]}>
              {getString('dictionary.loading')}
            </Text>
          ) : localResults.length ? (
            localResults.map((result, index) => (
              <View
                key={`${result.dictionaryName}-${index}`}
                style={styles.result}
              >
                <Text style={[styles.resultWord, { color: theme.onSurface }]}>
                  {result.matchedWord}
                  <Text style={{ color: theme.outline }}>
                    {' · '}
                    {result.dictionaryName}
                  </Text>
                </Text>
                <Text style={[styles.body, { color: theme.onSurfaceVariant }]}>
                  {result.definition}
                </Text>
              </View>
            ))
          ) : (
            <Text style={[styles.body, { color: theme.onSurfaceVariant }]}>
              {getString('dictionary.noLocalResults')}
            </Text>
          )}

          {translation && translation.text === text ? (
            <View style={styles.result}>
              <Text style={[styles.section, { color: theme.primary }]}>
                {getString('dictionary.translate')}
              </Text>
              <Text style={[styles.body, { color: theme.onSurfaceVariant }]}>
                {shownTranslation ?? getString('dictionary.noOnlineResults')}
              </Text>
            </View>
          ) : null}

          {onlineDefinition && onlineDefinition.text === text ? (
            <View style={styles.result}>
              <Text style={[styles.section, { color: theme.primary }]}>
                {getString('dictionary.onlineDefinition')}
              </Text>
              <Text style={[styles.body, { color: theme.onSurfaceVariant }]}>
                {shownDefinition ?? getString('dictionary.noOnlineResults')}
              </Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              disabled={translationLoading}
              onPress={() => void handleTranslation()}
              style={buttonStyle(translationLoading)}
            >
              <Text style={[styles.actionText, { color: theme.onSurface }]}>
                {translationLoading
                  ? getString('dictionary.loading')
                  : getString('dictionary.translate')}
              </Text>
            </Pressable>
            <Pressable
              disabled={definitionLoading}
              onPress={() => void handleOnlineDefinition()}
              style={buttonStyle(definitionLoading)}
            >
              <Text style={[styles.actionText, { color: theme.onSurface }]}>
                {definitionLoading
                  ? getString('dictionary.loading')
                  : getString('dictionary.onlineDefinition')}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => setShowManage(value => !value)}
            style={styles.manageHeader}
            accessibilityRole="button"
          >
            <Text style={[styles.section, { color: theme.primary }]}>
              {getString('dictionary.myDictionaries')}
            </Text>
            <MaterialCommunityIcons
              name={showManage ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={theme.primary}
            />
          </Pressable>
          {showManage ? (
            <>
              <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
                {getString('dictionary.importHelp')}
              </Text>
              {dictionaries.map(dictionary => (
                <View key={dictionary.id} style={styles.dictionaryRow}>
                  <Text
                    style={[styles.dictionaryName, { color: theme.onSurface }]}
                    numberOfLines={1}
                  >
                    {dictionary.name}
                    {dictionary.wordCount
                      ? ` · ${getString('dictionary.words', {
                          count: dictionary.wordCount,
                        })}`
                      : ''}
                  </Text>
                  <Pressable
                    onPress={() => handleRemove(dictionary.id)}
                    accessibilityRole="button"
                    accessibilityLabel={getString('common.remove')}
                    style={styles.removeButton}
                  >
                    <Text style={[styles.removeText, { color: theme.error }]}>
                      {getString('common.remove')}
                    </Text>
                  </Pressable>
                </View>
              ))}
              <Pressable
                disabled={importing}
                onPress={() => void handleImport()}
                style={[buttonStyle(importing), styles.importButton]}
              >
                <Text style={[styles.actionText, { color: theme.onSurface }]}>
                  {importing
                    ? getString('dictionary.loading')
                    : getString('dictionary.importDictionary')}
                </Text>
              </Pressable>

              <Text style={[styles.section, { color: theme.primary }]}>
                {getString('dictionary.downloadTitle')}
              </Text>
              <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
                {getString('dictionary.downloadHelp')}
              </Text>
              <TextInput
                mode="outlined"
                value={downloadUrl}
                onChangeText={value => {
                  setDownloadUrl(value);
                  setPendingSize(null);
                }}
                placeholder={getString('dictionary.urlPlaceholder')}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={styles.urlInput}
                theme={{ colors: { background: theme.surface } }}
              />
              {pendingSize ? (
                <View style={styles.result}>
                  <Text
                    style={[styles.body, { color: theme.onSurfaceVariant }]}
                  >
                    {pendingSize.size !== null
                      ? getString('dictionary.sizeLabel', {
                          size: formatSize(pendingSize.size),
                        })
                      : getString('dictionary.sizeUnknown')}
                  </Text>
                  <View style={styles.actionsRow}>
                    <Pressable
                      disabled={downloadingDictionary}
                      onPress={() => void handleConfirmDownload()}
                      style={buttonStyle(downloadingDictionary)}
                    >
                      <Text
                        style={[styles.actionText, { color: theme.onSurface }]}
                      >
                        {downloadingDictionary
                          ? getString('dictionary.downloading')
                          : getString('dictionary.confirmDownload')}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={downloadingDictionary}
                      onPress={() => setPendingSize(null)}
                      style={buttonStyle(downloadingDictionary)}
                    >
                      <Text
                        style={[styles.actionText, { color: theme.onSurface }]}
                      >
                        {getString('dictionary.close')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  disabled={checkingSize}
                  onPress={() => void handleCheckSize()}
                  style={[buttonStyle(checkingSize), styles.importButton]}
                >
                  <Text style={[styles.actionText, { color: theme.onSurface }]}>
                    {checkingSize
                      ? getString('dictionary.loading')
                      : getString('dictionary.checkSize')}
                  </Text>
                </Pressable>
              )}
            </>
          ) : null}
        </ScrollView>
      </Dialog.Content>
      <Dialog.Actions>
        <Dialog.Action onPress={onDismiss}>
          {getString('dictionary.close')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

export default DictionaryLookupSheet;

const styles = StyleSheet.create({
  scroll: {
    flexShrink: 1,
    maxHeight: 420,
  },
  section: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 6,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  help: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 8,
  },
  result: {
    marginBottom: 10,
  },
  resultWord: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginVertical: 10,
  },
  actionButton: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  importButton: {
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  dictionaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 6,
  },
  dictionaryName: {
    flex: 1,
    fontSize: 13,
  },
  removeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  removeButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  urlInput: {
    marginBottom: 10,
  },
  manageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
