import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { Appbar, Button, List, SafeAreaView, SwitchItem } from '@components';
import { useAppSettings, useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import {
  formatDataBytes,
  getDataUsageTotal,
  getMonthlyDataUsage,
  resetMonthlyDataUsage,
  type DataUsageKind,
  type MonthlyDataUsage,
} from '@services/dataUsage';
import { showToast } from '@utils/showToast';
import type { DataSaverSettingsScreenProps } from '@navigators/types';

const BUDGET_OPTIONS_MB = [25, 40, 50, 100, 200] as const;

const KIND_LABELS: Record<DataUsageKind, string> = {
  downloads: 'dataSaver.kindDownloads',
  translations: 'dataSaver.kindTranslations',
  updates: 'dataSaver.kindUpdates',
  plugins: 'dataSaver.kindPlugins',
  other: 'dataSaver.kindOther',
};

const DataSaverSettingsScreen = ({
  navigation,
}: DataSaverSettingsScreenProps) => {
  const theme = useTheme();
  const {
    dataSaverMode = false,
    dataBudgetMb,
    setAppSettings,
  } = useAppSettings();
  const [usage, setUsage] = useState<MonthlyDataUsage>(getMonthlyDataUsage);

  useFocusEffect(
    useCallback(() => {
      setUsage(getMonthlyDataUsage());
    }, []),
  );

  const budgetMb = dataBudgetMb ?? 40;
  const budgetBytes = budgetMb * 1024 * 1024;
  const total = getDataUsageTotal(usage);
  const totalPercent = Math.min(100, (total / budgetBytes) * 100);

  const resetUsage = useCallback(() => {
    resetMonthlyDataUsage();
    setUsage(getMonthlyDataUsage());
    showToast(getString('dataSaver.resetDone'));
  }, []);

  return (
    <SafeAreaView excludeTop>
      <Appbar
        mode="small"
        title={getString('dataSaver.title')}
        handleGoBack={navigation.goBack}
        theme={theme}
      />
      <ScrollView contentContainerStyle={styles.container}>
        <List.Section>
          <SwitchItem
            label={getString('dataSaver.mode')}
            description={getString('dataSaver.modeDesc')}
            value={dataSaverMode}
            onPress={() => setAppSettings({ dataSaverMode: !dataSaverMode })}
            theme={theme}
            style={styles.item}
          />
          <List.Divider theme={theme} />
          <List.SubHeader theme={theme}>
            {getString('dataSaver.budget')}
          </List.SubHeader>
          <View style={styles.budgetRow}>
            {BUDGET_OPTIONS_MB.map(option => {
              const selected = option === budgetMb;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setAppSettings({ dataBudgetMb: option })}
                  style={[
                    styles.budgetChip,
                    {
                      backgroundColor: selected
                        ? theme.primary
                        : theme.surfaceVariant,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.budgetChipText,
                      { color: selected ? theme.onPrimary : theme.onSurface },
                    ]}
                  >
                    {`${option} MB`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <List.Divider theme={theme} />
          <List.SubHeader theme={theme}>
            {getString('dataSaver.usageThisMonth')}
          </List.SubHeader>
          <View style={styles.usageBlock}>
            <Text style={[styles.usageTotal, { color: theme.onSurface }]}>
              {`${formatDataBytes(total)} / ${formatDataBytes(budgetBytes)}`}
            </Text>
            <View
              style={[
                styles.usageTrack,
                { backgroundColor: theme.surfaceVariant },
              ]}
            >
              <View
                style={[
                  styles.usageFill,
                  {
                    backgroundColor:
                      total > budgetBytes ? theme.error : theme.primary,
                    width: `${totalPercent}%`,
                  },
                ]}
              />
            </View>
            {(Object.keys(KIND_LABELS) as DataUsageKind[]).map(kind => (
              <View key={kind} style={styles.usageRow}>
                <Text
                  style={[styles.usageKind, { color: theme.onSurfaceVariant }]}
                >
                  {getString(KIND_LABELS[kind] as never)}
                </Text>
                <Text style={[styles.usageValue, { color: theme.onSurface }]}>
                  {formatDataBytes(usage[kind])}
                </Text>
              </View>
            ))}
            <Text style={[styles.estimated, { color: theme.onSurfaceVariant }]}>
              {getString('dataSaver.estimatedNote')}
            </Text>
            <Button
              mode="outlined"
              title={getString('dataSaver.resetMonth')}
              onPress={resetUsage}
            />
          </View>
        </List.Section>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  budgetChip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  budgetChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  budgetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  container: {
    paddingBottom: 40,
  },
  estimated: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 12,
  },
  item: {
    paddingHorizontal: 16,
  },
  usageBlock: {
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  usageFill: {
    borderRadius: 3,
    height: '100%',
  },
  usageKind: {
    fontSize: 13,
  },
  usageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  usageTotal: {
    fontSize: 16,
    fontWeight: '700',
  },
  usageTrack: {
    borderRadius: 3,
    height: 6,
    overflow: 'hidden',
  },
  usageValue: {
    fontSize: 13,
    fontWeight: '600',
  },
});

export default DataSaverSettingsScreen;
