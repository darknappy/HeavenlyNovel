import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Color from 'color';
import dayjs from 'dayjs';
import { useNavigation } from '@react-navigation/native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import {
  Appbar,
  ErrorScreenV2,
  LoadingScreenV2,
  SafeAreaView,
} from '@components';
import { useTheme } from '@hooks/persisted';
import {
  getReadingInsightsDataFromDb,
  type ReadingInsightsDbData,
} from '@database/queries/ReadingInsightsQueries';
import {
  bestDailyStreakRange,
  buildAchievements,
  buildAchievementMetrics,
  computeRecords,
  computeWeeklyStreaks,
  getReadingGoals,
  setReadingGoals,
  summarizeLast7,
  summarizeYear,
  type ReadingAchievement,
  type ReadingAchievementCategory,
  type ReadingGoals,
} from '@services/readingInsights';
import type { MaterialDesignIconName } from '@type/icon';
import type { ThemeColors } from '@theme/types';

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const INICIALES_MES = [
  'E',
  'F',
  'M',
  'A',
  'M',
  'J',
  'J',
  'A',
  'S',
  'O',
  'N',
  'D',
];
const INICIAL_DIA = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const HEATMAP_DIAS = 84;

const formatNumber = (value: number): string => value.toLocaleString('es-ES');

const formatDuration = (totalSeconds: number): string => {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days >= 1) {
    return hours > 0 ? `${days} días ${hours} h` : `${days} días`;
  }
  if (hours >= 1) {
    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  if (minutes >= 1) {
    return `${minutes} min`;
  }
  return `${seconds} seg`;
};

const parseDay = (key: string) =>
  key.split('-').map(Number) as [number, number, number];

const formatDateEs = (key: string): string => {
  const [year, month, date] = parseDay(key);
  return `${date} de ${MESES[month - 1]} de ${year}`;
};

const weekdayInitial = (key: string): string => {
  const [year, month, date] = parseDay(key);
  const sunday0 = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return INICIAL_DIA[(sunday0 + 6) % 7];
};

const diasConLetra = (value: number): string =>
  value === 1 ? '1 día' : `${formatNumber(value)} días`;

const semanasConLetra = (value: number): string =>
  value === 1 ? '1 semana' : `${formatNumber(value)} semanas`;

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

type AchievementFilter = 'all' | ReadingAchievementCategory;

const ACHIEVEMENT_FILTERS: { id: AchievementFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'tiempo', label: 'Tiempo' },
  { id: 'capitulos', label: 'Capítulos' },
  { id: 'novelas', label: 'Novelas' },
  { id: 'rachas', label: 'Rachas' },
  { id: 'calendario', label: 'Calendario' },
];

const SectionTitle = ({
  title,
  theme,
}: {
  title: string;
  theme: ThemeColors;
}) => (
  <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>{title}</Text>
);

const StatCard = ({
  label,
  value,
  sublabel,
  theme,
}: {
  label: string;
  value: string;
  sublabel?: string;
  theme: ThemeColors;
}) => (
  <View style={[styles.statCard, { backgroundColor: theme.surfaceVariant }]}>
    <Text style={[styles.statValue, { color: theme.onSurface }]}>{value}</Text>
    <Text style={[styles.statLabel, { color: theme.onSurfaceVariant }]}>
      {label}
    </Text>
    {sublabel ? (
      <Text style={[styles.statSublabel, { color: theme.outline }]}>
        {sublabel}
      </Text>
    ) : null}
  </View>
);

const ProgressBar = ({
  progress,
  theme,
}: {
  progress: number;
  theme: ThemeColors;
}) => (
  <View style={[styles.progressBar, { backgroundColor: theme.surface }]}>
    <View
      style={[
        styles.progressFill,
        {
          backgroundColor: theme.primary,
          width: `${Math.min(1, Math.max(0, progress)) * 100}%`,
        },
      ]}
    />
  </View>
);

const GoalStepper = ({
  label,
  valueLabel,
  onMinus,
  onPlus,
  theme,
}: {
  label: string;
  valueLabel: string;
  onMinus: () => void;
  onPlus: () => void;
  theme: ThemeColors;
}) => (
  <View style={styles.goalRow}>
    <View style={styles.goalText}>
      <Text style={[styles.goalLabel, { color: theme.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text style={[styles.goalValue, { color: theme.onSurface }]}>
        {valueLabel}
      </Text>
    </View>
    <Pressable
      accessibilityLabel="Reducir meta"
      onPress={onMinus}
      style={[styles.stepperButton, { backgroundColor: theme.surfaceVariant }]}
    >
      <MaterialCommunityIcons name="minus" size={18} color={theme.onSurface} />
    </Pressable>
    <Pressable
      accessibilityLabel="Aumentar meta"
      onPress={onPlus}
      style={[styles.stepperButton, { backgroundColor: theme.surfaceVariant }]}
    >
      <MaterialCommunityIcons name="plus" size={18} color={theme.onSurface} />
    </Pressable>
  </View>
);

const RecordRow = ({
  icon,
  label,
  value,
  sublabel,
  theme,
}: {
  icon: MaterialDesignIconName;
  label: string;
  value: string;
  sublabel?: string;
  theme: ThemeColors;
}) => (
  <View style={styles.recordRow}>
    <MaterialCommunityIcons name={icon} size={22} color={theme.primary} />
    <View style={styles.recordText}>
      <Text style={[styles.recordLabel, { color: theme.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text style={[styles.recordValue, { color: theme.onSurface }]}>
        {value}
      </Text>
      {sublabel ? (
        <Text style={[styles.recordSublabel, { color: theme.outline }]}>
          {sublabel}
        </Text>
      ) : null}
    </View>
  </View>
);

const AchievementRow = ({
  achievement,
  theme,
}: {
  achievement: ReadingAchievement;
  theme: ThemeColors;
}) => (
  <View
    style={[
      styles.achievement,
      {
        borderColor: achievement.unlocked
          ? Color(theme.primary).alpha(0.45).string()
          : theme.outlineVariant,
      },
    ]}
  >
    <View
      style={[
        styles.achievementIcon,
        {
          backgroundColor: achievement.unlocked
            ? Color(theme.primary).alpha(0.16).string()
            : theme.surfaceVariant,
        },
      ]}
    >
      <MaterialCommunityIcons
        name={achievement.icon as MaterialDesignIconName}
        size={22}
        color={achievement.unlocked ? theme.primary : theme.outline}
      />
    </View>
    <View style={styles.achievementText}>
      <View style={styles.achievementTitleRow}>
        <Text
          style={[
            styles.achievementTitle,
            {
              color: achievement.unlocked
                ? theme.onSurface
                : theme.onSurfaceVariant,
            },
          ]}
        >
          {achievement.title}
        </Text>
        <Text style={[styles.achievementCount, { color: theme.outline }]}>
          {formatNumber(achievement.current)}/{formatNumber(achievement.target)}
        </Text>
      </View>
      <Text style={[styles.achievementDescription, { color: theme.outline }]}>
        {achievement.description}
      </Text>
      <View
        style={[
          styles.achievementBar,
          { backgroundColor: theme.surfaceVariant },
        ]}
      >
        <View
          style={[
            styles.achievementBarFill,
            {
              backgroundColor: achievement.unlocked
                ? theme.primary
                : theme.outline,
              width: `${
                Math.min(1, achievement.current / achievement.target) * 100
              }%`,
            },
          ]}
        />
      </View>
    </View>
  </View>
);

const ReadingInsightsScreen = ({
  showBackButton = true,
}: {
  showBackButton?: boolean;
}) => {
  const theme = useTheme();
  const navigation = useNavigation();
  const [data, setData] = useState<ReadingInsightsDbData>();
  const [goals, setGoals] = useState<ReadingGoals>(() => getReadingGoals());
  const [filter, setFilter] = useState<AchievementFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>();
  const [selectedYear, setSelectedYear] = useState(() => dayjs().year());

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      setData(await getReadingInsightsDataFromDb());
      setGoals(getReadingGoals());
      setError(undefined);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await getReadingInsightsDataFromDb();
        if (!cancelled) {
          setData(result);
          setGoals(getReadingGoals());
          setError(undefined);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const todayKey = dayjs().format('YYYY-MM-DD');
  const currentYear = dayjs().year();

  const derived = useMemo(() => {
    if (!data) {
      return undefined;
    }
    const last7 = summarizeLast7(data.allDays, data.chaptersByDay, todayKey);
    const weekly = computeWeeklyStreaks(data.allDays, todayKey);
    const records = computeRecords(data.allDays, data.chaptersByDay);
    const streakRange = bestDailyStreakRange(data.allDays);
    const metrics = buildAchievementMetrics({
      days: data.allDays,
      chaptersByDay: data.chaptersByDay,
      chaptersByHour: data.chaptersByHour,
      chaptersRead: data.chaptersRead,
      distinctNovelsRead: data.distinctNovelsRead,
      completedNovels: data.completedNovels,
      completedAuthors: data.completedAuthors,
      maxBookMilliseconds: data.maxBookMilliseconds,
      todayKey,
    });
    const years = [
      currentYear,
      ...data.allDays.map(entry => Number(entry.day.slice(0, 4))),
      ...data.chaptersByDay.map(entry => Number(entry.day.slice(0, 4))),
    ].filter(Number.isFinite);
    return {
      last7,
      weekly,
      records,
      streakRange,
      achievements: buildAchievements(metrics),
      minYear: Math.min(...years),
      totalSeconds: data.allDays.reduce(
        (total, entry) => total + entry.seconds,
        0,
      ),
    };
  }, [data, todayKey, currentYear]);

  const yearSummary = useMemo(
    () =>
      data
        ? summarizeYear(
            data.allDays,
            data.chaptersByDay,
            data.novelsReadByYear,
            selectedYear,
          )
        : undefined,
    [data, selectedYear],
  );

  const filteredAchievements = useMemo(() => {
    if (!derived) {
      return [];
    }
    const filtered =
      filter === 'all'
        ? derived.achievements
        : derived.achievements.filter(entry => entry.category === filter);
    return [...filtered].sort((a, b) =>
      a.unlocked === b.unlocked ? 0 : a.unlocked ? -1 : 1,
    );
  }, [derived, filter]);

  const heatmapRows = useMemo(() => {
    if (!data) {
      return [];
    }
    const byDay = new Map(
      data.activity.days.map(entry => [entry.day, entry.seconds]),
    );
    const start = dayjs().subtract(HEATMAP_DIAS - 1, 'day');
    const leadingBlanks = (start.day() + 6) % 7;
    const cells: ({ day: string; seconds: number } | null)[] =
      Array(leadingBlanks).fill(null);
    for (let offset = 0; offset < HEATMAP_DIAS; offset++) {
      const key = start.add(offset, 'day').format('YYYY-MM-DD');
      cells.push({ day: key, seconds: byDay.get(key) ?? 0 });
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    const rows: ({ day: string; seconds: number } | null)[][] = [];
    for (let index = 0; index < cells.length; index += 7) {
      rows.push(cells.slice(index, index + 7));
    }
    return rows;
  }, [data]);

  const updateGoals = useCallback((next: Partial<ReadingGoals>) => {
    setGoals(setReadingGoals(next));
  }, []);

  if (loading) {
    return <LoadingScreenV2 theme={theme} />;
  }

  if (error || !data || !derived || !yearSummary) {
    return (
      <SafeAreaView excludeBottom>
        <Appbar
          title="Resumen de lectura"
          handleGoBack={showBackButton ? navigation.goBack : undefined}
          theme={theme}
        />
        <ErrorScreenV2
          error={error ?? new Error('Sin datos de lectura')}
          actions={[
            {
              iconName: 'refresh',
              title: 'Reintentar',
              onPress: () => load(true),
            },
          ]}
        />
      </SafeAreaView>
    );
  }

  const todaySeconds = data.activity.todaySeconds;
  const dailyGoalSeconds = goals.dailyMinutes * 60;
  const yearlyProgress =
    goals.yearlyNovels > 0 ? data.completedThisYear / goals.yearlyNovels : 0;
  const unlockedCount = derived.achievements.filter(
    entry => entry.unlocked,
  ).length;

  const yearElapsedDays =
    selectedYear === currentYear
      ? dayjs().diff(dayjs().startOf('year'), 'day') + 1
      : new Date(Date.UTC(selectedYear, 1, 29)).getUTCMonth() === 1 &&
        new Date(Date.UTC(selectedYear, 1, 29)).getUTCDate() === 29
      ? 366
      : 365;
  const yearDaysPercent = Math.round(
    (yearSummary.activeDays / Math.max(1, yearElapsedDays)) * 100,
  );

  const maxLast7 = Math.max(
    1,
    ...derived.last7.days.map(entry => entry.seconds),
  );
  const maxMonth = Math.max(
    1,
    ...yearSummary.months.map(entry => entry.seconds),
  );

  const listHeader = (
    <View>
      <View
        style={[
          styles.hero,
          {
            backgroundColor: theme.surfaceVariant,
            borderColor: Color(theme.primary).alpha(0.3).string(),
          },
        ]}
      >
        <Text style={[styles.overline, { color: theme.primary }]}>
          ÚLTIMOS 7 DÍAS
        </Text>
        <Text style={[styles.heroValue, { color: theme.onSurface }]}>
          {formatDuration(derived.last7.seconds)}
        </Text>
        <Text style={[styles.heroSub, { color: theme.onSurfaceVariant }]}>
          Promedio de {formatDuration(derived.last7.averageSecondsPerDay)} al
          día
          {' · '}
          {formatNumber(derived.last7.chapters)} capítulos abiertos
        </Text>
        {derived.last7.deltaPercent !== null ? (
          <Text style={[styles.heroDelta, { color: theme.primary }]}>
            {derived.last7.deltaPercent >= 0 ? '+' : ''}
            {derived.last7.deltaPercent} % frente a los 7 días anteriores
          </Text>
        ) : null}

        <View style={styles.barsRow}>
          {derived.last7.days.map(entry => (
            <View
              key={entry.day}
              style={styles.barColumn}
              accessibilityLabel={`${formatDateEs(entry.day)}: ${formatDuration(
                entry.seconds,
              )}, ${weekdayInitial(entry.day)}`}
            >
              <View
                style={[
                  styles.bar,
                  {
                    backgroundColor:
                      entry.seconds > 0 ? theme.primary : theme.outlineVariant,
                    height: Math.max(4, (entry.seconds / maxLast7) * 72),
                  },
                ]}
              />
              <Text
                style={[styles.barLabel, { color: theme.onSurfaceVariant }]}
              >
                {weekdayInitial(entry.day)}
              </Text>
            </View>
          ))}
        </View>

        <GoalStepper
          label="Meta diaria"
          valueLabel={`Hoy: ${formatDuration(todaySeconds)} de ${
            goals.dailyMinutes
          } min`}
          onMinus={() => updateGoals({ dailyMinutes: goals.dailyMinutes - 5 })}
          onPlus={() => updateGoals({ dailyMinutes: goals.dailyMinutes + 5 })}
          theme={theme}
        />
        <ProgressBar progress={todaySeconds / dailyGoalSeconds} theme={theme} />
      </View>

      <SectionTitle title="Rachas" theme={theme} />
      <View style={styles.statsGrid}>
        <StatCard
          label="Racha diaria actual"
          value={diasConLetra(data.activity.currentStreak)}
          theme={theme}
        />
        <StatCard
          label="Mejor racha diaria"
          value={diasConLetra(data.activity.bestStreak)}
          sublabel={
            derived.streakRange.start && derived.streakRange.end
              ? `${formatDateEs(derived.streakRange.start)} – ${formatDateEs(
                  derived.streakRange.end,
                )}`
              : undefined
          }
          theme={theme}
        />
        <StatCard
          label="Racha semanal actual"
          value={semanasConLetra(derived.weekly.current)}
          theme={theme}
        />
        <StatCard
          label="Mejor racha semanal"
          value={semanasConLetra(derived.weekly.best)}
          theme={theme}
        />
      </View>

      <SectionTitle title="Calendario" theme={theme} />
      <Text style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}>
        Tiempo de lectura en los últimos {HEATMAP_DIAS} días
      </Text>
      <View style={styles.gridHeader}>
        {INICIAL_DIA.map(dayInitial => (
          <Text
            key={dayInitial}
            style={[styles.weekday, { color: theme.onSurfaceVariant }]}
          >
            {dayInitial}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {heatmapRows.map((row, rowIndex) => (
          <View key={`row-${rowIndex}`} style={styles.gridRow}>
            {row.map((cell, cellIndex) =>
              cell ? (
                <View
                  key={cell.day}
                  accessibilityLabel={`${formatDateEs(
                    cell.day,
                  )}: ${formatDuration(cell.seconds)}`}
                  style={[
                    styles.cell,
                    {
                      backgroundColor: intensityColor(cell.seconds, theme),
                      borderColor:
                        cell.day === todayKey ? theme.primary : 'transparent',
                    },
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

      <View style={styles.yearHeaderRow}>
        <Pressable
          accessibilityLabel="Año anterior"
          disabled={selectedYear <= derived.minYear}
          onPress={() => setSelectedYear(year => year - 1)}
          style={[
            styles.yearButton,
            {
              backgroundColor: theme.surfaceVariant,
              opacity: selectedYear <= derived.minYear ? 0.4 : 1,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="chevron-left"
            size={20}
            color={theme.onSurface}
          />
        </Pressable>
        <Text style={[styles.yearValue, { color: theme.onSurface }]}>
          {selectedYear}
        </Text>
        <Pressable
          accessibilityLabel="Año siguiente"
          disabled={selectedYear >= currentYear}
          onPress={() => setSelectedYear(year => year + 1)}
          style={[
            styles.yearButton,
            {
              backgroundColor: theme.surfaceVariant,
              opacity: selectedYear >= currentYear ? 0.4 : 1,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="chevron-right"
            size={20}
            color={theme.onSurface}
          />
        </Pressable>
      </View>

      <View style={styles.statsGrid}>
        <StatCard
          label="Tiempo en el año"
          value={formatDuration(yearSummary.seconds)}
          theme={theme}
        />
        <StatCard
          label="Días leídos"
          value={formatNumber(yearSummary.activeDays)}
          sublabel={`${yearDaysPercent} % del año transcurrido`}
          theme={theme}
        />
        <StatCard
          label="Capítulos abiertos"
          value={formatNumber(yearSummary.chapters)}
          theme={theme}
        />
        <StatCard
          label="Novelas leídas"
          value={formatNumber(yearSummary.novels)}
          theme={theme}
        />
      </View>

      <Text style={[styles.chartTitle, { color: theme.onSurfaceVariant }]}>
        Tiempo por meses en {selectedYear}
      </Text>
      <View style={styles.barsRow}>
        {yearSummary.months.map(entry => (
          <View
            key={entry.month}
            style={styles.barColumn}
            accessibilityLabel={`${MESES[entry.month - 1]}: ${formatDuration(
              entry.seconds,
            )}`}
          >
            <Text style={[styles.barValue, { color: theme.onSurfaceVariant }]}>
              {entry.seconds >= 3600
                ? `${Math.round(entry.seconds / 3600)} h`
                : ''}
            </Text>
            <View
              style={[
                styles.bar,
                {
                  backgroundColor:
                    entry.seconds > 0 ? theme.primary : theme.outlineVariant,
                  height: Math.max(4, (entry.seconds / maxMonth) * 64),
                },
              ]}
            />
            <Text style={[styles.barLabel, { color: theme.onSurfaceVariant }]}>
              {INICIALES_MES[entry.month - 1]}
            </Text>
          </View>
        ))}
      </View>

      <SectionTitle title="Meta anual" theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.surfaceVariant }]}>
        <Text style={[styles.cardTitle, { color: theme.onSurface }]}>
          {formatNumber(data.completedThisYear)} de{' '}
          {formatNumber(goals.yearlyNovels)} novelas terminadas en {currentYear}
        </Text>
        <Text style={[styles.cardSub, { color: theme.onSurfaceVariant }]}>
          {Math.round(Math.min(1, yearlyProgress) * 100)} % de la meta
          {data.completedThisYear < goals.yearlyNovels
            ? ` · te faltan ${formatNumber(
                goals.yearlyNovels - data.completedThisYear,
              )}`
            : ' · meta alcanzada'}
        </Text>
        <View style={styles.cardSpacer} />
        <ProgressBar progress={yearlyProgress} theme={theme} />
        <GoalStepper
          label="Meta de novelas al año"
          valueLabel={`${formatNumber(goals.yearlyNovels)} novelas`}
          onMinus={() => updateGoals({ yearlyNovels: goals.yearlyNovels - 1 })}
          onPlus={() => updateGoals({ yearlyNovels: goals.yearlyNovels + 1 })}
          theme={theme}
        />
      </View>

      <SectionTitle title="Récords" theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.surfaceVariant }]}>
        <RecordRow
          icon="timer-outline"
          label="Más tiempo en un día"
          value={
            derived.records.bestDay
              ? formatDuration(derived.records.bestDay.seconds)
              : '—'
          }
          sublabel={
            derived.records.bestDay
              ? formatDateEs(derived.records.bestDay.day)
              : undefined
          }
          theme={theme}
        />
        <RecordRow
          icon="book-open-page-variant-outline"
          label="Más capítulos en un día"
          value={
            derived.records.mostChaptersDay
              ? formatNumber(derived.records.mostChaptersDay.chapters)
              : '—'
          }
          sublabel={
            derived.records.mostChaptersDay
              ? formatDateEs(derived.records.mostChaptersDay.day)
              : undefined
          }
          theme={theme}
        />
        <RecordRow
          icon="fire"
          label="Mejor racha diaria"
          value={diasConLetra(derived.streakRange.days)}
          sublabel={
            derived.streakRange.start && derived.streakRange.end
              ? `${formatDateEs(derived.streakRange.start)} – ${formatDateEs(
                  derived.streakRange.end,
                )}`
              : undefined
          }
          theme={theme}
        />
        <RecordRow
          icon="flag-outline"
          label="Último hito de horas"
          value={
            derived.records.lastMilestone
              ? `${derived.records.lastMilestone.hours} h`
              : '—'
          }
          sublabel={
            derived.records.lastMilestone
              ? formatDateEs(derived.records.lastMilestone.date)
              : 'Aún no alcanzas la primera hora'
          }
          theme={theme}
        />
        <RecordRow
          icon="flag-checkered"
          label="Siguiente hito"
          value={
            derived.records.nextMilestoneHours
              ? `${derived.records.nextMilestoneHours} h`
              : 'Todos alcanzados'
          }
          sublabel={
            derived.records.secondsToNextMilestone !== undefined
              ? `Faltan ${formatDuration(
                  derived.records.secondsToNextMilestone,
                )}`
              : undefined
          }
          theme={theme}
        />
        <RecordRow
          icon="clock-outline"
          label="Tiempo total"
          value={formatDuration(derived.totalSeconds)}
          sublabel={`${formatNumber(data.allDays.length)} días con lectura`}
          theme={theme}
        />
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>
          Logros
        </Text>
        <Text style={[styles.sectionMeta, { color: theme.primary }]}>
          {unlockedCount}/{derived.achievements.length}
        </Text>
      </View>
      <View style={styles.filters}>
        {ACHIEVEMENT_FILTERS.map(option => {
          const active = filter === option.id;
          return (
            <Pressable
              key={option.id}
              onPress={() => setFilter(option.id)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active
                    ? Color(theme.primary).alpha(0.16).string()
                    : theme.surfaceVariant,
                  borderColor: active ? theme.primary : theme.outlineVariant,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterChipText,
                  {
                    color: active ? theme.primary : theme.onSurfaceVariant,
                  },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <SafeAreaView excludeBottom>
      <Appbar
        title="Resumen de lectura"
        handleGoBack={showBackButton ? navigation.goBack : undefined}
        theme={theme}
      />
      <FlatList
        data={filteredAchievements}
        renderItem={({ item }) => (
          <AchievementRow achievement={item} theme={theme} />
        )}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={listHeader}
        ListFooterComponent={
          <Text style={[styles.note, { color: theme.outline }]}>
            Los capítulos por día se cuentan por el último día en que abriste
            cada capítulo, así que releer uno mueve su fecha. Todo se calcula en
            este dispositivo: sin servidor y sin descargas.
          </Text>
        }
        ItemSeparatorComponent={() => (
          <View style={styles.achievementSeparator} />
        )}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={theme.primary}
            colors={[theme.primary]}
          />
        }
      />
    </SafeAreaView>
  );
};

export default ReadingInsightsScreen;

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  hero: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    marginBottom: 20,
  },
  overline: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  heroValue: {
    fontSize: 34,
    fontWeight: '800',
  },
  heroSub: {
    fontSize: 13,
    marginTop: 4,
  },
  heroDelta: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 16,
    marginBottom: 16,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '70%',
    borderRadius: 6,
    minHeight: 4,
  },
  barValue: {
    fontSize: 9,
    marginBottom: 2,
  },
  barLabel: {
    fontSize: 11,
    marginTop: 6,
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    marginBottom: 8,
  },
  goalText: {
    flex: 1,
  },
  goalLabel: {
    fontSize: 11,
  },
  goalValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  stepperButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBar: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
    marginTop: 8,
    marginBottom: 10,
  },
  sectionSub: {
    fontSize: 12,
    marginBottom: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: 12,
    marginBottom: 0,
  },
  sectionMeta: {
    fontSize: 13,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  statCard: {
    width: '48%',
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
  },
  statLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  statSublabel: {
    fontSize: 11,
    marginTop: 2,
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
    flex: 1,
    aspectRatio: 1,
    borderRadius: 6,
    borderWidth: 2,
  },
  cellPlaceholder: {
    flex: 1,
    aspectRatio: 1,
  },
  legend: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 14,
    marginBottom: 24,
  },
  legendText: {
    fontSize: 11,
  },
  legendCell: {
    borderRadius: 3,
    height: 12,
    width: 12,
  },
  yearHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  yearButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearValue: {
    fontSize: 22,
    fontWeight: '700',
  },
  chartTitle: {
    fontSize: 12,
    marginBottom: 4,
  },
  card: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 20,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardSub: {
    fontSize: 12,
    marginTop: 4,
  },
  cardSpacer: {
    height: 10,
  },
  recordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  recordText: {
    flex: 1,
  },
  recordLabel: {
    fontSize: 11,
  },
  recordValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  recordSublabel: {
    fontSize: 11,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  achievement: {
    flexDirection: 'row',
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
  },
  achievementSeparator: {
    height: 10,
  },
  achievementIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  achievementText: {
    flex: 1,
  },
  achievementTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  achievementTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  achievementCount: {
    fontSize: 11,
    marginLeft: 8,
  },
  achievementDescription: {
    fontSize: 12,
    marginTop: 2,
    marginBottom: 8,
  },
  achievementBar: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  achievementBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  note: {
    fontSize: 11,
    lineHeight: 17,
    marginTop: 20,
    textAlign: 'center',
  },
});
