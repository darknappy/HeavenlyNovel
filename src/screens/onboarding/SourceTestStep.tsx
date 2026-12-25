import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@components';
import { useTheme } from '@hooks/persisted';
import {
  useAvailablePlugins,
  useLanguagesFilter,
  usePluginActions,
} from '@hooks/persisted/usePlugins';
import { getString } from '@i18n/translations';
import { getLocaleLanguageName } from '@utils/constants/languages';
import { showToast } from '@utils/showToast';

const SourceTestStep = () => {
  const theme = useTheme();
  const availablePlugins = useAvailablePlugins();
  const languagesFilter = useLanguagesFilter();
  const { installPlugin, refreshPlugins } = usePluginActions();
  const [busy, setBusy] = useState(false);
  const [installedId, setInstalledId] = useState<string>();

  const candidate = useMemo(
    () =>
      availablePlugins.find(plugin => languagesFilter.includes(plugin.lang)),
    [availablePlugins, languagesFilter],
  );

  const install = async () => {
    if (!candidate || busy) {
      return;
    }
    setBusy(true);
    try {
      await installPlugin(candidate);
      setInstalledId(candidate.id);
      showToast(
        getString('browseScreen.installedPlugin', { name: candidate.name }),
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    setBusy(true);
    try {
      await refreshPlugins();
    } catch {
      // The empty state below explains the situation.
    } finally {
      setBusy(false);
    }
  };

  if (!candidate) {
    return (
      <View style={styles.container}>
        <Text style={[styles.text, { color: theme.onSurfaceVariant }]}>
          {getString('onboardingScreen.noSourceForLanguages')}
        </Text>
        <Button
          mode="outlined"
          loading={busy}
          disabled={busy}
          title={getString('common.refresh')}
          onPress={() => void refresh()}
        />
      </View>
    );
  }

  const installed = installedId === candidate.id;
  return (
    <View style={styles.container}>
      <Text style={[styles.name, { color: theme.onSurface }]}>
        {candidate.name}
      </Text>
      <Text style={[styles.text, { color: theme.onSurfaceVariant }]}>
        {`${getLocaleLanguageName(candidate.lang)} · ${candidate.version}`}
      </Text>
      <Button
        mode="contained"
        loading={busy}
        disabled={busy || installed}
        title={
          installed
            ? getString('browseScreen.installed')
            : getString('browseScreen.installPlugin', {
                name: candidate.name,
              })
        }
        onPress={() => void install()}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'flex-start',
    flex: 1,
    gap: 10,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  name: {
    fontSize: 18,
    fontWeight: '700',
  },
  text: {
    fontSize: 14,
    lineHeight: 20,
  },
});

export default SourceTestStep;
