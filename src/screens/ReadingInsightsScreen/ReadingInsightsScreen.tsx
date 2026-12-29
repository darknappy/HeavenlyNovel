import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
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
  EmptyView,
  ErrorScreenV2,
  LoadingScreenV2,
  NovelCoverImage,
  SafeAreaView,
} from '@components';
import { useTheme } from '@hooks/persisted';
import {
  getNovelsInPeriodFromDb,
  getReadingInsightsDataFromDb,
  type PeriodNovel,
  type ReadingInsightsDbData,
} from '@database/queries/ReadingInsightsQueries';
import { getString, localization } from '@i18n/translations';
import {
  annualGoalPace,
  bestDailyStreakRange,
  buildAchievements,
  buildAchievementMetrics,
  computeGoalStreaks,
  computeHabits,
  computeRecords,
  computeWeeklyStreaks,
  getReadingGoals,
  initializeSeenAchievements,
  markAchievementsSeen,
  setReadingGoals,
  summarizeCurrentWeek,
  summarizeLast7,
  summarizeWeeks,
  summarizeYear,
  type ReadingAchievement,
  type ReadingAchievementCategory,
  type ReadingGoals,
} from '@services/readingInsights';
import type { MaterialDesignIconName } from '@type/icon';
import type { ThemeColors } from '@theme/types';

const HEATMAP_DIAS = 84;

// 2024-01-01 was a Monday; weekdaySeconds are Monday-first.
const WEEKDAY_LABELS = Array.from({ length: 7 }, (_, index) =>
  dayjs(new Date(2024, 0, 1 + index)).format('dd'),
);

const HABIT_BAND_KEYS = [
  'readingInsights.habits.band0',
  'readingInsights.habits.band1',
  'readingInsights.habits.band2',
  'readingInsights.habits.band3',
] as const;

const formatNumber = (value: number): string =>
  value.toLocaleString(localization);

const formatPercent = (value: number): string =>
  new Intl.NumberFormat(localization, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(value / 100);

const formatDuration = (totalSeconds: number): string => {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days >= 1) {
    return hours > 0
      ? `${getString('readingInsights.duration.days', {
          count: days,
        })} ${hours} h`
      : getString('readingInsights.duration.days', { count: days });
  }
  if (hours >= 1) {
    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  if (minutes >= 1) {
    return `${minutes} min`;
  }
  return getString('readingInsights.duration.seconds', { count: seconds });
};

const parseDay = (key: string) =>
  key.split('-').map(Number) as [number, number, number];

/** Local calendar day built from parts so dayjs locale formats stay correct. */
const localDay = (key: string) => {
  const [year, month, date] = parseDay(key);
  return dayjs(new Date(year, month - 1, date));
};

const formatDate = (key: string): string => localDay(key).format('LL');

const weekdayShort = (key: string): string => localDay(key).format('dd');

const daysLabel = (value: number): string =>
  getString('readingInsights.duration.days', { count: value });

const weeksLabel = (value: number): string =>
  getString('readingInsights.duration.weeks', { count: value });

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

const ACHIEVEMENT_FILTERS = [
  { id: 'all', labelKey: 'readingInsights.filters.all' },
  { id: 'tiempo', labelKey: 'readingInsights.filters.time' },
  { id: 'capitulos', labelKey: 'readingInsights.filters.chapters' },
  { id: 'novelas', labelKey: 'readingInsights.filters.novels' },
  { id: 'rachas', labelKey: 'readingInsights.filters.streaks' },
  { id: 'calendario', labelKey: 'readingInsights.filters.calendar' },
] as const satisfies readonly {
  id: AchievementFilter;
  labelKey: string;
}[];

type InsightsSection = 'resumen' | 'calendario' | 'habitos' | 'ano' | 'logros';

const SECTION_TABS = [
  { id: 'resumen', labelKey: 'readingInsights.sections.overview' },
  { id: 'calendario', labelKey: 'readingInsights.sections.calendar' },
  { id: 'habitos', labelKey: 'readingInsights.sections.habits' },
  { id: 'ano', labelKey: 'readingInsights.sections.year' },
  { id: 'logros', labelKey: 'readingInsights.sections.achievements' },
] as const satisfies readonly { id: InsightsSection; labelKey: string }[];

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
      accessibilityLabel={getString('readingInsights.decreaseGoal')}
      onPress={onMinus}
      style={[styles.stepperButton, { backgroundColor: theme.surfaceVariant }]}
    >
      <MaterialCommunityIcons name="minus" size={18} color={theme.onSurface} />
    </Pressable>
    <Pressable
      accessibilityLabel={getString('readingInsights.increaseGoal')}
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
  isNew,
  theme,
}: {
  achievement: ReadingAchievement;
  isNew?: boolean;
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
          {isNew ? <Text style={{ color: theme.primary }}> ★</Text> : null}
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

const PeriodNovelRow = ({
  novel,
  theme,
  onPress,
}: {
  novel: PeriodNovel;
  theme: ThemeColors;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    style={styles.periodRow}
    accessibilityRole="button"
    accessibilityLabel={novel.name}
  >
    <NovelCoverImage
      uri={novel.cover}
      theme={theme}
      iconSize={18}
      style={styles.periodCover}
    />
    <View style={styles.periodText}>
      <Text
        style={[styles.periodName, { color: theme.onSurface }]}
        numberOfLines={2}
      >
        {novel.name}
      </Text>
      <Text
        style={[styles.periodSub, { color: theme.onSurfaceVariant }]}
        numberOfLines={1}
      >
        {novel.author?.trim() || getString('readingInsights.unknownAuthor')}
        {' · '}
        {getString('readingInsights.chaptersOpened', {
          count: novel.chaptersOpened,
        })}
        {' · '}
        {formatDuration(novel.timeSpentMilliseconds / 1000)}
        {novel.completed ? ` · ${getString('readerScreen.finished')}` : ''}
      </Text>
    </View>
    <MaterialCommunityIcons
      name="chevron-right"
      size={20}
      color={theme.outline}
    />
  </Pressable>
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
  const [last7Mode, setLast7Mode] = useState<'tiempo' | 'capitulos'>('tiempo');
  const [activeSection, setActiveSection] =
    useState<InsightsSection>('resumen');
  const listRef = useRef<FlatList<ReadingAchievement>>(null);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [periodNovels, setPeriodNovels] = useState<PeriodNovel[]>([]);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [showShelf, setShowShelf] = useState(false);
  const [shelfNovels, setShelfNovels] = useState<PeriodNovel[]>([]);
  const [shelfLoading, setShelfLoading] = useState(false);
  const [seenAchievements, setSeenAchievements] = useState<
    Record<string, number>
  >({});

  const applySeenBaseline = useCallback(
    (result: ReadingInsightsDbData, today: string) => {
      const metrics = buildAchievementMetrics({
        days: result.allDays,
        chaptersByDay: result.chaptersByDay,
        chaptersByHour: result.chaptersByHour,
        chaptersRead: result.chaptersRead,
        distinctNovelsRead: result.distinctNovelsRead,
        completedNovels: result.completedNovels,
        completedAuthors: result.completedAuthors,
        maxBookMilliseconds: result.maxBookMilliseconds,
        todayKey: today,
      });
      const unlockedIds = buildAchievements(metrics)
        .filter(entry => entry.unlocked)
        .map(entry => entry.id);
      setSeenAchievements(initializeSeenAchievements(unlockedIds));
    },
    [],
  );

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      }
      try {
        const result = await getReadingInsightsDataFromDb();
        applySeenBaseline(result, dayjs().format('YYYY-MM-DD'));
        setData(result);
        setGoals(getReadingGoals());
        setError(undefined);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applySeenBaseline],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await getReadingInsightsDataFromDb();
        if (!cancelled) {
          applySeenBaseline(result, dayjs().format('YYYY-MM-DD'));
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
  }, [applySeenBaseline]);

  const todayKey = dayjs().format('YYYY-MM-DD');
  const currentYear = dayjs().year();

  const derived = useMemo(() => {
    if (!data) {
      return undefined;
    }
    const last7 = summarizeLast7(data.allDays, data.chaptersByDay, todayKey);
    const weeks8 = summarizeWeeks(
      data.allDays,
      data.chaptersByDay,
      todayKey,
      8,
    );
    const currentWeek = summarizeCurrentWeek(data.allDays, todayKey);
    const weekly = computeWeeklyStreaks(data.allDays, todayKey);
    const goalStreaks = computeGoalStreaks(
      data.allDays,
      goals.dailyMinutes * 60,
      goals.weeklyMinutes * 60,
      todayKey,
    );
    const habits = computeHabits(data.allDays, data.chaptersByHour);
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
      weeks8,
      currentWeek,
      weekly,
      goalStreaks,
      habits,
      records,
      streakRange,
      achievements: buildAchievements(metrics),
      minYear: Math.min(...years),
      totalSeconds: data.allDays.reduce(
        (total, entry) => total + entry.seconds,
        0,
      ),
    };
  }, [data, todayKey, currentYear, goals.dailyMinutes, goals.weeklyMinutes]);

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

  const newAchievementIds = useMemo(() => {
    if (!derived) {
      return new Set<string>();
    }
    return new Set(
      derived.achievements
        .filter(
          entry => entry.unlocked && seenAchievements[entry.id] === undefined,
        )
        .map(entry => entry.id),
    );
  }, [derived, seenAchievements]);

  const filteredAchievements = useMemo(() => {
    if (!derived) {
      return [];
    }
    const filtered =
      filter === 'all'
        ? derived.achievements
        : derived.achievements.filter(entry => entry.category === filter);
    const rank = (entry: ReadingAchievement) =>
      newAchievementIds.has(entry.id) ? 0 : entry.unlocked ? 1 : 2;
    return [...filtered].sort((a, b) => rank(a) - rank(b));
  }, [derived, filter, newAchievementIds]);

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

  const openNovel = useCallback(
    (
      novel: PeriodNovel | NonNullable<ReadingInsightsDbData['currentBook']>,
    ) => {
      navigation.navigate('ReaderStack', {
        screen: 'Novel',
        params: {
          name: novel.name,
          path: novel.path,
          pluginId: novel.pluginId,
          cover: novel.cover,
        },
      });
    },
    [navigation],
  );

  useEffect(() => {
    if (selectedMonth === null) {
      return;
    }
    let cancelled = false;
    const monthKey = `${selectedYear}-${String(selectedMonth).padStart(
      2,
      '0',
    )}`;
    void getNovelsInPeriodFromDb(
      `${monthKey}-01`,
      dayjs(`${monthKey}-01`).endOf('month').format('YYYY-MM-DD'),
    )
      .then(novels => {
        if (!cancelled) {
          setPeriodNovels(novels);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPeriodNovels([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPeriodLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth, selectedYear]);

  useEffect(() => {
    if (!showShelf) {
      return;
    }
    let cancelled = false;
    void getNovelsInPeriodFromDb(
      `${selectedYear}-01-01`,
      `${selectedYear}-12-31`,
    )
      .then(novels => {
        if (!cancelled) {
          setShelfNovels(novels);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setShelfNovels([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setShelfLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showShelf, selectedYear]);

  if (loading) {
    return <LoadingScreenV2 theme={theme} />;
  }

  if (error || !data || !derived || !yearSummary) {
    return (
      <SafeAreaView excludeTop excludeBottom>
        {showBackButton ? (
          <Appbar
            title={getString('readingInsights.title')}
            handleGoBack={navigation.goBack}
            theme={theme}
          />
        ) : null}
        <ErrorScreenV2
          error={error ?? new Error(getString('readingInsights.noData'))}
          actions={[
            {
              iconName: 'refresh',
              title: getString('common.retry'),
              onPress: () => load(true),
            },
          ]}
        />
      </SafeAreaView>
    );
  }

  if (derived.totalSeconds === 0 && data.chaptersRead === 0) {
    return (
      <SafeAreaView excludeTop excludeBottom>
        {showBackButton ? (
          <Appbar
            title={getString('readingInsights.title')}
            handleGoBack={navigation.goBack}
            theme={theme}
          />
        ) : null}
        <EmptyView
          theme={theme}
          icon="book-open-page-variant-outline"
          description={getString('readingInsights.emptyStateDesc')}
          actions={[
            {
              iconName: 'play',
              title: getString('readingInsights.emptyStateCta'),
              onPress: () =>
                navigation.navigate('BottomNavigator', {
                  screen: 'Library',
                }),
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

  const last7Values =
    last7Mode === 'tiempo'
      ? derived.last7.days.map(entry => entry.seconds)
      : derived.last7.days.map(entry => entry.chapters);
  const maxLast7 = Math.max(1, ...last7Values);
  const maxMonth = Math.max(
    1,
    ...yearSummary.months.map(entry => entry.seconds),
  );
  const maxWeek8 = Math.max(1, ...derived.weeks8.map(entry => entry.seconds));
  const maxHabitWeekday = Math.max(1, ...derived.habits.weekdaySeconds);
  const maxTwoHourBand = Math.max(1, ...derived.habits.twoHourBandChapters);
  const annualPace = annualGoalPace(
    data.completedThisYear,
    goals.yearlyNovels,
    todayKey,
  );
  const currentBook = data.currentBook;
  const currentBookRemaining = currentBook
    ? Math.max(0, currentBook.totalChapters - currentBook.readChapters)
    : 0;
  const currentBookPerDay =
    currentBook && currentBook.pace30Chapters > 0
      ? currentBook.pace30Chapters / 30
      : 0;
  const currentBookFinishKey =
    currentBook && currentBookPerDay > 0 && currentBookRemaining > 0
      ? dayjs()
          .add(Math.ceil(currentBookRemaining / currentBookPerDay), 'day')
          .format('YYYY-MM-DD')
      : null;

  const listHeader = (
    <View>
      {activeSection === 'resumen' ? (
        <>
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
              {getString('readingInsights.hero.last7Days')}
            </Text>
            <View style={styles.toggleRow}>
              {(
                [
                  { id: 'tiempo', labelKey: 'readingInsights.hero.time' },
                  {
                    id: 'capitulos',
                    labelKey: 'readingInsights.hero.chapters',
                  },
                ] as const
              ).map(option => {
                const active = last7Mode === option.id;
                return (
                  <Pressable
                    key={option.id}
                    onPress={() => setLast7Mode(option.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.toggleChip,
                      {
                        backgroundColor: active
                          ? Color(theme.primary).alpha(0.16).string()
                          : theme.surface,
                        borderColor: active
                          ? theme.primary
                          : theme.outlineVariant,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.toggleChipText,
                        {
                          color: active
                            ? theme.primary
                            : theme.onSurfaceVariant,
                        },
                      ]}
                    >
                      {getString(option.labelKey)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.heroValue, { color: theme.onSurface }]}>
              {last7Mode === 'tiempo'
                ? formatDuration(derived.last7.seconds)
                : getString('readingInsights.chaptersOpened', {
                    count: derived.last7.chapters,
                  })}
            </Text>
            <Text style={[styles.heroSub, { color: theme.onSurfaceVariant }]}>
              {last7Mode === 'tiempo'
                ? getString('readingInsights.hero.heroSubTime', {
                    avg: formatDuration(derived.last7.averageSecondsPerDay),
                    chapters: formatNumber(derived.last7.chapters),
                  })
                : getString('readingInsights.hero.heroSubChapters', {
                    avg: (derived.last7.chapters / 7).toLocaleString(
                      localization,
                      {
                        maximumFractionDigits: 1,
                      },
                    ),
                    time: formatDuration(derived.last7.seconds),
                  })}
            </Text>
            {last7Mode === 'tiempo' && derived.last7.deltaPercent !== null ? (
              <Text style={[styles.heroDelta, { color: theme.primary }]}>
                {getString('readingInsights.hero.vsPrevious7', {
                  percent: `${
                    derived.last7.deltaPercent >= 0 ? '+' : ''
                  }${formatPercent(derived.last7.deltaPercent)}`,
                })}
              </Text>
            ) : null}

            <View style={styles.barsRow}>
              {derived.last7.days.map(entry => {
                const value =
                  last7Mode === 'tiempo' ? entry.seconds : entry.chapters;
                return (
                  <View
                    key={entry.day}
                    style={styles.barColumn}
                    accessibilityLabel={`${formatDate(entry.day)}: ${
                      last7Mode === 'tiempo'
                        ? formatDuration(entry.seconds)
                        : getString('readingInsights.chaptersOpened', {
                            count: entry.chapters,
                          })
                    }, ${weekdayShort(entry.day)}`}
                  >
                    <View
                      style={[
                        styles.bar,
                        {
                          backgroundColor:
                            value > 0 ? theme.primary : theme.outlineVariant,
                          height: Math.max(4, (value / maxLast7) * 72),
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.barLabel,
                        { color: theme.onSurfaceVariant },
                      ]}
                    >
                      {weekdayShort(entry.day)}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text
              style={[styles.chartTitle, { color: theme.onSurfaceVariant }]}
            >
              {getString('readingInsights.hero.trendTitle')}
            </Text>
            <View style={styles.barsRow}>
              {derived.weeks8.map(entry => {
                const weekStart = localDay(entry.weekStart);
                return (
                  <View
                    key={entry.weekStart}
                    style={styles.barColumn}
                    accessibilityLabel={getString(
                      'readingInsights.hero.weekOf',
                      {
                        date: formatDate(entry.weekStart),
                        value: formatDuration(entry.seconds),
                      },
                    )}
                  >
                    <View
                      style={[
                        styles.bar,
                        {
                          backgroundColor:
                            entry.seconds > 0
                              ? theme.primary
                              : theme.outlineVariant,
                          height: Math.max(4, (entry.seconds / maxWeek8) * 44),
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.barLabel,
                        { color: theme.onSurfaceVariant },
                      ]}
                    >
                      {`${weekStart.date()} ${weekStart.format('MMM')}`}
                    </Text>
                  </View>
                );
              })}
            </View>

            <GoalStepper
              label={getString('readingInsights.goals.daily')}
              valueLabel={getString('readingInsights.goals.todayOf', {
                done: formatDuration(todaySeconds),
                minutes: goals.dailyMinutes,
              })}
              onMinus={() =>
                updateGoals({ dailyMinutes: goals.dailyMinutes - 5 })
              }
              onPlus={() =>
                updateGoals({ dailyMinutes: goals.dailyMinutes + 5 })
              }
              theme={theme}
            />
            <ProgressBar
              progress={todaySeconds / dailyGoalSeconds}
              theme={theme}
            />

            <GoalStepper
              label={getString('readingInsights.goals.weekly')}
              valueLabel={getString('readingInsights.goals.thisWeekOf', {
                done: formatDuration(derived.currentWeek.seconds),
                minutes: goals.weeklyMinutes,
              })}
              onMinus={() =>
                updateGoals({ weeklyMinutes: goals.weeklyMinutes - 30 })
              }
              onPlus={() =>
                updateGoals({ weeklyMinutes: goals.weeklyMinutes + 30 })
              }
              theme={theme}
            />
            <ProgressBar
              progress={
                derived.currentWeek.seconds / (goals.weeklyMinutes * 60)
              }
              theme={theme}
            />
          </View>

          {currentBook ? (
            <>
              <SectionTitle
                title={getString('readingInsights.currentBook.title')}
                theme={theme}
              />
              <Pressable
                onPress={() => openNovel(currentBook)}
                style={[
                  styles.currentBookCard,
                  { backgroundColor: theme.surfaceVariant },
                ]}
              >
                <NovelCoverImage
                  uri={currentBook.cover}
                  theme={theme}
                  iconSize={22}
                  style={styles.currentBookCover}
                />
                <View style={styles.currentBookText}>
                  <Text
                    style={[styles.cardTitle, { color: theme.onSurface }]}
                    numberOfLines={2}
                  >
                    {currentBook.name}
                  </Text>
                  <Text
                    style={[styles.cardSub, { color: theme.onSurfaceVariant }]}
                    numberOfLines={1}
                  >
                    {currentBook.author?.trim() ||
                      getString('readingInsights.unknownAuthor')}
                    {' · '}
                    {getString('readingInsights.currentBook.chaptersOf', {
                      read: formatNumber(currentBook.readChapters),
                      total: formatNumber(currentBook.totalChapters),
                    })}
                  </Text>
                  <Text
                    style={[styles.cardSub, { color: theme.onSurfaceVariant }]}
                  >
                    {currentBook.completed
                      ? getString('readerScreen.finished')
                      : currentBookFinishKey
                      ? getString('readingInsights.currentBook.remainingPace', {
                          count: currentBookRemaining,
                          date: formatDate(currentBookFinishKey),
                        })
                      : getString('readingInsights.currentBook.remaining', {
                          count: currentBookRemaining,
                        })}
                    {' · '}
                    {getString('readingInsights.currentBook.inThisBook', {
                      time: formatDuration(
                        currentBook.timeSpentMilliseconds / 1000,
                      ),
                    })}
                  </Text>
                  {currentBookPerDay > 0 ? (
                    <Text style={[styles.cardSub, { color: theme.outline }]}>
                      {getString('readingInsights.currentBook.pace30', {
                        value: currentBookPerDay.toLocaleString(localization, {
                          maximumFractionDigits: 1,
                        }),
                      })}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            </>
          ) : null}

          <SectionTitle
            title={getString('readingInsights.streaks.title')}
            theme={theme}
          />
          <View style={styles.statsGrid}>
            <StatCard
              label={getString('readingInsights.streaks.currentDaily')}
              value={daysLabel(data.activity.currentStreak)}
              theme={theme}
            />
            <StatCard
              label={getString('readingInsights.streaks.bestDaily')}
              value={daysLabel(data.activity.bestStreak)}
              sublabel={
                derived.streakRange.start && derived.streakRange.end
                  ? `${formatDate(derived.streakRange.start)} – ${formatDate(
                      derived.streakRange.end,
                    )}`
                  : undefined
              }
              theme={theme}
            />
            <StatCard
              label={getString('readingInsights.streaks.currentWeekly')}
              value={weeksLabel(derived.weekly.current)}
              theme={theme}
            />
            <StatCard
              label={getString('readingInsights.streaks.bestWeekly')}
              value={weeksLabel(derived.weekly.best)}
              theme={theme}
            />
          </View>
          <Text style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}>
            {getString('readingInsights.streaks.goalDaily', {
              current: daysLabel(derived.goalStreaks.daily.current),
              best: formatNumber(derived.goalStreaks.daily.best),
            })}
            {' · '}
            {getString('readingInsights.streaks.goalWeekly', {
              current: weeksLabel(derived.goalStreaks.weekly.current),
              best: formatNumber(derived.goalStreaks.weekly.best),
            })}
          </Text>
        </>
      ) : null}

      {activeSection === 'calendario' ? (
        <>
          <SectionTitle
            title={getString('readingInsights.calendar.title')}
            theme={theme}
          />
          <Text style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}>
            {getString('readingInsights.calendar.lastNDays', {
              days: HEATMAP_DIAS,
            })}
          </Text>
          <View style={styles.gridHeader}>
            {WEEKDAY_LABELS.map((weekdayLabel, index) => (
              <Text
                key={`${weekdayLabel}-${index}`}
                style={[styles.weekday, { color: theme.onSurfaceVariant }]}
              >
                {weekdayLabel}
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
                      accessibilityLabel={`${formatDate(
                        cell.day,
                      )}: ${formatDuration(cell.seconds)}`}
                      style={[
                        styles.cell,
                        {
                          backgroundColor: intensityColor(cell.seconds, theme),
                          borderColor:
                            cell.day === todayKey
                              ? theme.primary
                              : 'transparent',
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
            <Text
              style={[styles.legendText, { color: theme.onSurfaceVariant }]}
            >
              {getString('readingInsights.calendar.less')}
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
            <Text
              style={[styles.legendText, { color: theme.onSurfaceVariant }]}
            >
              {getString('readingInsights.calendar.more')}
            </Text>
          </View>
        </>
      ) : null}

      {activeSection === 'habitos' ? (
        <>
          <SectionTitle
            title={getString('readingInsights.habits.title')}
            theme={theme}
          />
          <View
            style={[styles.card, { backgroundColor: theme.surfaceVariant }]}
          >
            <Text
              style={[styles.chartTitle, { color: theme.onSurfaceVariant }]}
            >
              {getString('readingInsights.habits.timeByWeekday')}
            </Text>
            <View style={styles.barsRow}>
              {derived.habits.weekdaySeconds.map((seconds, index) => (
                <View
                  key={WEEKDAY_LABELS[index]}
                  style={styles.barColumn}
                  accessibilityLabel={`${
                    WEEKDAY_LABELS[index]
                  }: ${formatDuration(seconds)}`}
                >
                  <View
                    style={[
                      styles.bar,
                      {
                        backgroundColor:
                          seconds > 0 ? theme.primary : theme.outlineVariant,
                        height: Math.max(4, (seconds / maxHabitWeekday) * 56),
                      },
                    ]}
                  />
                  <Text
                    style={[styles.barLabel, { color: theme.onSurfaceVariant }]}
                  >
                    {WEEKDAY_LABELS[index]}
                  </Text>
                </View>
              ))}
            </View>
            <Text style={[styles.cardSub, { color: theme.onSurfaceVariant }]}>
              {getString('readingInsights.habits.readMostIn', {
                band: getString(
                  HABIT_BAND_KEYS[derived.habits.peakSixHourBand],
                ),
                from: derived.habits.peakTwoHourStart,
                to: derived.habits.peakTwoHourStart + 2,
              })}
            </Text>
            <Text style={[styles.cardSub, { color: theme.onSurfaceVariant }]}>
              {getString('readingInsights.habits.averagePerActiveDay', {
                value: formatDuration(
                  derived.habits.averageSecondsPerActiveDay,
                ),
              })}
              {' · '}
              {getString('readingInsights.habits.weekendShare', {
                percent: formatPercent(derived.habits.weekendPercent),
              })}
            </Text>
            <Text
              style={[
                styles.chartTitle,
                { color: theme.onSurfaceVariant, marginTop: 12 },
              ]}
            >
              {getString('readingInsights.habits.chaptersBy2hBand')}
            </Text>
            <View style={styles.barsRow}>
              {derived.habits.twoHourBandChapters.map((count, index) => (
                <View
                  key={index}
                  style={styles.barColumn}
                  accessibilityLabel={getString(
                    'readingInsights.habits.bandRange',
                    {
                      from: index * 2,
                      to: index * 2 + 2,
                      count,
                    },
                  )}
                >
                  <View
                    style={[
                      styles.bar,
                      {
                        backgroundColor:
                          count > 0 ? theme.primary : theme.outlineVariant,
                        height: Math.max(4, (count / maxTwoHourBand) * 40),
                      },
                    ]}
                  />
                </View>
              ))}
            </View>
          </View>
        </>
      ) : null}

      {activeSection === 'ano' ? (
        <>
          <View style={styles.yearHeaderRow}>
            <Pressable
              accessibilityLabel={getString(
                'readingInsights.year.previousYear',
              )}
              disabled={selectedYear <= derived.minYear}
              onPress={() => {
                setSelectedYear(year => year - 1);
                setSelectedMonth(null);
              }}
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
              accessibilityLabel={getString('readingInsights.year.nextYear')}
              disabled={selectedYear >= currentYear}
              onPress={() => {
                setSelectedYear(year => year + 1);
                setSelectedMonth(null);
              }}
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
              label={getString('readingInsights.year.timeInYear')}
              value={formatDuration(yearSummary.seconds)}
              theme={theme}
            />
            <StatCard
              label={getString('readingInsights.year.daysRead')}
              value={formatNumber(yearSummary.activeDays)}
              sublabel={getString('readingInsights.year.percentOfYearElapsed', {
                percent: formatPercent(yearDaysPercent),
              })}
              theme={theme}
            />
            <StatCard
              label={getString('readingInsights.hero.chapters')}
              value={formatNumber(yearSummary.chapters)}
              theme={theme}
            />
            <StatCard
              label={getString('readingInsights.year.novelsRead')}
              value={formatNumber(yearSummary.novels)}
              theme={theme}
            />
          </View>

          <Text style={[styles.chartTitle, { color: theme.onSurfaceVariant }]}>
            {getString('readingInsights.year.timeByMonths', {
              year: selectedYear,
            })}
          </Text>
          <View style={styles.barsRow}>
            {yearSummary.months.map(entry => {
              const monthDay = dayjs(
                new Date(selectedYear, entry.month - 1, 1),
              );
              return (
                <Pressable
                  key={entry.month}
                  style={styles.barColumn}
                  onPress={() => {
                    if (selectedMonth !== entry.month) {
                      setPeriodLoading(true);
                    }
                    setSelectedMonth(current =>
                      current === entry.month ? null : entry.month,
                    );
                  }}
                  accessibilityLabel={`${monthDay.format(
                    'MMMM',
                  )}: ${formatDuration(entry.seconds)}`}
                >
                  <Text
                    style={[styles.barValue, { color: theme.onSurfaceVariant }]}
                  >
                    {entry.seconds >= 3600
                      ? `${Math.round(entry.seconds / 3600)} h`
                      : ''}
                  </Text>
                  <View
                    style={[
                      styles.bar,
                      {
                        backgroundColor:
                          selectedMonth === entry.month
                            ? theme.primary
                            : entry.seconds > 0
                            ? Color(theme.primary).alpha(0.55).string()
                            : theme.outlineVariant,
                        height: Math.max(4, (entry.seconds / maxMonth) * 64),
                      },
                    ]}
                  />
                  <Text
                    style={[styles.barLabel, { color: theme.onSurfaceVariant }]}
                  >
                    {monthDay.format('MMMM').charAt(0).toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {selectedMonth !== null ? (
            <View>
              <Text
                style={[styles.subSectionTitle, { color: theme.onSurface }]}
              >
                {getString('readingInsights.month.booksInMonth', {
                  month: dayjs(
                    new Date(selectedYear, selectedMonth - 1, 1),
                  ).format('MMMM'),
                  year: selectedYear,
                })}
              </Text>
              {periodLoading ? (
                <Text
                  style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}
                >
                  {getString('common.loading')}
                </Text>
              ) : periodNovels.length ? (
                periodNovels.map(novel => (
                  <PeriodNovelRow
                    key={novel.id}
                    novel={novel}
                    theme={theme}
                    onPress={() => openNovel(novel)}
                  />
                ))
              ) : (
                <Text
                  style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}
                >
                  {getString('readingInsights.month.noChapters')}
                </Text>
              )}
            </View>
          ) : null}

          <Pressable
            onPress={() => {
              if (!showShelf) {
                setShelfLoading(true);
              }
              setShowShelf(value => !value);
            }}
            style={[
              styles.shelfToggle,
              {
                backgroundColor: showShelf
                  ? Color(theme.primary).alpha(0.16).string()
                  : theme.surfaceVariant,
                borderColor: showShelf ? theme.primary : theme.outlineVariant,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="bookshelf"
              size={20}
              color={showShelf ? theme.primary : theme.onSurfaceVariant}
            />
            <Text
              style={[
                styles.shelfToggleText,
                { color: showShelf ? theme.primary : theme.onSurfaceVariant },
              ]}
            >
              {showShelf
                ? getString('readingInsights.shelf.hide')
                : getString('readingInsights.shelf.show', {
                    year: selectedYear,
                  })}
            </Text>
          </Pressable>

          {showShelf ? (
            <View style={styles.shelfGrid}>
              {shelfLoading ? (
                <Text
                  style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}
                >
                  {getString('common.loading')}
                </Text>
              ) : shelfNovels.length ? (
                shelfNovels.map(novel => (
                  <Pressable
                    key={novel.id}
                    style={styles.shelfItem}
                    onPress={() => openNovel(novel)}
                    accessibilityLabel={novel.name}
                  >
                    <NovelCoverImage
                      uri={novel.cover}
                      theme={theme}
                      iconSize={26}
                      style={styles.shelfCover}
                    />
                    <Text
                      style={[styles.shelfName, { color: theme.onSurface }]}
                      numberOfLines={2}
                    >
                      {novel.name}
                    </Text>
                    <Text
                      style={[styles.shelfSub, { color: theme.outline }]}
                      numberOfLines={1}
                    >
                      {novel.author?.trim() ||
                        getString('readingInsights.unknownAuthor')}
                    </Text>
                  </Pressable>
                ))
              ) : (
                <Text
                  style={[styles.sectionSub, { color: theme.onSurfaceVariant }]}
                >
                  {getString('readingInsights.shelf.noReading', {
                    year: selectedYear,
                  })}
                </Text>
              )}
            </View>
          ) : null}

          <SectionTitle
            title={getString('readingInsights.annualGoal.title')}
            theme={theme}
          />
          <View
            style={[styles.card, { backgroundColor: theme.surfaceVariant }]}
          >
            <Text style={[styles.cardTitle, { color: theme.onSurface }]}>
              {getString('readingInsights.annualGoal.progress', {
                done: formatNumber(data.completedThisYear),
                goal: formatNumber(goals.yearlyNovels),
                year: currentYear,
              })}
            </Text>
            <Text style={[styles.cardSub, { color: theme.onSurfaceVariant }]}>
              {getString('readingInsights.annualGoal.percentOfGoal', {
                percent: formatPercent(
                  Math.round(Math.min(1, yearlyProgress) * 100),
                ),
              })}
              {data.completedThisYear < goals.yearlyNovels
                ? getString('readingInsights.annualGoal.missing', {
                    count: goals.yearlyNovels - data.completedThisYear,
                  })
                : getString('readingInsights.annualGoal.goalReached')}
            </Text>
            <Text style={[styles.cardSub, { color: theme.onSurfaceVariant }]}>
              {annualPace.onTrack
                ? getString('readingInsights.annualGoal.aheadOfExpected', {
                    expected: annualPace.expected,
                  })
                : getString('readingInsights.annualGoal.expectedByNow', {
                    expected: annualPace.expected,
                  })}
            </Text>
            <View style={styles.cardSpacer} />
            <ProgressBar progress={yearlyProgress} theme={theme} />
            <GoalStepper
              label={getString('readingInsights.annualGoal.perYearGoal')}
              valueLabel={getString('readingInsights.annualGoal.novelsCount', {
                count: goals.yearlyNovels,
              })}
              onMinus={() =>
                updateGoals({ yearlyNovels: goals.yearlyNovels - 1 })
              }
              onPlus={() =>
                updateGoals({ yearlyNovels: goals.yearlyNovels + 1 })
              }
              theme={theme}
            />
          </View>

          <SectionTitle
            title={getString('readingInsights.records.title')}
            theme={theme}
          />
          <View
            style={[styles.card, { backgroundColor: theme.surfaceVariant }]}
          >
            <RecordRow
              icon="timer-outline"
              label={getString('readingInsights.records.mostTimeDay')}
              value={
                derived.records.bestDay
                  ? formatDuration(derived.records.bestDay.seconds)
                  : '—'
              }
              sublabel={
                derived.records.bestDay
                  ? formatDate(derived.records.bestDay.day)
                  : undefined
              }
              theme={theme}
            />
            <RecordRow
              icon="book-open-page-variant-outline"
              label={getString('readingInsights.records.mostChaptersDay')}
              value={
                derived.records.mostChaptersDay
                  ? formatNumber(derived.records.mostChaptersDay.chapters)
                  : '—'
              }
              sublabel={
                derived.records.mostChaptersDay
                  ? formatDate(derived.records.mostChaptersDay.day)
                  : undefined
              }
              theme={theme}
            />
            <RecordRow
              icon="fire"
              label={getString('readingInsights.streaks.bestDaily')}
              value={daysLabel(derived.streakRange.days)}
              sublabel={
                derived.streakRange.start && derived.streakRange.end
                  ? `${formatDate(derived.streakRange.start)} – ${formatDate(
                      derived.streakRange.end,
                    )}`
                  : undefined
              }
              theme={theme}
            />
            <RecordRow
              icon="flag-outline"
              label={getString('readingInsights.records.lastMilestone')}
              value={
                derived.records.lastMilestone
                  ? `${derived.records.lastMilestone.hours} h`
                  : '—'
              }
              sublabel={
                derived.records.lastMilestone
                  ? formatDate(derived.records.lastMilestone.date)
                  : getString('readingInsights.records.firstHourNotReached')
              }
              theme={theme}
            />
            <RecordRow
              icon="flag-checkered"
              label={getString('readingInsights.records.nextMilestone')}
              value={
                derived.records.nextMilestoneHours
                  ? `${derived.records.nextMilestoneHours} h`
                  : getString('readingInsights.records.allReached')
              }
              sublabel={
                derived.records.secondsToNextMilestone !== undefined
                  ? getString('readingInsights.records.stillToGo', {
                      time: formatDuration(
                        derived.records.secondsToNextMilestone,
                      ),
                    })
                  : undefined
              }
              theme={theme}
            />
            <RecordRow
              icon="clock-outline"
              label={getString('readingInsights.records.totalTime')}
              value={formatDuration(derived.totalSeconds)}
              sublabel={getString('readingInsights.records.daysWithReading', {
                count: data.allDays.length,
              })}
              theme={theme}
            />
          </View>
        </>
      ) : null}

      {activeSection === 'logros' ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>
              {getString('readingInsights.achievementsSection.title')}
            </Text>
            <Text style={[styles.sectionMeta, { color: theme.primary }]}>
              {unlockedCount}/{derived.achievements.length}
              {newAchievementIds.size > 0
                ? getString('readingInsights.achievementsSection.newCount', {
                    count: newAchievementIds.size,
                  })
                : ''}
            </Text>
          </View>
          {newAchievementIds.size > 0 ? (
            <Pressable
              onPress={() =>
                setSeenAchievements(
                  markAchievementsSeen([...newAchievementIds]),
                )
              }
              style={[
                styles.filterChip,
                {
                  backgroundColor: Color(theme.primary).alpha(0.16).string(),
                  borderColor: theme.primary,
                  alignSelf: 'flex-start',
                  marginBottom: 12,
                },
              ]}
            >
              <Text style={[styles.filterChipText, { color: theme.primary }]}>
                {getString('readingInsights.achievementsSection.markAsSeen')}
              </Text>
            </Pressable>
          ) : null}
          <View style={styles.filters}>
            {ACHIEVEMENT_FILTERS.map(option => {
              const active = filter === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setFilter(option.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active
                        ? Color(theme.primary).alpha(0.16).string()
                        : theme.surfaceVariant,
                      borderColor: active
                        ? theme.primary
                        : theme.outlineVariant,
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
                    {getString(option.labelKey)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView excludeTop excludeBottom>
      {showBackButton ? (
        <Appbar
          title={getString('readingInsights.title')}
          handleGoBack={navigation.goBack}
          theme={theme}
        />
      ) : null}
      <View style={styles.sectionTabs}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sectionTabsContent}
        >
          {SECTION_TABS.map(tab => {
            const active = activeSection === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => {
                  setActiveSection(tab.id);
                  listRef.current?.scrollToOffset({
                    offset: 0,
                    animated: false,
                  });
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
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
                    { color: active ? theme.primary : theme.onSurfaceVariant },
                  ]}
                >
                  {getString(tab.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <FlatList
        ref={listRef}
        data={activeSection === 'logros' ? filteredAchievements : []}
        renderItem={({ item }) => (
          <AchievementRow
            achievement={item}
            isNew={newAchievementIds.has(item.id)}
            theme={theme}
          />
        )}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={listHeader}
        ListFooterComponent={
          <Text style={[styles.note, { color: theme.outline }]}>
            {getString('readingInsights.footerNote')}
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
    height: 96,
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
    height: 16,
    marginTop: 6,
    overflow: 'hidden',
    textAlign: 'center',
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
    width: 44,
    height: 44,
    borderRadius: 22,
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
    width: 44,
    height: 44,
    borderRadius: 22,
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
    minHeight: 44,
    justifyContent: 'center',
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
  toggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  toggleChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
    minHeight: 44,
    justifyContent: 'center',
  },
  toggleChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  sectionTabs: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  sectionTabsContent: {
    gap: 8,
    paddingRight: 4,
  },
  subSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 8,
  },
  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  periodCover: {
    width: 42,
    height: 60,
    borderRadius: 6,
  },
  periodText: {
    flex: 1,
  },
  periodName: {
    fontSize: 14,
    fontWeight: '600',
  },
  periodSub: {
    fontSize: 12,
    marginTop: 2,
  },
  shelfToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 16,
    alignSelf: 'flex-start',
    minHeight: 44,
  },
  shelfToggleText: {
    fontSize: 13,
    fontWeight: '600',
  },
  shelfGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 20,
  },
  shelfItem: {
    width: '30%',
  },
  shelfCover: {
    width: '100%',
    height: 132,
    borderRadius: 8,
  },
  shelfName: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  shelfSub: {
    fontSize: 10,
  },
  currentBookCard: {
    flexDirection: 'row',
    gap: 14,
    borderRadius: 18,
    padding: 14,
    marginBottom: 20,
  },
  currentBookCover: {
    width: 64,
    height: 92,
    borderRadius: 8,
  },
  currentBookText: {
    flex: 1,
  },
});
