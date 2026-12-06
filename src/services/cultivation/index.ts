export interface CultivationStats {
  chaptersRead: number;
  completedNovels: number;
  minutesRead: number;
  currentStreak: number;
  bestStreak: number;
  bonusXp?: number;
}

export interface CultivationRealm {
  name: string;
  description: string;
  minLevel: number;
  maxLevel: number;
}

export type CultivationAchievementCategory =
  | 'chapters'
  | 'minutes'
  | 'novels'
  | 'streak'
  | 'level';

export interface CultivationAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: CultivationAchievementCategory;
  current: number;
  target: number;
  unlocked: boolean;
}

export interface CultivationProgress {
  xp: number;
  level: number;
  realm: CultivationRealm;
  nextRealm: CultivationRealm | undefined;
  xpIntoLevel: number;
  xpForNextLevel: number;
  progress: number;
  isMaxLevel: boolean;
  achievements: CultivationAchievement[];
}

export const MAX_LEVEL = 93;
export const DAILY_CHAPTER_XP_CAP = 40;
export const XP_PER_CHAPTER = 120;
export const XP_PER_MINUTE = 4;
export const XP_PER_COMPLETED_NOVEL = 600;

export const DAILY_CHAPTER_TARGET = 10;
export const DAILY_MINUTE_TARGET = 30;
export const DAILY_STREAK_TARGET = 1;

export interface CultivationMission {
  id: string;
  title: string;
  description: string;
  current: number;
  target: number;
  rewardXp: number;
  completed: boolean;
}

export const getDailyMissions = (
  todayChapters: number,
  todayMinutes: number,
): CultivationMission[] => [
  {
    id: 'daily-chapters',
    title: 'Refinar el Qi',
    description: `Lee ${DAILY_CHAPTER_TARGET} capítulos hoy para estabilizar tu núcleo.`,
    current: Math.min(todayChapters, DAILY_CHAPTER_TARGET),
    target: DAILY_CHAPTER_TARGET,
    rewardXp: DAILY_CHAPTER_TARGET * XP_PER_CHAPTER,
    completed: todayChapters >= DAILY_CHAPTER_TARGET,
  },
  {
    id: 'daily-minutes',
    title: 'Meditación del alba',
    description: `Acumula ${DAILY_MINUTE_TARGET} minutos de lectura consciente.`,
    current: Math.min(todayMinutes, DAILY_MINUTE_TARGET),
    target: DAILY_MINUTE_TARGET,
    rewardXp: DAILY_MINUTE_TARGET * XP_PER_MINUTE,
    completed: todayMinutes >= DAILY_MINUTE_TARGET,
  },
  {
    id: 'daily-streak',
    title: 'Sellar la constancia',
    description: 'Lee al menos un capítulo y mantén viva tu racha.',
    current: todayChapters > 0 ? DAILY_STREAK_TARGET : 0,
    target: DAILY_STREAK_TARGET,
    rewardXp: DAILY_STREAK_TARGET * XP_PER_CHAPTER,
    completed: todayChapters >= DAILY_STREAK_TARGET,
  },
];

/**
 * Qi needed to leave `level` and reach the next one.
 *
 * The quadratic term carries the long climb and the linear term keeps early
 * levels from being too cheap. Including the daily missions the maximum lands
 * around 9.78M Qi: roughly three years for someone reading 100-200 chapters a
 * day, while short and 3000+ chapter serials stay within a few months of each
 * other.
 */
export const xpForLevel = (level: number): number =>
  1000 + 36 * level * level + 45 * level;

/** Qi accumulated from level 1 up to the start of `level`. */
export const totalXpForLevel = (level: number): number => {
  let total = 0;
  for (let current = 1; current < level; current++) {
    total += xpForLevel(current);
  }
  return total;
};

export const CULTIVATION_REALMS: CultivationRealm[] = [
  {
    name: 'Alma Naciente',
    description: 'El Qi despierta con la primera página.',
    minLevel: 1,
    maxLevel: 9,
  },
  {
    name: 'Fundamento del Qi',
    description: 'La respiración se vuelve lectura y la lectura, respiración.',
    minLevel: 10,
    maxLevel: 19,
  },
  {
    name: 'Condensación del Núcleo',
    description: 'Cada capítulo compacta tu energía en un núcleo estable.',
    minLevel: 20,
    maxLevel: 29,
  },
  {
    name: 'Formación del Alma',
    description: 'Las historias empiezan a dejar huella en tu espíritu.',
    minLevel: 30,
    maxLevel: 39,
  },
  {
    name: 'Núcleo Dorado',
    description: 'Tu constancia brilla con luz propia.',
    minLevel: 40,
    maxLevel: 49,
  },
  {
    name: 'Mar de la Conciencia',
    description: 'Nadas entre mundos sin perder el hilo de la trama.',
    minLevel: 50,
    maxLevel: 59,
  },
  {
    name: 'Cuerpo Inmortal',
    description: 'Ni el sueño ni la batería detienen una buena lectura.',
    minLevel: 60,
    maxLevel: 69,
  },
  {
    name: 'Semi-Inmortal',
    description: 'Has leído tanto que los finales ya no te sorprenden.',
    minLevel: 70,
    maxLevel: 79,
  },
  {
    name: 'Inmortal Verdadero',
    description: 'Tu biblioteca es un reino propio.',
    minLevel: 80,
    maxLevel: 89,
  },
  {
    name: 'Gran Ascensión',
    description: 'El límite del cielo es el próximo capítulo.',
    minLevel: 90,
    maxLevel: MAX_LEVEL,
  },
];

export const calculateXp = (stats: CultivationStats): number =>
  stats.chaptersRead * XP_PER_CHAPTER +
  stats.minutesRead * XP_PER_MINUTE +
  stats.completedNovels * XP_PER_COMPLETED_NOVEL +
  (stats.bonusXp ?? 0);

export const levelFromXp = (xp: number): number => {
  if (!Number.isFinite(xp) || xp <= 0) {
    return 1;
  }
  let level = 1;
  let remaining = xp;
  while (level < MAX_LEVEL && remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level);
    level += 1;
  }
  return level;
};

export const getRealmForLevel = (level: number): CultivationRealm =>
  CULTIVATION_REALMS.find(
    realm => level >= realm.minLevel && level <= realm.maxLevel,
  ) ?? CULTIVATION_REALMS[CULTIVATION_REALMS.length - 1];

const buildTargets = (values: number[]): number[] => {
  const seen = new Set<number>();
  return values.filter(value => {
    if (!Number.isInteger(value) || value <= 0 || seen.has(value)) {
      return false;
    }
    seen.add(value);
    return true;
  });
};

const range = (start: number, end: number, step: number): number[] => {
  const values: number[] = [];
  for (let value = start; value <= end; value += step) {
    values.push(value);
  }
  return values;
};

// 560 milestones are generated from these five tracks. The thresholds grow
// slowly at first and then in wider steps so a new achievement is always
// within reach without flooding the early game with unlocks.
const CHAPTER_TARGETS = buildTargets([
  ...range(1, 10, 1),
  ...range(15, 100, 10),
  100,
  ...range(125, 500, 25),
  ...range(600, 1000, 100),
  ...range(1250, 10000, 250),
  ...range(11000, 50000, 1000),
]);

const MINUTE_TARGETS = buildTargets([
  ...range(5, 60, 5),
  ...range(75, 300, 15),
  ...range(330, 600, 30),
  ...range(660, 1800, 60),
  ...range(1900, 5000, 100),
  ...range(5250, 10000, 250),
  ...range(11000, 15000, 500),
]);

const NOVEL_TARGETS = range(1, 116, 1);
const STREAK_TARGETS = range(1, 116, 1);
const LEVEL_TARGETS = range(1, MAX_LEVEL, 1);

export const getAchievements = (
  stats: CultivationStats,
): CultivationAchievement[] => {
  const level = levelFromXp(calculateXp(stats));
  const groups: {
    category: CultivationAchievementCategory;
    title: string;
    suffix: string;
    icon: string;
    current: number;
    targets: number[];
    description: (target: number) => string;
  }[] = [
    {
      category: 'chapters',
      title: 'Pergamino del Qi',
      suffix: 'Tomo',
      icon: 'book-open-page-variant-outline',
      current: stats.chaptersRead,
      targets: CHAPTER_TARGETS,
      description: target =>
        `Lee ${target} capítulos para refinar tu Qi y avanzar por los pergaminos.`,
    },
    {
      category: 'minutes',
      title: 'Meditación del alba',
      suffix: 'Nivel',
      icon: 'timer-sand',
      current: stats.minutesRead,
      targets: MINUTE_TARGETS,
      description: target =>
        `Acumula ${target} minutos de lectura consciente para templar tu espíritu.`,
    },
    {
      category: 'novels',
      title: 'Crónica sellada',
      suffix: 'Tomo',
      icon: 'bookshelf',
      current: stats.completedNovels,
      targets: NOVEL_TARGETS,
      description: target =>
        `Completa ${target} novelas para expandir tu biblioteca espiritual.`,
    },
    {
      category: 'streak',
      title: 'Voluntad celestial',
      suffix: 'Nivel',
      icon: 'fire',
      current: stats.bestStreak,
      targets: STREAK_TARGETS,
      description: target =>
        `Mantén una racha de ${target} días de cultivo sin romper la armonía.`,
    },
    {
      category: 'level',
      title: 'Reino del cultivo',
      suffix: 'Nivel',
      icon: 'meditation',
      current: level,
      targets: LEVEL_TARGETS,
      description: target =>
        `Alcanza el nivel ${target} de cultivo y asciende de reino.`,
    },
  ];

  return groups.flatMap(group =>
    group.targets.map(target => ({
      id: `${group.category}-${target}`,
      title: `${group.title} · ${group.suffix} ${target}`,
      description: group.description(target),
      icon: group.icon,
      category: group.category,
      current: Math.min(group.current, target),
      target,
      unlocked: group.current >= target,
    })),
  );
};

export const getCultivationProgress = (
  stats: CultivationStats,
): CultivationProgress => {
  const xp = calculateXp(stats);
  const level = levelFromXp(xp);
  const realm = getRealmForLevel(level);
  const nextRealm = CULTIVATION_REALMS.find(
    candidate => candidate.minLevel > realm.maxLevel,
  );
  const isMaxLevel = level >= MAX_LEVEL;
  const xpForNextLevel = xpForLevel(level);
  const xpIntoLevel = isMaxLevel
    ? xpForNextLevel
    : Math.max(0, xp - totalXpForLevel(level));

  return {
    xp,
    level,
    realm,
    nextRealm,
    xpIntoLevel,
    xpForNextLevel,
    progress: isMaxLevel ? 1 : Math.min(1, xpIntoLevel / xpForNextLevel),
    isMaxLevel,
    achievements: getAchievements(stats),
  };
};
