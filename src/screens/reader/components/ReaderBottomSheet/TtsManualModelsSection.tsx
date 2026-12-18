import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import { releaseKokoroPipeline } from '@services/tts/kokoro';
import { releaseSupertonicPipeline } from '@services/tts/supertonic';
import {
  getManualTtsModels,
  importManualTtsModel,
  removeManualTtsModel,
  type ManualTtsProvider,
} from '@services/tts/manualModels';

const PROVIDER_LABELS: Record<ManualTtsProvider, string> = {
  kokoro: 'Kokoro',
  supertonic: 'Supertonic',
};

const releaseProvider = (provider: ManualTtsProvider) => {
  if (provider === 'kokoro') {
    releaseKokoroPipeline();
  } else {
    releaseSupertonicPipeline();
  }
};

const TtsManualModelsSection = ({ onChanged }: { onChanged?: () => void }) => {
  const theme = useTheme();
  const [models, setModels] = useState(getManualTtsModels);
  const [importing, setImporting] = useState(false);

  const refresh = useCallback(() => {
    setModels(getManualTtsModels());
  }, []);

  const handleImport = useCallback(async () => {
    if (importing) {
      return;
    }
    setImporting(true);
    try {
      const result = await importManualTtsModel();
      if (result.status === 'cancelled') {
        return;
      }
      if (result.status === 'unsupported') {
        showToast(getString('tts.manual.noFilesFound'));
        return;
      }

      releaseProvider(result.model.provider);
      refresh();
      onChanged?.();
      showToast(
        getString('tts.manual.importedToast', {
          model: PROVIDER_LABELS[result.model.provider],
        }),
      );
    } catch (error) {
      showToast(getErrorMessage(error));
    } finally {
      setImporting(false);
    }
  }, [importing, onChanged, refresh]);

  const handleRemove = useCallback(
    (provider: ManualTtsProvider) => {
      removeManualTtsModel(provider);
      releaseProvider(provider);
      refresh();
      onChanged?.();
      showToast(
        getString('tts.manual.removedToast', {
          model: PROVIDER_LABELS[provider],
        }),
      );
    },
    [onChanged, refresh],
  );

  const imported = (Object.keys(models) as ManualTtsProvider[]).filter(
    provider => models[provider],
  );

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.surfaceVariant,
          borderColor: theme.outlineVariant,
        },
      ]}
    >
      <Text style={[styles.title, { color: theme.onSurface }]}>
        {getString('tts.manual.title')}
      </Text>
      <Text style={[styles.description, { color: theme.onSurfaceVariant }]}>
        {getString('tts.manual.description')}
      </Text>

      <Pressable
        onPress={() => void handleImport()}
        disabled={importing}
        style={[
          styles.button,
          { backgroundColor: theme.primary, opacity: importing ? 0.6 : 1 },
        ]}
      >
        <Text style={[styles.buttonText, { color: theme.onPrimary }]}>
          {importing
            ? getString('tts.manual.importing')
            : getString('tts.manual.importButton')}
        </Text>
      </Pressable>

      {imported.length ? (
        <View style={styles.importedList}>
          {imported.map(provider => (
            <View key={provider} style={styles.importedRow}>
              <Text style={[styles.importedText, { color: theme.primary }]}>
                {getString('tts.manual.importedRow', {
                  model: PROVIDER_LABELS[provider],
                })}
              </Text>
              <Pressable onPress={() => handleRemove(provider)}>
                <Text style={[styles.removeText, { color: theme.error }]}>
                  {getString('common.remove')}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

export default TtsManualModelsSection;

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: 10,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  buttonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 4,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 14,
  },
  description: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  importedList: {
    marginTop: 10,
  },
  importedRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  importedText: {
    flex: 1,
    fontSize: 12,
  },
  removeText: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 12,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
});
