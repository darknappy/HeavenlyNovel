import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';

import { Appbar, List, SafeAreaView } from '@components';
import Switch from '@components/Switch/Switch';
import { useAppUpdateChecker } from '@components/AppUpdateChecker/useAppUpdateChecker';
import AppUpdateDialog from '@components/AppUpdateChecker/AppUpdateDialog';
import { useLibrarySettings, useTheme } from '@hooks/persisted';
import { useBackgroundTasks } from '@hooks/persisted/useBackgroundTasks';
import type { QueuedBackgroundTask } from '@services/backgroundTasks';
import { showToast } from '@utils/showToast';

import { getString } from '@i18n/translations';
import { SettingsScreenProps } from '@navigators/types';

const countTasks = (tasks: QueuedBackgroundTask[]) => tasks.length;

const KOFI_URL = 'https://ko-fi.com/F1F3LFSBN';

const SettingsScreen = ({ navigation }: SettingsScreenProps) => {
  const theme = useTheme();
  const taskCount = useBackgroundTasks(countTasks);
  const { checkForUpdate, ignoreVersion, isNewVersion, latestRelease } =
    useAppUpdateChecker();
  const [dismissedVersion, setDismissedVersion] = useState<string>();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const {
    incognitoMode = false,
    downloadedOnlyMode = false,
    setLibrarySettings,
  } = useLibrarySettings();

  const enableDownloadedOnlyMode = () =>
    setLibrarySettings({ downloadedOnlyMode: !downloadedOnlyMode });

  const enableIncognitoMode = () =>
    setLibrarySettings({ incognitoMode: !incognitoMode });

  const handleCheckForUpdate = async () => {
    if (checkingUpdate) {
      return;
    }
    setCheckingUpdate(true);
    try {
      const result = await checkForUpdate();
      showToast(
        result === 'update'
          ? getString('moreScreen.updateAvailable')
          : result === 'latest'
          ? getString('moreScreen.updateLatest')
          : getString('moreScreen.updateCheckFailed'),
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <SafeAreaView excludeTop>
      <Appbar
        mode="small"
        title={getString('common.settings')}
        handleGoBack={navigation.goBack}
        theme={theme}
      />
      <ScrollView style={[{ backgroundColor: theme.background }, styles.flex]}>
        <List.Section>
          <Pressable
            android_ripple={{ color: theme.rippleColor }}
            style={styles.pressable}
            onPress={enableDownloadedOnlyMode}
          >
            <View style={styles.row}>
              <List.Icon theme={theme} icon="cloud-off-outline" />
              <View style={styles.marginLeft16}>
                <Text
                  style={[
                    {
                      color: theme.onSurface,
                    },
                    styles.fontSize16,
                  ]}
                >
                  {getString('moreScreen.downloadOnly')}
                </Text>
                <Text
                  style={[
                    styles.description,
                    { color: theme.onSurfaceVariant },
                  ]}
                >
                  {getString('moreScreen.downloadOnlyDesc')}
                </Text>
              </View>
            </View>
            <Switch
              value={downloadedOnlyMode}
              onValueChange={enableDownloadedOnlyMode}
            />
          </Pressable>
          <Pressable
            android_ripple={{ color: theme.rippleColor }}
            style={styles.pressable}
            onPress={enableIncognitoMode}
          >
            <View style={styles.row}>
              <List.Icon theme={theme} icon="glasses" />
              <View style={styles.marginLeft16}>
                <Text
                  style={[
                    {
                      color: theme.onSurface,
                    },
                    styles.fontSize16,
                  ]}
                >
                  {getString('moreScreen.incognitoMode')}
                </Text>
                <Text
                  style={[
                    styles.description,
                    { color: theme.onSurfaceVariant },
                  ]}
                >
                  {getString('moreScreen.incognitoModeDesc')}
                </Text>
              </View>
            </View>
            <Switch value={incognitoMode} onValueChange={enableIncognitoMode} />
          </Pressable>
          <List.Divider theme={theme} />
          <List.Item
            title={getString('taskQueue.title')}
            description={
              taskCount > 0
                ? getString('taskQueue.remaining', { count: taskCount })
                : ''
            }
            icon="progress-download"
            onPress={() => navigation.navigate('TaskQueue')}
            theme={theme}
          />
          <List.Item
            title={getString('common.downloads')}
            icon="folder-download"
            onPress={() => navigation.navigate('Downloads')}
            theme={theme}
          />
          <List.Item
            title={getString('common.categories')}
            icon="label-outline"
            onPress={() => navigation.navigate('Categories')}
            theme={theme}
          />
          <List.Divider theme={theme} />
        </List.Section>
        <List.Item
          title={getString('generalSettings')}
          icon="tune"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'GeneralSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('appearance')}
          icon="palette-outline"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'AppearanceSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('library')}
          icon="bookshelf"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'LibrarySettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('readerSettings.title')}
          icon="book-open-outline"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'ReaderSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('translationSettings.title')}
          description={getString('translationSettings.entryDesc')}
          icon="translate"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'TranslationSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('browseScreen.repositories')}
          icon="github"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'RespositorySettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('common.custom_code')}
          icon="code-braces"
          onPress={() => navigation.navigate('CustomCode')}
          theme={theme}
        />
        <List.Item
          title={getString('tracking')}
          icon="sync"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'TrackerSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('common.backup')}
          icon="cloud-upload-outline"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'BackupSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('advancedSettings')}
          icon="code-tags"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'AdvancedSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('storage.title')}
          icon="database-outline"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'StorageSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('dataSaver.title')}
          icon="gauge"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'DataSaverSettings',
            })
          }
          theme={theme}
        />
        <List.Item
          title={getString('genreStats.taxonomyTitle')}
          icon="tag-multiple-outline"
          onPress={() =>
            navigation.navigate('SettingsStack', {
              screen: 'GenreTaxonomy',
            })
          }
          theme={theme}
        />
        <List.Divider theme={theme} />
        <List.Item
          title={
            checkingUpdate
              ? getString('moreScreen.checkingUpdates')
              : getString('moreScreen.checkUpdates')
          }
          icon="update"
          disabled={checkingUpdate}
          onPress={() => void handleCheckForUpdate()}
          theme={theme}
        />
        <List.Item
          title={getString('common.about')}
          icon="information-outline"
          onPress={() => navigation.navigate('About')}
          theme={theme}
        />
        <List.Item
          title={getString('support.title')}
          description={getString('support.description')}
          icon="coffee-outline"
          onPress={() => void Linking.openURL(KOFI_URL)}
          theme={theme}
        />
      </ScrollView>
      {isNewVersion &&
      latestRelease &&
      dismissedVersion !== latestRelease.tag_name ? (
        <AppUpdateDialog
          release={latestRelease}
          onDismiss={() => setDismissedVersion(latestRelease.tag_name)}
          onIgnore={() => {
            if (latestRelease.tag_name) {
              ignoreVersion(latestRelease.tag_name);
            }
          }}
        />
      ) : null}
    </SafeAreaView>
  );
};

export default SettingsScreen;

const styles = StyleSheet.create({
  description: {
    fontSize: 12,
    lineHeight: 20,
  },
  flex: { flex: 1 },
  fontSize16: { fontSize: 16 },
  marginLeft16: { marginLeft: 16 },
  pressable: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  row: { flexDirection: 'row' },
});
