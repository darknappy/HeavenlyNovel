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
  getCultivationStatsFromDb,
  type CultivationDbStats,
} from '@database/queries/CultivationQueries';
import {
  getCultivationProgress,
  getDailyMissions,
  type CultivationAchievement,
  type CultivationAchievementCategory,
  type CultivationMission,
} from '@services/cultivation';
import {
  claimDailyMissionReward,
  getDailyMissionState,
  type DailyMissionState,
} from '@services/cultivation/dailyMissions';
import type { MaterialDesignIconName } from '@type/icon';
import type { ThemeColors } from '@theme/types';

const DEFAULT_STATS: CultivationDbStats = {
  chaptersRead: 0,
  completedNovels: 0,
  minutesRead: 0,
  currentStreak: 0,
  bestStreak: 0,
  todayChapters: 0,
  todayMinutes: 0,
};

type AchievementFilter = 'all' | CultivationAchievementCategory;

const ACHIEVEMENT_FILTERS: {
  id: AchievementFilter;
  label: string;
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'chapters', label: 'Capítulos' },
  { id: 'minutes', label: 'Minutos' },
  { id: 'novels', label: 'Novelas' },
  { id: 'streak', label: 'Racha' },
  { id: 'level', label: 'Nivel' },
];

const formatNumber = (value: number): string => value.toLocaleString('es-ES');

const StatCard = ({
  icon,
  label,
  value,
  theme,
}: {
  icon: MaterialDesignIconName;
  label: string;
  value: string;
  theme: ThemeColors;
}) => (
  <View
    style={[
      styles.statCard,
      {
        backgroundColor: theme.surfaceVariant,
        borderColor: Color(theme.primary).alpha(0.12).string(),
      },
    ]}
  >
    <MaterialCommunityIcons name={icon} size={22} color={theme.primary} />
    <Text style={[styles.statValue, { color: theme.onSurface }]}>{value}</Text>
    <Text style={[styles.statLabel, { color: theme.onSurfaceVariant }]}>
      {label}
    </Text>
  </View>
);

const AchievementRow = ({
  achievement,
  theme,
}: {
  achievement: CultivationAchievement;
  theme: ThemeColors;
}) => {
  const progress = achievement.current / achievement.target;

  return (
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
            {formatNumber(achievement.current)}/
            {formatNumber(achievement.target)}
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
                width: `${Math.min(1, progress) * 100}%`,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
};

const MissionRow = ({
  mission,
  claimed,
  theme,
  onClaim,
}: {
  mission: CultivationMission;
  claimed: boolean;
  theme: ThemeColors;
  onClaim: (mission: CultivationMission) => void;
}) => (
  <View
    style={[
      styles.achievement,
      {
        borderColor: mission.completed
          ? Color(theme.primary).alpha(0.45).string()
          : theme.outlineVariant,
      },
    ]}
  >
    <View style={styles.achievementText}>
      <View style={styles.achievementTitleRow}>
        <Text style={[styles.achievementTitle, { color: theme.onSurface }]}>
          {mission.title}
        </Text>
        <Text style={[styles.achievementCount, { color: theme.outline }]}>
          {mission.current}/{mission.target}
        </Text>
      </View>
      <Text style={[styles.achievementDescription, { color: theme.outline }]}>
        {mission.description}
      </Text>
      <View style={styles.missionFooter}>
        <Text style={[styles.missionReward, { color: theme.primary }]}>
          +{formatNumber(mission.rewardXp)} Qi
        </Text>
        {mission.completed ? (
          <Pressable
            disabled={claimed}
            onPress={() => onClaim(mission)}
            style={[
              styles.claimButton,
              {
                backgroundColor: claimed ? theme.surfaceVariant : theme.primary,
              },
            ]}
          >
            <Text
              style={[
                styles.claimButtonText,
                { color: claimed ? theme.outline : theme.onPrimary },
              ]}
            >
              {claimed ? 'Reclamado' : 'Reclamar'}
            </Text>
          </Pressable>
        ) : null}
      </View>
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
              backgroundColor: mission.completed
                ? theme.primary
                : theme.outline,
              width: `${Math.min(1, mission.current / mission.target) * 100}%`,
            },
          ]}
        />
      </View>
    </View>
  </View>
);

const CultivationScreen = ({
  showBackButton = true,
}: {
  showBackButton?: boolean;
}) => {
  const theme = useTheme();
  const navigation = useNavigation();
  const [stats, setStats] = useState<CultivationDbStats>(DEFAULT_STATS);
  const [missionState, setMissionState] =
    useState<DailyMissionState>(getDailyMissionState);
  const [filter, setFilter] = useState<AchievementFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>();

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      setStats(await getCultivationStatsFromDb());
      setMissionState(getDailyMissionState());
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
        const next = await getCultivationStatsFromDb();
        if (!cancelled) {
          setStats(next);
          setMissionState(getDailyMissionState());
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

  const progress = useMemo(
    () => getCultivationProgress({ ...stats, bonusXp: missionState.bonusXp }),
    [stats, missionState.bonusXp],
  );
  const missions = useMemo(
    () => getDailyMissions(stats.todayChapters, stats.todayMinutes),
    [stats.todayChapters, stats.todayMinutes],
  );
  const totalUnlocked = progress.achievements.filter(
    achievement => achievement.unlocked,
  ).length;
  const filteredAchievements = useMemo(
    () =>
      filter === 'all'
        ? progress.achievements
        : progress.achievements.filter(
            achievement => achievement.category === filter,
          ),
    [filter, progress.achievements],
  );

  const handleClaim = useCallback((mission: CultivationMission) => {
    setMissionState(claimDailyMissionReward(mission));
  }, []);

  if (loading) {
    return <LoadingScreenV2 theme={theme} />;
  }

  if (error) {
    return (
      <SafeAreaView excludeBottom>
        <Appbar
          title="Mi cultivo"
          handleGoBack={showBackButton ? navigation.goBack : undefined}
          theme={theme}
        />
        <ErrorScreenV2
          error={error}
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

  const listHeader = (
    <View>
      <View
        style={[
          styles.hero,
          {
            backgroundColor: theme.surfaceVariant,
            borderColor: Color(theme.primary).alpha(0.35).string(),
          },
        ]}
      >
        <Text style={[styles.overline, { color: theme.primary }]}>
          CULTIVO EN ESTE DISPOSITIVO
        </Text>
        <View style={styles.heroRow}>
          <View
            style={[
              styles.levelBadge,
              {
                borderColor: theme.primary,
                backgroundColor: Color(theme.primary).alpha(0.1).string(),
              },
            ]}
          >
            <Text style={[styles.levelNumber, { color: theme.primary }]}>
              {progress.level}
            </Text>
            <Text style={[styles.levelCaption, { color: theme.primary }]}>
              NIVEL
            </Text>
          </View>
          <View style={styles.heroText}>
            <Text style={[styles.realm, { color: theme.onSurface }]}>
              {progress.realm.name}
            </Text>
            <Text
              style={[
                styles.realmDescription,
                { color: theme.onSurfaceVariant },
              ]}
            >
              {progress.realm.description}
            </Text>
          </View>
        </View>

        <View style={styles.progressLabels}>
          <Text
            style={[styles.progressText, { color: theme.onSurfaceVariant }]}
          >
            {formatNumber(progress.xpIntoLevel)} /{' '}
            {formatNumber(progress.xpForNextLevel)} XP
          </Text>
          <Text style={[styles.progressText, { color: theme.primary }]}>
            {formatNumber(progress.xp)} Qi total
          </Text>
        </View>
        <View style={[styles.progressBar, { backgroundColor: theme.surface }]}>
          <View
            style={[
              styles.progressFill,
              {
                backgroundColor: theme.primary,
                width: `${progress.progress * 100}%`,
              },
            ]}
          />
        </View>

        {progress.isMaxLevel ? (
          <Text style={[styles.nextRealm, { color: theme.primary }]}>
            Has alcanzado el nivel máximo. El cielo ya no tiene límites.
          </Text>
        ) : (
          <Text style={[styles.nextRealm, { color: theme.outline }]}>
            Próximo reino: {progress.nextRealm?.name ?? 'desconocido'} · nivel{' '}
            {progress.level + 1}
          </Text>
        )}
      </View>

      <View style={styles.statsGrid}>
        <StatCard
          icon="book-open-variant"
          label="Capítulos"
          value={formatNumber(stats.chaptersRead)}
          theme={theme}
        />
        <StatCard
          icon="clock-outline"
          label="Minutos"
          value={formatNumber(stats.minutesRead)}
          theme={theme}
        />
        <StatCard
          icon="check-decagram-outline"
          label="Novelas"
          value={formatNumber(stats.completedNovels)}
          theme={theme}
        />
        <StatCard
          icon="fire"
          label="Racha"
          value={`${stats.currentStreak} días`}
          theme={theme}
        />
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>
          Misiones diarias
        </Text>
      </View>
      <View style={styles.achievements}>
        {missions.map(mission => (
          <MissionRow
            key={mission.id}
            mission={mission}
            claimed={missionState.claimed.includes(mission.id)}
            theme={theme}
            onClaim={handleClaim}
          />
        ))}
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>
          Logros
        </Text>
        <Text style={[styles.sectionMeta, { color: theme.primary }]}>
          {totalUnlocked}/{progress.achievements.length}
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
                  { color: active ? theme.primary : theme.onSurfaceVariant },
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
        title="Mi cultivo"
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
            El cultivo se calcula con los capítulos leídos, los minutos de
            lectura, las novelas completadas y el Qi reclamado en las misiones
            diarias. Todo se guarda localmente en este dispositivo y no se envía
            a ningún servidor.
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

export default CultivationScreen;

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  hero: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    marginBottom: 16,
  },
  overline: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 16,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  levelBadge: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  levelNumber: {
    fontSize: 30,
    fontWeight: '800',
    lineHeight: 34,
  },
  levelCaption: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  heroText: {
    flex: 1,
  },
  realm: {
    fontSize: 23,
    fontWeight: '700',
    marginBottom: 6,
  },
  realmDescription: {
    fontSize: 13,
    lineHeight: 19,
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 8,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '600',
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
  nextRealm: {
    fontSize: 12,
    marginTop: 12,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  statCard: {
    width: '48%',
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '700',
    marginTop: 10,
  },
  statLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: 12,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
  },
  sectionMeta: {
    fontSize: 13,
    fontWeight: '700',
  },
  achievements: {
    gap: 10,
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
  missionFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  missionReward: {
    fontSize: 12,
    fontWeight: '700',
  },
  claimButton: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  claimButtonText: {
    fontSize: 11,
    fontWeight: '700',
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
