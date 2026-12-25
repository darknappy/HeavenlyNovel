import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  Appbar,
  Button,
  ConfirmationDialog,
  EmptyView,
  SafeAreaView,
} from '@components';
import {
  useInstalledPlugins,
  usePluginActions,
  useTheme,
} from '@hooks/persisted';
import { PluginDetailsScreenProps } from '@navigators/types';
import { getString } from '@i18n/translations';
import { getLocaleLanguageName } from '@utils/constants/languages';
import { showToast } from '@utils/showToast';

import { PluginSettingField } from './components/PluginSettingField';
import { usePluginSettings } from './hooks/usePluginSettings';
import NativeFile from '@modules/native-file';
import { PLUGIN_STORAGE } from '@utils/Storages';
import { formatDataBytes } from '@services/dataUsage';

const explainPermission = (permission: string): string => {
  const key = permission.toLowerCase();
  if (key.includes('cookie')) {
    return getString('browseScreen.permissionCookies');
  }
  if (key.includes('webview') || key.includes('browser')) {
    return getString('browseScreen.permissionWebview');
  }
  if (key.includes('storage') || key.includes('local')) {
    return getString('browseScreen.permissionStorage');
  }
  if (
    key.includes('network') ||
    key.includes('fetch') ||
    key.includes('http') ||
    key.includes('internet')
  ) {
    return getString('browseScreen.permissionNetwork');
  }
  return permission;
};

const PluginDetailsScreen = ({
  navigation,
  route,
}: PluginDetailsScreenProps) => {
  const theme = useTheme();
  const installedPlugins = useInstalledPlugins();
  const { uninstallPlugin } = usePluginActions();
  const [showUninstallDialog, setShowUninstallDialog] = useState(false);
  const [packageSize, setPackageSize] = useState<string>();
  const plugin = installedPlugins.find(
    item => item.id === route.params.pluginId,
  );

  useEffect(() => {
    let active = true;
    if (!plugin) {
      return;
    }
    NativeFile.fileSize(`${PLUGIN_STORAGE}/${plugin.id}/index.js`)
      .then(bytes => {
        if (active && bytes > 0) {
          setPackageSize(formatDataBytes(bytes));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [plugin]);
  const {
    changeAndSaveValue,
    changeValue,
    entries: settingsEntries,
    isLoading: settingsLoading,
    saveTextValue,
    values: formValues,
  } = usePluginSettings(route.params.pluginId);

  const uninstall = useCallback(async () => {
    if (!plugin) return;

    try {
      await uninstallPlugin(plugin);
      showToast(
        getString('browseScreen.uninstalledPlugin', { name: plugin.name }),
      );
      navigation.goBack();
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  }, [navigation, plugin, uninstallPlugin]);

  if (!plugin) {
    return (
      <SafeAreaView excludeTop>
        <Appbar
          mode="small"
          title={getString('browseScreen.pluginDetails')}
          handleGoBack={navigation.goBack}
          theme={theme}
        />
        <EmptyView
          icon="(･Д･。"
          description={getString('browseScreen.pluginNotInstalled')}
          theme={theme}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView excludeTop>
      <Appbar
        mode="small"
        title={getString('browseScreen.pluginDetails')}
        handleGoBack={navigation.goBack}
        theme={theme}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <Image
            accessibilityLabel={`${plugin.name} ${getString(
              'browseScreen.pluginIcon',
            )}`}
            accessible
            source={{ uri: plugin.iconUrl }}
            style={[
              styles.heroIcon,
              { backgroundColor: theme.surfaceContainerHigh ?? theme.surface },
            ]}
          />
          <Text style={[styles.pluginName, { color: theme.onSurface }]}>
            {plugin.name}
          </Text>
          <Text style={[styles.pluginId, { color: theme.onSurfaceVariant }]}>
            {plugin.id}
          </Text>
        </View>

        <View style={styles.metadata}>
          <Metadata
            label={getString('aboutScreen.version')}
            value={plugin.version}
            theme={theme}
          />
          <View style={[styles.divider, { backgroundColor: theme.outline }]} />
          <Metadata
            label={getString('browseScreen.language')}
            value={getLocaleLanguageName(plugin.lang)}
            theme={theme}
          />
          {packageSize ? (
            <>
              <View
                style={[styles.divider, { backgroundColor: theme.outline }]}
              />
              <Metadata
                label={getString('browseScreen.pluginSize')}
                value={packageSize}
                theme={theme}
              />
            </>
          ) : null}
        </View>

        {plugin.permissions?.length ? (
          <View style={styles.permissions}>
            <Text style={[styles.permissionsTitle, { color: theme.onSurface }]}>
              {getString('browseScreen.permissions')}
            </Text>
            {plugin.permissions.map(permission => (
              <Text
                key={permission}
                style={[
                  styles.permissionItem,
                  { color: theme.onSurfaceVariant },
                ]}
              >
                {`\u2022 ${explainPermission(permission)}`}
              </Text>
            ))}
          </View>
        ) : null}

        <View style={styles.actions}>
          <Button
            mode="outlined"
            style={styles.action}
            title={getString('browseScreen.uninstall')}
            onPress={() => setShowUninstallDialog(true)}
          />
          <Button
            mode="contained"
            style={styles.action}
            title={getString('aboutScreen.website')}
            onPress={() =>
              navigation.navigate('WebviewScreen', {
                name: plugin.name,
                url: plugin.site,
                pluginId: plugin.id,
              })
            }
          />
        </View>
        {settingsLoading ? (
          <ActivityIndicator
            accessibilityLabel={getString('common.loading')}
            color={theme.primary}
            style={styles.settingsLoading}
          />
        ) : null}
        {!settingsLoading && settingsEntries.length ? (
          <>
            <View
              style={[
                styles.settingsDivider,
                { backgroundColor: theme.outline },
              ]}
            />
            {settingsEntries.map(([key, setting]) => (
              <PluginSettingField
                key={key}
                onChange={changeAndSaveValue}
                onChangeText={changeValue}
                onEndTextEditing={saveTextValue}
                setting={setting}
                settingKey={key}
                theme={theme}
                value={formValues[key]}
              />
            ))}
          </>
        ) : null}
      </ScrollView>
      <ConfirmationDialog
        title={getString('browseScreen.uninstall')}
        confirmLabel={getString('browseScreen.uninstall')}
        visible={showUninstallDialog}
        message={getString('browseScreen.deletePluginMessage', {
          name: plugin.name,
        })}
        onDismiss={() => setShowUninstallDialog(false)}
        onConfirm={uninstall}
      />
    </SafeAreaView>
  );
};

interface MetadataProps {
  label: string;
  theme: ReturnType<typeof useTheme>;
  value: string;
}

const Metadata = ({ label, theme, value }: MetadataProps) => (
  <View style={styles.metadataItem}>
    <Text style={[styles.metadataValue, { color: theme.onSurface }]}>
      {value}
    </Text>
    <Text style={[styles.metadataLabel, { color: theme.onSurfaceVariant }]}>
      {label}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  action: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  divider: {
    height: 44,
    opacity: 0.5,
    width: StyleSheet.hairlineWidth,
  },
  hero: {
    alignItems: 'center',
    paddingBottom: 20,
    paddingTop: 8,
  },
  heroIcon: {
    borderRadius: 12,
    height: 112,
    width: 112,
  },
  metadata: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  metadataItem: {
    alignItems: 'center',
    flex: 1,
  },
  metadataLabel: {
    fontSize: 13,
    marginTop: 4,
  },
  metadataValue: {
    fontSize: 16,
  },
  pluginId: {
    fontSize: 14,
    marginTop: 4,
  },
  permissions: {
    marginTop: 16,
    paddingHorizontal: 16,
  },
  permissionsTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  permissionItem: {
    fontSize: 13,
    lineHeight: 18,
  },
  pluginName: {
    fontSize: 26,
    fontWeight: '600',
    marginTop: 16,
  },
  settingsDivider: {
    height: StyleSheet.hairlineWidth,
    marginBottom: 12,
    marginTop: 28,
    opacity: 0.5,
  },
  settingsLoading: {
    marginTop: 28,
  },
});

export default PluginDetailsScreen;
