export interface CultivationStats {
  chaptersRead: number;
  completedNovels: number;
  minutesRead: number;
  currentStreak: number;
  bestStreak: number;
}

export interface CultivationRealm {
  name: string;
  description: string;
  minLevel: number;
  maxLevel: number;
}

export interface CultivationAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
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
    title: 'Lectura diaria',
    description: 'Lee 5 capítulos hoy.',
    current: Math.min(todayChapters, 5),
    target: 5,
    rewardXp: 5 * 120,
    completed: todayChapters >= 5,
  },
  {
    id: 'daily-minutes',
    title: 'Meditación',
    description: 'Lee durante 20 minutos hoy.',
    current: Math.min(todayMinutes, 20),
    target: 20,
    rewardXp: 20 * 4,
    completed: todayMinutes >= 20,
  },
  {
    id: 'daily-streak',
    title: 'Constancia',
    description: 'Mantén tu racha de lectura.',
    current: todayChapters > 0 ? 1 : 0,
    target: 1,
    rewardXp: 50,
    completed: todayChapters > 0,
  },
];
export const XP_PER_CHAPTER = 120;
export const XP_PER_MINUTE = 4;
export const XP_PER_COMPLETED_NOVEL = 600;

/**
 * Qi needed to leave `level` and reach the next one.
 *
 * The cost grows with the square of the level. Together with the 40-chapter
 * daily cap this puts the maximum around 7.5M Qi, which is roughly three years
 * for someone reading 100-200 chapters a day: the capped chapters provide
 * 4,800 Qi/day, reading time adds 1,200-2,400 and completed novels top it off.
 * Short and 3000+ chapter serials land within a few months of each other.
 */
export const xpForLevel = (level: number): number => 1000 + 28 * level * level;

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
  stats.completedNovels * XP_PER_COMPLETED_NOVEL;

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

export const getAchievements = (
  stats: CultivationStats,
): CultivationAchievement[] => {
  const definitions = [
    {
      id: 'first-chapter',
      title: 'Primer paso',
      description: 'Lee tu primer capítulo.',
      icon: 'book-open-page-variant-outline',
      current: stats.chaptersRead,
      target: 1,
    },
    {
      id: 'twenty-five-chapters',
      title: 'Camino del lector',
      description: 'Lee 25 capítulos.',
      icon: 'bookmark-multiple-outline',
      current: stats.chaptersRead,
      target: 25,
    },
    {
      id: 'hundred-chapters',
      title: 'Cien pergaminos',
      description: 'Lee 100 capítulos.',
      icon: 'bookshelf',
      current: stats.chaptersRead,
      target: 100,
    },
    {
      id: 'first-novel',
      title: 'Obra completada',
      description: 'Termina una novela.',
      icon: 'trophy-outline',
      current: stats.completedNovels,
      target: 1,
    },
    {
      id: 'five-novels',
      title: 'Bibliotecario celestial',
      description: 'Termina 5 novelas.',
      icon: 'library-shelves',
      current: stats.completedNovels,
      target: 5,
    },
    {
      id: 'ten-hours',
      title: 'Meditación profunda',
      description: 'Acumula 600 minutos de lectura.',
      icon: 'timer-sand',
      current: stats.minutesRead,
      target: 600,
    },
    {
      id: 'seven-day-streak',
      title: 'Ritmo constante',
      description: 'Lee durante 7 días seguidos.',
      icon: 'fire',
      current: stats.bestStreak,
      target: 7,
    },
    {
      id: 'thirty-day-streak',
      title: 'Voluntad de hierro',
      description: 'Lee durante 30 días seguidos.',
      icon: 'meditation',
      current: stats.bestStreak,
      target: 30,
    },
  ];

  return definitions.map(({ current, target, ...achievement }) => ({
    ...achievement,
    current: Math.min(current, target),
    target,
    unlocked: current >= target,
  }));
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
