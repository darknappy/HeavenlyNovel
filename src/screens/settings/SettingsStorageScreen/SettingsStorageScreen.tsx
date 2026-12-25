import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { Appbar, List, SafeAreaView } from '@components';
import ConfirmationDialog from '@components/ConfirmationDialog/ConfirmationDialog';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { formatDataBytes } from '@services/dataUsage';
import {
  clearTtsCache,
  computeStorageUsage,
  type StorageCategoryKey,
  type StorageCategoryUsage,
} from '@services/storage/storageUsage';
import { clearTranslationCache } from '@services/translation/cache';
import { showToast } from '@utils/showToast';
import type { StorageSettingsScreenProps } from '@navigators/types';

type ClearableKind = 'ttsCache' | 'translations';

const StorageSettingsScreen = ({ navigation }: StorageSettingsScreenProps) => {
  const theme = useTheme();
  const [categories, setCategories] = useState<StorageCategoryUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingClear, setPendingClear] = useState<ClearableKind | null>(null);

  const load = useCallback(async () => {
    const usage = await computeStorageUsage().catch(() => []);
    setCategories(usage);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const totalBytes = categories.reduce((sum, item) => sum + item.bytes, 0);

  const confirmClear = useCallback(async () => {
    const kind = pendingClear;
    setPendingClear(null);
    if (!kind) {
      return;
    }
    if (kind === 'ttsCache') {
      await clearTtsCache();
    } else {
      clearTranslationCache();
    }
    showToast(getString('storage.clearedToast'));
    await load();
  }, [load, pendingClear]);

  return (
    <SafeAreaView excludeTop>
      <Appbar
        mode="small"
        title={getString('storage.title')}
        handleGoBack={navigation.goBack}
        theme={theme}
      />
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            colors={[theme.onPrimary]}
            progressBackgroundColor={theme.primary}
          />
        }
      >
        <Text style={[styles.description, { color: theme.onSurfaceVariant }]}>
          {getString('storage.description')}
        </Text>
        <List.Section>
          <List.Item
            title={getString('storage.total')}
            description={loading ? '…' : `${formatDataBytes(totalBytes)}`}
            icon="database-outline"
            theme={theme}
          />
          <List.Divider theme={theme} />
          {categories.map(category => (
            <List.Item
              key={category.key}
              title={getString(`storage.${category.key}` as never)}
              description={`${formatDataBytes(category.bytes)} · ${
                category.files
              } ${getString('storage.files')}`}
              icon={
                (
                  {
                    downloadedChapters: 'bookshelf',
                    localBooks: 'book-open-variant',
                    plugins: 'puzzle-outline',
                    ttsCache: 'waveform',
                    translations: 'translate',
                    audiobooks: 'headphones',
                  } as Record<StorageCategoryKey, string>
                )[category.key]
              }
              theme={theme}
              onPress={
                category.key === 'ttsCache' || category.key === 'translations'
                  ? () => setPendingClear(category.key as ClearableKind)
                  : undefined
              }
              right={
                category.key === 'ttsCache' || category.key === 'translations'
                  ? 'trash-can-outline'
                  : undefined
              }
            />
          ))}
        </List.Section>
      </ScrollView>
      <ConfirmationDialog
        visible={pendingClear !== null}
        title={getString(
          pendingClear === 'ttsCache'
            ? 'storage.clearTtsTitle'
            : 'storage.clearTranslationsTitle',
        )}
        message={getString(
          pendingClear === 'ttsCache'
            ? 'storage.clearTtsMessage'
            : 'storage.clearTranslationsMessage',
        )}
        confirmLabel={getString('storage.clear')}
        onConfirm={() => void confirmClear()}
        onDismiss={() => setPendingClear(null)}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
});

export default StorageSettingsScreen;
