import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

export interface ReadingDayInput {
  day: string;
  seconds: number;
}

export interface ChaptersDayInput {
  day: string;
  chapters: number;
}

const MS_PER_DAY = 86_400_000;

/** Day number for a `YYYY-MM-DD` key, computed in UTC so the local timezone never shifts the date. */
const dayNumber = (day: string): number => {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / MS_PER_DAY;
};

const dayKeyFromNumber = (value: number): string => {
  const date = new Date(value * MS_PER_DAY);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** 0 = Monday .. 6 = Sunday for a day number. */
const weekdayMon0 = (value: number): number => {
  const sunday0 = new Date(value * MS_PER_DAY).getUTCDay();
  return (sunday0 + 6) % 7;
};

const weekStartOf = (value: number): number => value - weekdayMon0(value);

const activeDaysSorted = (days: ReadingDayInput[]): ReadingDayInput[] =>
  days
    .filter(day => day.seconds > 0)
    .sort((a, b) => dayNumber(a.day) - dayNumber(b.day));

export interface MonthSummary {
  month: number;
  seconds: number;
  activeDays: number;
  chapters: number;
}

export interface YearSummary {
  year: number;
  seconds: number;
  activeDays: number;
  chapters: number;
  novels: number;
  months: MonthSummary[];
}

export const summarizeYear = (
  days: ReadingDayInput[],
  chaptersByDay: ChaptersDayInput[],
  novelsByYear: { year: number; novels: number }[],
  year: number,
): YearSummary => {
  const months: MonthSummary[] = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    seconds: 0,
    activeDays: 0,
    chapters: 0,
  }));

  let seconds = 0;
  let activeDays = 0;
  for (const day of days) {
    if (!day.day.startsWith(`${year}-`) || day.seconds <= 0) {
      continue;
    }
    const month = Number(day.day.slice(5, 7));
    seconds += day.seconds;
    activeDays += 1;
    months[month - 1].seconds += day.seconds;
    months[month - 1].activeDays += 1;
  }

  let chapters = 0;
  for (const entry of chaptersByDay) {
    if (!entry.day.startsWith(`${year}-`)) {
      continue;
    }
    const month = Number(entry.day.slice(5, 7));
    chapters += entry.chapters;
    months[month - 1].chapters += entry.chapters;
  }

  return {
    year,
    seconds,
    activeDays,
    chapters,
    novels: novelsByYear.find(entry => entry.year === year)?.novels ?? 0,
    months,
  };
};

export interface Last7Summary {
  seconds: number;
  averageSecondsPerDay: number;
  chapters: number;
  previousSeconds: number;
  /** Percentage change vs the previous 7 days, or null when there is no previous data. */
  deltaPercent: number | null;
  days: ReadingDayInput[];
}

export const summarizeLast7 = (
  days: ReadingDayInput[],
  chaptersByDay: ChaptersDayInput[],
  todayKey: string,
): Last7Summary => {
  const secondsByDay = new Map(
    days.map(day => [day.day, Math.max(0, day.seconds)]),
  );
  const today = dayNumber(todayKey);
  const keys: string[] = [];
  let seconds = 0;
  let previousSeconds = 0;

  for (let offset = 6; offset >= 0; offset--) {
    const key = dayKeyFromNumber(today - offset);
    keys.push(key);
    seconds += secondsByDay.get(key) ?? 0;
  }
  for (let offset = 13; offset >= 7; offset--) {
    previousSeconds += secondsByDay.get(dayKeyFromNumber(today - offset)) ?? 0;
  }

  const chaptersByDayMap = new Map(
    chaptersByDay.map(entry => [entry.day, entry.chapters]),
  );
  const chapters = keys.reduce(
    (total, key) => total + (chaptersByDayMap.get(key) ?? 0),
    0,
  );

  return {
    seconds,
    averageSecondsPerDay: seconds / 7,
    chapters,
    previousSeconds,
    deltaPercent:
      previousSeconds > 0
        ? Math.round(((seconds - previousSeconds) / previousSeconds) * 100)
        : null,
    days: keys.map(day => ({ day, seconds: secondsByDay.get(day) ?? 0 })),
  };
};

export interface StreakRange {
  days: number;
  start?: string;
  end?: string;
}

const longestRun = (sortedNumbers: number[]): StreakRange => {
  let best: StreakRange = { days: 0 };
  let runStart: number | undefined;
  let previous: number | undefined;

  for (const value of sortedNumbers) {
    const continues = previous !== undefined && value - previous === 1;
    if (!continues) {
      runStart = value;
    }
    previous = value;
    const runDays = runStart === undefined ? 1 : value - runStart + 1;
    if (runDays >= best.days) {
      best = {
        days: runDays,
        start: dayKeyFromNumber(runStart ?? value),
        end: dayKeyFromNumber(value),
      };
    }
  }
  return best;
};

/** Best daily streak (and its range) from the days with reading time. */
export const bestDailyStreakRange = (days: ReadingDayInput[]): StreakRange =>
  longestRun(activeDaysSorted(days).map(day => dayNumber(day.day)));

export interface WeeklyStreaks {
  current: number;
  best: number;
}

/** Weekly streaks: a week counts when at least one day has reading time (Monday start). */
export const computeWeeklyStreaks = (
  days: ReadingDayInput[],
  todayKey: string,
): WeeklyStreaks => {
  const weekStarts = [
    ...new Set(
      activeDaysSorted(days).map(day => weekStartOf(dayNumber(day.day))),
    ),
  ].sort((a, b) => a - b);

  if (!weekStarts.length) {
    return { current: 0, best: 0 };
  }

  const best = longestRun(weekStarts.map(start => start / 7)).days;
  const thisWeek = weekStartOf(dayNumber(todayKey));
  let cursor: number | undefined;
  if (weekStarts.includes(thisWeek)) {
    cursor = thisWeek;
  } else if (weekStarts.includes(thisWeek - 7)) {
    cursor = thisWeek - 7;
  }

  let current = 0;
  while (cursor !== undefined && weekStarts.includes(cursor)) {
    current += 1;
    cursor -= 7;
  }

  return { current, best };
};

export const MILESTONE_HOURS = [
  1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000,
];

export interface ReadingRecords {
  bestDay?: { day: string; seconds: number };
  mostChaptersDay?: { day: string; chapters: number };
  lastMilestone?: { hours: number; date: string };
  nextMilestoneHours?: number;
  secondsToNextMilestone?: number;
}

export const computeRecords = (
  days: ReadingDayInput[],
  chaptersByDay: ChaptersDayInput[],
): ReadingRecords => {
  const sorted = activeDaysSorted(days);
  let bestDay: ReadingRecords['bestDay'];
  let cumulative = 0;
  let lastMilestone: ReadingRecords['lastMilestone'];
  let milestoneIndex = 0;

  for (const day of sorted) {
    if (!bestDay || day.seconds > bestDay.seconds) {
      bestDay = { day: day.day, seconds: day.seconds };
    }
    cumulative += day.seconds;
    while (
      milestoneIndex < MILESTONE_HOURS.length &&
      cumulative >= MILESTONE_HOURS[milestoneIndex] * 3600
    ) {
      lastMilestone = { hours: MILESTONE_HOURS[milestoneIndex], date: day.day };
      milestoneIndex += 1;
    }
  }

  const nextMilestoneHours = MILESTONE_HOURS[milestoneIndex];

  let mostChaptersDay: ReadingRecords['mostChaptersDay'];
  for (const entry of chaptersByDay) {
    if (!mostChaptersDay || entry.chapters > mostChaptersDay.chapters) {
      mostChaptersDay = { day: entry.day, chapters: entry.chapters };
    }
  }

  return {
    bestDay,
    mostChaptersDay,
    lastMilestone,
    nextMilestoneHours,
    secondsToNextMilestone:
      nextMilestoneHours === undefined
        ? undefined
        : Math.max(0, nextMilestoneHours * 3600 - cumulative),
  };
};

export interface AchievementMetrics {
  totalSeconds: number;
  maxDaySeconds: number;
  maxWeekSeconds: number;
  maxMonthSeconds: number;
  maxYearSeconds: number;
  chaptersRead: number;
  maxChaptersInDay: number;
  completedNovels: number;
  distinctNovelsRead: number;
  bestStreakDays: number;
  bestStreakWeeks: number;
  totalActiveDays: number;
  maxBookSeconds: number;
  distinctHours: number;
  distinctWeekdays: number;
  nightOwlChapters: number;
  earlyBirdChapters: number;
  lunchChapters: number;
  completedAuthors: number;
  maxBooksOneAuthor: number;
  perfectMonth: boolean;
  everyMonthInYear: boolean;
  fourSeasons: boolean;
  completeWeek: boolean;
  weekendWarrior: boolean;
  readDec31: boolean;
  readJan1: boolean;
  hadComeback: boolean;
  historySpanDays: number;
  spanYears: number;
}

export interface ReadingInsightsInput {
  days: ReadingDayInput[];
  chaptersByDay: ChaptersDayInput[];
  chaptersByHour: number[];
  chaptersRead: number;
  distinctNovelsRead: number;
  completedNovels: number;
  completedAuthors: string[];
  maxBookMilliseconds: number;
  todayKey: string;
}

const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

export const buildAchievementMetrics = (
  input: ReadingInsightsInput,
): AchievementMetrics => {
  const active = activeDaysSorted(input.days);
  const activeNumbers = active.map(day => dayNumber(day.day));
  const records = computeRecords(input.days, input.chaptersByDay);
  const weekly = computeWeeklyStreaks(input.days, input.todayKey);

  const byMonth = new Map<string, number>();
  const byYear = new Map<number, number>();
  const byWeek = new Map<number, number>();
  const monthsByYear = new Map<number, Set<number>>();
  const presentMonths = new Set<number>();

  for (const day of active) {
    const [year, month] = day.day.split('-').map(Number);
    byMonth.set(
      day.day.slice(0, 7),
      (byMonth.get(day.day.slice(0, 7)) ?? 0) + day.seconds,
    );
    byYear.set(year, (byYear.get(year) ?? 0) + day.seconds);
    const week = weekStartOf(dayNumber(day.day));
    byWeek.set(week, (byWeek.get(week) ?? 0) + day.seconds);
    if (!monthsByYear.has(year)) {
      monthsByYear.set(year, new Set());
    }
    monthsByYear.get(year)?.add(month);
    presentMonths.add(month);
  }

  const activeSet = new Set(active.map(day => day.day));
  let perfectMonth = false;
  for (const [year, months] of monthsByYear) {
    for (const month of months) {
      const expected = daysInMonth(year, month);
      let count = 0;
      for (let date = 1; date <= expected; date++) {
        const key = `${year}-${String(month).padStart(2, '0')}-${String(
          date,
        ).padStart(2, '0')}`;
        if (activeSet.has(key)) {
          count += 1;
        }
      }
      if (count === expected) {
        perfectMonth = true;
      }
    }
  }

  let completeWeek = false;
  for (const week of new Set(activeNumbers.map(weekStartOf))) {
    let count = 0;
    for (let offset = 0; offset < 7; offset++) {
      if (activeSet.has(dayKeyFromNumber(week + offset))) {
        count += 1;
      }
    }
    if (count === 7) {
      completeWeek = true;
    }
  }

  let weekendWarrior = false;
  let weekendRun = 0;
  for (const value of [...activeNumbers].sort((a, b) => a - b)) {
    if (weekdayMon0(value) !== 5) {
      continue;
    }
    const hasWeekend =
      activeSet.has(dayKeyFromNumber(value)) &&
      activeSet.has(dayKeyFromNumber(value + 1));
    weekendRun = hasWeekend ? weekendRun + 1 : 0;
    if (weekendRun >= 4) {
      weekendWarrior = true;
    }
  }

  let hadComeback = false;
  for (let index = 1; index < activeNumbers.length; index++) {
    if (activeNumbers[index] - activeNumbers[index - 1] > 30) {
      hadComeback = true;
    }
  }

  const seasons: number[][] = [
    [12, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [9, 10, 11],
  ];

  const authorCounts = new Map<string, number>();
  for (const author of input.completedAuthors) {
    const key = author.trim().toLowerCase();
    if (key) {
      authorCounts.set(key, (authorCounts.get(key) ?? 0) + 1);
    }
  }

  const hours = input.chaptersByHour;
  const sumRange = (from: number, to: number) =>
    hours.slice(from, to + 1).reduce((total, value) => total + value, 0);

  return {
    totalSeconds: active.reduce((total, day) => total + day.seconds, 0),
    maxDaySeconds: records.bestDay?.seconds ?? 0,
    maxWeekSeconds: Math.max(0, ...byWeek.values()),
    maxMonthSeconds: Math.max(0, ...byMonth.values()),
    maxYearSeconds: Math.max(0, ...byYear.values()),
    chaptersRead: input.chaptersRead,
    maxChaptersInDay: records.mostChaptersDay?.chapters ?? 0,
    completedNovels: input.completedNovels,
    distinctNovelsRead: input.distinctNovelsRead,
    bestStreakDays: longestRun(activeNumbers).days,
    bestStreakWeeks: weekly.best,
    totalActiveDays: active.length,
    maxBookSeconds: input.maxBookMilliseconds / 1000,
    distinctHours: hours.filter(count => count > 0).length,
    distinctWeekdays: new Set(activeNumbers.map(weekdayMon0)).size,
    nightOwlChapters: sumRange(0, 4),
    earlyBirdChapters: sumRange(5, 7),
    lunchChapters: sumRange(12, 13),
    completedAuthors: authorCounts.size,
    maxBooksOneAuthor: Math.max(0, ...authorCounts.values()),
    perfectMonth,
    everyMonthInYear: [...monthsByYear.values()].some(
      months => months.size === 12,
    ),
    fourSeasons: seasons.every(season =>
      season.some(month => presentMonths.has(month)),
    ),
    completeWeek,
    weekendWarrior,
    readDec31: active.some(day => day.day.endsWith('-12-31')),
    readJan1: active.some(day => day.day.endsWith('-01-01')),
    hadComeback,
    historySpanDays:
      activeNumbers.length > 1
        ? activeNumbers[activeNumbers.length - 1] - activeNumbers[0] + 1
        : activeNumbers.length,
    spanYears:
      activeNumbers.length === 0
        ? 0
        : Number(active[active.length - 1].day.slice(0, 4)) -
          Number(active[0].day.slice(0, 4)) +
          1,
  };
};

export type ReadingAchievementCategory =
  | 'tiempo'
  | 'capitulos'
  | 'novelas'
  | 'rachas'
  | 'calendario';

export interface ReadingAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: ReadingAchievementCategory;
  current: number;
  target: number;
  unlocked: boolean;
}

export const buildAchievements = (
  metrics: AchievementMetrics,
): ReadingAchievement[] => {
  const achievements: ReadingAchievement[] = [];
  const add = (
    id: string,
    title: string,
    description: string,
    icon: string,
    category: ReadingAchievementCategory,
    current: number,
    target: number,
  ) =>
    achievements.push({
      id,
      title,
      description,
      icon,
      category,
      current: Math.min(Math.max(0, Math.floor(current)), target),
      target,
      unlocked: current >= target,
    });

  const totalHours = metrics.totalSeconds / 3600;
  const hourTitles: Record<number, string> = {
    1: 'Primera hora',
    5: 'Cinco horas',
    10: 'Diez horas',
    25: 'Veinticinco horas',
    50: 'Cincuenta horas',
    100: 'Cien horas',
    250: 'Doscientas cincuenta horas',
    500: 'Quinientas horas',
    1000: 'Mil horas',
  };
  for (const hours of [1, 5, 10, 25, 50, 100, 250, 500, 1000]) {
    add(
      `hours_${hours}`,
      hourTitles[hours],
      `Acumula ${hours} ${hours === 1 ? 'hora' : 'horas'} de lectura.`,
      'timer-sand',
      'tiempo',
      totalHours,
      hours,
    );
  }

  add(
    'day_1h',
    'Maratón de un día',
    'Lee durante 1 hora en un solo día.',
    'timer-outline',
    'tiempo',
    metrics.maxDaySeconds / 3600,
    1,
  );
  add(
    'day_3h',
    'Absorbido',
    'Lee durante 3 horas en un solo día.',
    'fire',
    'tiempo',
    metrics.maxDaySeconds / 3600,
    3,
  );
  add(
    'day_5h',
    'Día de maratón',
    'Lee durante 5 horas en un solo día.',
    'flash',
    'tiempo',
    metrics.maxDaySeconds / 3600,
    5,
  );
  add(
    'week_20h',
    'Semana intensa',
    'Acumula 20 horas de lectura en una semana.',
    'calendar-week',
    'tiempo',
    metrics.maxWeekSeconds / 3600,
    20,
  );
  add(
    'month_50h',
    'Mes intenso',
    'Acumula 50 horas de lectura en un mes.',
    'calendar-month',
    'tiempo',
    metrics.maxMonthSeconds / 3600,
    50,
  );
  add(
    'year_100h',
    'Cien horas en un año',
    'Acumula 100 horas de lectura en un año.',
    'calendar-star',
    'tiempo',
    metrics.maxYearSeconds / 3600,
    100,
  );
  add(
    'book_20h',
    'Libro devorado',
    'Dedica 20 horas a una sola novela.',
    'book-open-page-variant-outline',
    'tiempo',
    metrics.maxBookSeconds / 3600,
    20,
  );

  const chapterTitles: Record<number, string> = {
    1: 'Primer capítulo',
    10: 'Diez capítulos',
    50: 'Cincuenta capítulos',
    100: 'Cien capítulos',
    250: 'Doscientos cincuenta capítulos',
    500: 'Quinientos capítulos',
    1000: 'Mil capítulos',
    2500: 'Dos mil quinientos capítulos',
    5000: 'Cinco mil capítulos',
  };
  for (const chapters of [1, 10, 50, 100, 250, 500, 1000, 2500, 5000]) {
    add(
      `chapters_${chapters}`,
      chapterTitles[chapters],
      `Abre ${chapters} ${chapters === 1 ? 'capítulo' : 'capítulos'} en total.`,
      'book-open-page-variant-outline',
      'capitulos',
      metrics.chaptersRead,
      chapters,
    );
  }
  add(
    'chapters_day_10',
    'Diez en un día',
    'Abre 10 capítulos en un solo día.',
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    10,
  );
  add(
    'chapters_day_25',
    'Veinticinco en un día',
    'Abre 25 capítulos en un solo día.',
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    25,
  );
  add(
    'chapters_day_50',
    'Devorador',
    'Abre 50 capítulos en un solo día.',
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    50,
  );
  add(
    'chapters_day_100',
    'Imparable',
    'Abre 100 capítulos en un solo día.',
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    100,
  );

  const novelTitles: Record<number, string> = {
    1: 'Primera novela',
    5: 'Cinco novelas',
    10: 'Diez novelas',
    25: 'Coleccionista',
    50: 'Bibliófilo',
    100: 'Cien novelas',
  };
  for (const novels of [1, 5, 10, 25, 50, 100]) {
    add(
      `novels_${novels}`,
      novelTitles[novels],
      `Termina ${novels} ${novels === 1 ? 'novela' : 'novelas'}.`,
      'bookshelf',
      'novelas',
      metrics.completedNovels,
      novels,
    );
  }
  add(
    'distinct_10',
    'Explorador',
    'Lee 10 novelas distintas.',
    'compass-outline',
    'novelas',
    metrics.distinctNovelsRead,
    10,
  );
  add(
    'distinct_50',
    'Aventurero',
    'Lee 50 novelas distintas.',
    'compass-outline',
    'novelas',
    metrics.distinctNovelsRead,
    50,
  );
  add(
    'distinct_100',
    'Cartógrafo',
    'Lee 100 novelas distintas.',
    'compass-outline',
    'novelas',
    metrics.distinctNovelsRead,
    100,
  );
  add(
    'authors_5',
    'Bien leído',
    'Termina novelas de 5 autores distintos.',
    'account-multiple-outline',
    'novelas',
    metrics.completedAuthors,
    5,
  );
  add(
    'authors_25',
    'Literario',
    'Termina novelas de 25 autores distintos.',
    'account-multiple-outline',
    'novelas',
    metrics.completedAuthors,
    25,
  );
  add(
    'author_loyalty',
    'Fiel a un autor',
    'Termina 5 novelas del mismo autor.',
    'account-star-outline',
    'novelas',
    metrics.maxBooksOneAuthor,
    5,
  );

  const streakTitles: Record<number, string> = {
    3: 'Entrando en ritmo',
    7: 'Racha semanal',
    14: 'Dos semanas',
    30: 'Racha mensual',
    100: 'Cien días seguidos',
    365: 'Un año entero',
  };
  for (const days of [3, 7, 14, 30, 100, 365]) {
    add(
      `streak_${days}`,
      streakTitles[days],
      `Lee ${days} días seguidos.`,
      'fire',
      'rachas',
      metrics.bestStreakDays,
      days,
    );
  }
  add(
    'weekly_4',
    'Ritmo mensual',
    'Lee al menos un día durante 4 semanas seguidas.',
    'calendar-check-outline',
    'rachas',
    metrics.bestStreakWeeks,
    4,
  );
  add(
    'weekly_12',
    'Un trimestre constante',
    'Lee al menos un día durante 12 semanas seguidas.',
    'calendar-check-outline',
    'rachas',
    metrics.bestStreakWeeks,
    12,
  );
  add(
    'weekly_52',
    'Un año de semanas',
    'Lee al menos un día durante 52 semanas seguidas.',
    'calendar-check-outline',
    'rachas',
    metrics.bestStreakWeeks,
    52,
  );
  add(
    'days_100',
    'Cien días de lectura',
    'Lee en 100 días distintos.',
    'calendar-outline',
    'rachas',
    metrics.totalActiveDays,
    100,
  );
  add(
    'days_365',
    'Trescientos sesenta y cinco días',
    'Lee en 365 días distintos.',
    'calendar-outline',
    'rachas',
    metrics.totalActiveDays,
    365,
  );
  add(
    'days_1000',
    'Mil días de lectura',
    'Lee en 1000 días distintos.',
    'calendar-outline',
    'rachas',
    metrics.totalActiveDays,
    1000,
  );

  add(
    'night_owl',
    'Búho nocturno',
    'Lee entre medianoche y las 4 de la madrugada.',
    'weather-night',
    'calendario',
    metrics.nightOwlChapters > 0 ? 1 : 0,
    1,
  );
  add(
    'early_bird',
    'Madrugador',
    'Lee entre las 5 y las 7 de la mañana.',
    'weather-sunset-up',
    'calendario',
    metrics.earlyBirdChapters > 0 ? 1 : 0,
    1,
  );
  add(
    'lunch_reader',
    'Lector de sobremesa',
    'Lee a la hora de comer (12-13).',
    'coffee-outline',
    'calendario',
    metrics.lunchChapters > 0 ? 1 : 0,
    1,
  );
  add(
    'all_hours',
    'A todas horas',
    'Lee en las 24 horas del día.',
    'clock-outline',
    'calendario',
    metrics.distinctHours,
    24,
  );
  add(
    'all_weekdays',
    'Semana completa',
    'Lee los siete días de la semana.',
    'calendar-week',
    'calendario',
    metrics.distinctWeekdays,
    7,
  );
  add(
    'dec31',
    'Último día del año',
    'Lee un 31 de diciembre.',
    'calendar-star',
    'calendario',
    metrics.readDec31 ? 1 : 0,
    1,
  );
  add(
    'jan1',
    'Primer día del año',
    'Lee un 1 de enero.',
    'calendar-star',
    'calendario',
    metrics.readJan1 ? 1 : 0,
    1,
  );
  add(
    'perfect_month',
    'Mes perfecto',
    'Lee todos los días de un mes.',
    'calendar-check-outline',
    'calendario',
    metrics.perfectMonth ? 1 : 0,
    1,
  );
  add(
    'every_month',
    'Los doce meses',
    'Lee en los 12 meses de un mismo año.',
    'calendar-month',
    'calendario',
    metrics.everyMonthInYear ? 1 : 0,
    1,
  );
  add(
    'four_seasons',
    'Las cuatro estaciones',
    'Lee en invierno, primavera, verano y otoño.',
    'weather-partly-cloudy',
    'calendario',
    metrics.fourSeasons ? 1 : 0,
    1,
  );
  add(
    'complete_week',
    'Semana completa',
    'Lee los siete días de una misma semana (de lunes a domingo).',
    'calendar-week',
    'calendario',
    metrics.completeWeek ? 1 : 0,
    1,
  );
  add(
    'weekend_warrior',
    'Guerrero del fin de semana',
    'Lee sábado y domingo durante 4 fines de semana seguidos.',
    'calendar-check-outline',
    'calendario',
    metrics.weekendWarrior ? 1 : 0,
    1,
  );
  add(
    'comeback',
    'El regreso',
    'Vuelve a leer después de más de 30 días sin tocar un libro.',
    'restart',
    'calendario',
    metrics.hadComeback ? 1 : 0,
    1,
  );
  add(
    'anniversary',
    'Aniversario lector',
    'Tu historia de lectura abarca al menos un año.',
    'cake-variant-outline',
    'calendario',
    metrics.historySpanDays,
    365,
  );
  add(
    'veteran',
    'Veterano',
    'Lee en cinco años distintos.',
    'medal-outline',
    'calendario',
    metrics.spanYears,
    5,
  );

  return achievements;
};

const GOALS_KEY = 'READING_INSIGHTS_GOALS';

export interface ReadingGoals {
  dailyMinutes: number;
  yearlyNovels: number;
}

const DEFAULT_GOALS: ReadingGoals = { dailyMinutes: 30, yearlyNovels: 12 };

const clampGoals = (goals: Partial<ReadingGoals>): ReadingGoals => ({
  dailyMinutes: Math.min(
    480,
    Math.max(5, Math.round(goals.dailyMinutes ?? DEFAULT_GOALS.dailyMinutes)),
  ),
  yearlyNovels: Math.min(
    200,
    Math.max(1, Math.round(goals.yearlyNovels ?? DEFAULT_GOALS.yearlyNovels)),
  ),
});

export const getReadingGoals = (): ReadingGoals => {
  try {
    return clampGoals(getMMKVObject<Partial<ReadingGoals>>(GOALS_KEY) ?? {});
  } catch {
    return DEFAULT_GOALS;
  }
};

export const setReadingGoals = (goals: Partial<ReadingGoals>): ReadingGoals => {
  const next = clampGoals({ ...getReadingGoals(), ...goals });
  setMMKVObject(GOALS_KEY, next);
  return next;
};
