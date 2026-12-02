import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Color from 'color';
import dayjs from 'dayjs';

import { ErrorScreenV2, LoadingScreenV2 } from '@components';
import { useTheme } from '@hooks/persisted';
import {
  getReadingActivity,
  type ReadingActivity,
} from '@database/queries/ReadingSessionQueries';
import type { ThemeColors } from '@theme/types';

import { formatTimeSpent } from './utils';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const GRID_DAYS = 30;

const intensityColor = (seconds: number, theme: ThemeColors) => {
  if (seconds <= 0) {
    return theme.surfaceVariant;
  }
  if (seconds < 5 * 60) {
    return Color(theme.primary).alpha(0.25).string();
  }
  if (seconds < 15 * 60) {
    return Color(theme.primary).alpha(0.45).string();
  }
  if (seconds < 30 * 60) {
    return Color(theme.primary).alpha(0.7).string();
  }
  return theme.primary;
};

interface SummaryCardProps {
  label: string;
  value: string;
  theme: ThemeColors;
}

const SummaryCard = ({ label, value, theme }: SummaryCardProps) => (
  <View style={[styles.card, { backgroundColor: theme.surfaceVariant }]}>
    <Text style={[styles.cardValue, { color: theme.onSurface }]}>{value}</Text>
    <Text style={[styles.cardLabel, { color: theme.onSurfaceVariant }]}>
      {label}
    </Text>
  </View>
);

export const ActivityTab = () => {
  const theme = useTheme();
  const [activity, setActivity] = useState<ReadingActivity>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    let cancelled = false;
    getReadingActivity()
      .then(result => {
        if (!cancelled) {
          setActivity(result);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const grid = useMemo(() => {
    if (!activity) {
      return [];
    }
    const byDay = new Map(activity.days.map(day => [day.day, day.seconds]));
    const today = dayjs();
    const start = today.subtract(GRID_DAYS - 1, 'day');
    const leadingBlanks = (start.day() + 6) % 7;
    const cells: ({ day: string; seconds: number } | null)[] =
      Array(leadingBlanks).fill(null);

    for (let offset = 0; offset < GRID_DAYS; offset++) {
      const day = start.add(offset, 'day').format('YYYY-MM-DD');
      cells.push({ day, seconds: byDay.get(day) ?? 0 });
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }

    const rows: ({ day: string; seconds: number } | null)[][] = [];
    for (let index = 0; index < cells.length; index += 7) {
      rows.push(cells.slice(index, index + 7));
    }
    return rows;
  }, [activity]);

  if (error) {
    return <ErrorScreenV2 error={error} />;
  }
  if (!activity) {
    return <LoadingScreenV2 theme={theme} />;
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.title, { color: theme.onSurface }]}>
        Actividad de lectura
      </Text>
      <Text style={[styles.subtitle, { color: theme.onSurfaceVariant }]}>
        Tiempo registrado en los últimos {GRID_DAYS} días
      </Text>

      <View style={styles.cards}>
        <SummaryCard
          label="Racha actual"
          value={`${activity.currentStreak} ${
            activity.currentStreak === 1 ? 'día' : 'días'
          }`}
          theme={theme}
        />
        <SummaryCard
          label="Mejor racha"
          value={`${activity.bestStreak} ${
            activity.bestStreak === 1 ? 'día' : 'días'
          }`}
          theme={theme}
        />
        <SummaryCard
          label="Hoy"
          value={formatTimeSpent(activity.todaySeconds * 1000)}
          theme={theme}
        />
        <SummaryCard
          label="Últimos 7 días"
          value={formatTimeSpent(activity.last7Seconds * 1000)}
          theme={theme}
        />
      </View>

      <View style={styles.gridHeader}>
        {WEEKDAYS.map(day => (
          <Text
            key={day}
            style={[styles.weekday, { color: theme.onSurfaceVariant }]}
          >
            {day}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {grid.map((row, rowIndex) => (
          <View key={`row-${rowIndex}`} style={styles.gridRow}>
            {row.map((cell, cellIndex) =>
              cell ? (
                <View
                  key={cell.day}
                  accessibilityLabel={`${cell.day}: ${formatTimeSpent(
                    cell.seconds * 1000,
                  )}`}
                  style={[
                    styles.cell,
                    { backgroundColor: intensityColor(cell.seconds, theme) },
                  ]}
                />
              ) : (
                <View
                  key={`empty-${rowIndex}-${cellIndex}`}
                  style={styles.cellPlaceholder}
                />
              ),
            )}
          </View>
        ))}
      </View>

      <View style={styles.legend}>
        <Text style={[styles.legendText, { color: theme.onSurfaceVariant }]}>
          Menos
        </Text>
        {[0, 60, 600, 1200, 2400].map(seconds => (
          <View
            key={seconds}
            style={[
              styles.legendCell,
              { backgroundColor: intensityColor(seconds, theme) },
            ]}
          />
        ))}
        <Text style={[styles.legendText, { color: theme.onSurfaceVariant }]}>
          Más
        </Text>
      </View>

      <Text style={[styles.total, { color: theme.onSurfaceVariant }]}>
        Tiempo total registrado: {formatTimeSpent(activity.totalSeconds * 1000)}
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 4,
    marginBottom: 20,
  },
  cards: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 24,
  },
  card: {
    borderRadius: 14,
    flexBasis: '47%',
    flexGrow: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardValue: {
    fontSize: 20,
    fontWeight: '700',
  },
  cardLabel: {
    fontSize: 12,
    marginTop: 4,
  },
  gridHeader: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekday: {
    flex: 1,
    fontSize: 11,
    textAlign: 'center',
  },
  grid: {
    gap: 6,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 6,
  },
  cell: {
    aspectRatio: 1,
    borderRadius: 6,
    flex: 1,
  },
  cellPlaceholder: {
    aspectRatio: 1,
    flex: 1,
  },
  legend: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 18,
  },
  legendText: {
    fontSize: 11,
  },
  legendCell: {
    borderRadius: 3,
    height: 12,
    width: 12,
  },
  total: {
    fontSize: 12,
    marginTop: 18,
  },
});
