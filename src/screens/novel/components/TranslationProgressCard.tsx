import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ProgressBar } from 'react-native-paper';

import { ConfirmationDialog, IconButtonV2 } from '@components';
import { useTheme } from '@hooks/persisted';
import { useBackgroundTasks } from '@hooks/persisted/useBackgroundTasks';
import {
  backgroundTasks,
  getNovelTranslationProgressKey,
  type NovelTranslationProgress,
} from '@services/backgroundTasks';

const STATUS_LABELS: Record<NovelTranslationProgress['state'], string> = {
  queued: 'En cola',
  running: 'Traduciendo',
  paused: 'En pausa',
};

interface TranslationProgressCardProps {
  novelId: number;
}

const TranslationProgressCard = ({ novelId }: TranslationProgressCardProps) => {
  const theme = useTheme();
  const [confirmCancel, setConfirmCancel] = useState(false);

  const progressKey = useBackgroundTasks(tasks =>
    getNovelTranslationProgressKey(tasks, novelId),
  );

  const progress = useMemo((): NovelTranslationProgress | undefined => {
    if (!progressKey) return undefined;
    try {
      return JSON.parse(progressKey) as NovelTranslationProgress;
    } catch {
      return undefined;
    }
  }, [progressKey]);

  if (!progress) {
    return null;
  }

  const percentage = Math.round((progress.progress ?? 0) * 100);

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
      <View style={styles.header}>
        <View style={styles.titles}>
          <Text style={[styles.title, { color: theme.onSurface }]}>
            Traducción de la novela
          </Text>
          <Text style={[styles.status, { color: theme.onSurfaceVariant }]}>
            {`${STATUS_LABELS[progress.state]} · ${
              progress.totalChapters
            } capítulos`}
          </Text>
        </View>
        <View style={styles.actions}>
          {progress.state === 'paused' ? (
            <IconButtonV2
              accessibilityLabel="Reanudar traducción"
              name="play"
              onPress={() => void backgroundTasks.resume(progress.id)}
              theme={theme}
            />
          ) : (
            <IconButtonV2
              accessibilityLabel="Pausar traducción"
              name="pause"
              onPress={() => void backgroundTasks.pause(progress.id)}
              theme={theme}
            />
          )}
          <IconButtonV2
            accessibilityLabel="Cancelar traducción"
            name="close"
            onPress={() => setConfirmCancel(true)}
            theme={theme}
          />
        </View>
      </View>

      {progress.progressText ? (
        <Text
          numberOfLines={1}
          style={[styles.detail, { color: theme.onSurfaceVariant }]}
        >
          {progress.progressText}
        </Text>
      ) : null}

      <ProgressBar
        progress={progress.progress ?? 0}
        indeterminate={
          progress.state === 'running' && progress.progress === undefined
        }
        color={theme.primary}
        style={[styles.bar, { backgroundColor: theme.surface2 }]}
      />
      <Text style={[styles.percentage, { color: theme.onSurfaceVariant }]}>
        {`${percentage}%`}
      </Text>

      <ConfirmationDialog
        title="Cancelar traducción"
        message="Se detendrá la traducción de esta novela. Los capítulos ya traducidos se conservarán."
        visible={confirmCancel}
        onDismiss={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          void backgroundTasks.cancel(progress.id);
        }}
        confirmLabel="Cancelar traducción"
        cancelLabel="Continuar"
      />
    </View>
  );
};

export default TranslationProgressCard;

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
  },
  bar: {
    marginTop: 10,
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
  },
  detail: {
    marginTop: 6,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  percentage: {
    fontSize: 12,
    marginTop: 4,
    textAlign: 'right',
  },
  status: {
    fontSize: 12,
    marginTop: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
  },
  titles: {
    flex: 1,
  },
});
