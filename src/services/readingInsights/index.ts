import { getString } from '@i18n/translations';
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
  days: { day: string; seconds: number; chapters: number }[];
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
    days: keys.map(day => ({
      day,
      seconds: secondsByDay.get(day) ?? 0,
      chapters: chaptersByDayMap.get(day) ?? 0,
    })),
  };
};

export interface WeekSummary {
  /** Monday of the week, as a `YYYY-MM-DD` key. */
  weekStart: string;
  seconds: number;
  chapters: number;
  activeDays: number;
  /** Days elapsed in this week (1-7); the current week is partial. */
  elapsedDays: number;
}

/** The most recent `weekCount` Monday-start weeks, oldest first. */
export const summarizeWeeks = (
  days: ReadingDayInput[],
  chaptersByDay: ChaptersDayInput[],
  todayKey: string,
  weekCount = 8,
): WeekSummary[] => {
  const secondsByDay = new Map(
    days.map(day => [day.day, Math.max(0, day.seconds)]),
  );
  const chaptersByDayMap = new Map(
    chaptersByDay.map(entry => [entry.day, entry.chapters]),
  );
  const today = dayNumber(todayKey);
  const currentWeekStart = weekStartOf(today);
  const weeks: WeekSummary[] = [];

  for (let offset = weekCount - 1; offset >= 0; offset--) {
    const start = currentWeekStart - offset * 7;
    let seconds = 0;
    let chapters = 0;
    let activeDays = 0;
    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      const key = dayKeyFromNumber(start + dayOffset);
      const daySeconds = secondsByDay.get(key) ?? 0;
      seconds += daySeconds;
      if (daySeconds > 0) {
        activeDays += 1;
      }
      chapters += chaptersByDayMap.get(key) ?? 0;
    }
    weeks.push({
      weekStart: dayKeyFromNumber(start),
      seconds,
      chapters,
      activeDays,
      elapsedDays: offset === 0 ? weekdayMon0(today) + 1 : 7,
    });
  }
  return weeks;
};

/** Reading time so far in the current Monday-start week. */
export const summarizeCurrentWeek = (
  days: ReadingDayInput[],
  todayKey: string,
): { weekStart: string; seconds: number } => {
  const today = dayNumber(todayKey);
  const start = weekStartOf(today);
  const secondsByDay = new Map(
    days.map(day => [day.day, Math.max(0, day.seconds)]),
  );
  let seconds = 0;
  for (let value = start; value <= today; value++) {
    seconds += secondsByDay.get(dayKeyFromNumber(value)) ?? 0;
  }
  return { weekStart: dayKeyFromNumber(start), seconds };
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

export interface GoalStreaks {
  daily: WeeklyStreaks;
  weekly: WeeklyStreaks;
}

/**
 * Streaks of actually meeting the goals (not just reading at all). The
 * current period never breaks a streak until it ends: today/this week not
 * meeting the goal yet simply does not count yet.
 */
export const computeGoalStreaks = (
  days: ReadingDayInput[],
  dailyGoalSeconds: number,
  weeklyGoalSeconds: number,
  todayKey: string,
): GoalStreaks => {
  const active = activeDaysSorted(days);
  const today = dayNumber(todayKey);

  const metDays = active
    .filter(day => day.seconds >= dailyGoalSeconds && dailyGoalSeconds > 0)
    .map(day => dayNumber(day.day))
    .sort((a, b) => a - b);
  const metDaySet = new Set(metDays);
  let dailyCurrent = 0;
  let cursor = metDaySet.has(today) ? today : today - 1;
  while (metDaySet.has(cursor)) {
    dailyCurrent += 1;
    cursor -= 1;
  }

  const secondsByWeek = new Map<number, number>();
  for (const day of active) {
    const week = weekStartOf(dayNumber(day.day));
    secondsByWeek.set(week, (secondsByWeek.get(week) ?? 0) + day.seconds);
  }
  const metWeeks = [...secondsByWeek.entries()]
    .filter(
      ([, seconds]) => weeklyGoalSeconds > 0 && seconds >= weeklyGoalSeconds,
    )
    .map(([week]) => week)
    .sort((a, b) => a - b);
  const metWeekSet = new Set(metWeeks);
  const thisWeek = weekStartOf(today);
  let weeklyCursor: number | undefined;
  if (metWeekSet.has(thisWeek)) {
    weeklyCursor = thisWeek;
  } else if (metWeekSet.has(thisWeek - 7)) {
    weeklyCursor = thisWeek - 7;
  }
  let weeklyCurrent = 0;
  while (weeklyCursor !== undefined && metWeekSet.has(weeklyCursor)) {
    weeklyCurrent += 1;
    weeklyCursor -= 7;
  }

  return {
    daily: {
      current: dailyCurrent,
      best: longestRun(metDays).days,
    },
    weekly: {
      current: weeklyCurrent,
      best: longestRun(metWeeks.map(week => week / 7)).days,
    },
  };
};

export const SIX_HOUR_BANDS = [
  'la madrugada',
  'la mañana',
  'la tarde',
  'la noche',
] as const;

export interface ReadingHabits {
  /** Reading seconds per weekday, Monday first. */
  weekdaySeconds: number[];
  averageSecondsPerActiveDay: number;
  weekendPercent: number;
  /** Index into SIX_HOUR_BANDS with most chapters opened. */
  peakSixHourBand: number;
  /** Starting hour (even) of the busiest 2-hour band by chapters opened. */
  peakTwoHourStart: number;
  /** Chapters opened per 2-hour band, 12 entries from midnight. */
  twoHourBandChapters: number[];
}

export const computeHabits = (
  days: ReadingDayInput[],
  chaptersByHour: number[],
): ReadingHabits => {
  const weekdaySeconds = Array.from({ length: 7 }, () => 0);
  let totalSeconds = 0;
  let activeDays = 0;
  for (const day of activeDaysSorted(days)) {
    weekdaySeconds[weekdayMon0(dayNumber(day.day))] += day.seconds;
    totalSeconds += day.seconds;
    activeDays += 1;
  }

  const twoHourBandChapters = Array.from(
    { length: 12 },
    (_, band) =>
      (chaptersByHour[band * 2] ?? 0) + (chaptersByHour[band * 2 + 1] ?? 0),
  );
  const sixHourChapters = [0, 1, 2, 3].map(band =>
    [0, 1, 2].reduce(
      (total, offset) => total + (twoHourBandChapters[band * 3 + offset] ?? 0),
      0,
    ),
  );

  const peakIndex = (values: number[]): number =>
    values.reduce(
      (best, value, index) => (value > (values[best] ?? 0) ? index : best),
      0,
    );

  return {
    weekdaySeconds,
    averageSecondsPerActiveDay: activeDays > 0 ? totalSeconds / activeDays : 0,
    weekendPercent:
      totalSeconds > 0
        ? Math.round(
            ((weekdaySeconds[5] + weekdaySeconds[6]) / totalSeconds) * 100,
          )
        : 0,
    peakSixHourBand: peakIndex(sixHourChapters),
    peakTwoHourStart: peakIndex(twoHourBandChapters) * 2,
    twoHourBandChapters,
  };
};

export interface AnnualGoalPace {
  /** Novels expected by now to be on track. */
  expected: number;
  remaining: number;
  onTrack: boolean;
  percent: number;
}

/** Where the annual novel goal stands against the elapsed part of the year. */
export const annualGoalPace = (
  completed: number,
  goal: number,
  todayKey: string,
): AnnualGoalPace => {
  const year = Number(todayKey.slice(0, 4));
  const dayOfYear = dayNumber(todayKey) - dayNumber(`${year}-01-01`) + 1;
  const daysInYear =
    (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / MS_PER_DAY;
  const expected = goal > 0 ? (goal * dayOfYear) / daysInYear : 0;
  return {
    expected: Math.round(expected * 10) / 10,
    remaining: Math.max(0, goal - completed),
    onTrack: completed >= expected,
    percent: goal > 0 ? completed / goal : 0,
  };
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
  for (const hours of [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]) {
    add(
      `hours_${hours}`,
      getString('readingInsights.achievements.seriesHours', { count: hours }),
      getString('readingInsights.achievements.hoursDescription', {
        count: hours,
      }),
      'timer-sand',
      'tiempo',
      totalHours,
      hours,
    );
  }

  add(
    'day_1h',
    getString('readingInsights.achievements.day_1h.title'),
    getString('readingInsights.achievements.day_1h.description'),
    'timer-outline',
    'tiempo',
    metrics.maxDaySeconds / 3600,
    1,
  );
  add(
    'day_3h',
    getString('readingInsights.achievements.day_3h.title'),
    getString('readingInsights.achievements.day_3h.description'),
    'fire',
    'tiempo',
    metrics.maxDaySeconds / 3600,
    3,
  );
  add(
    'day_5h',
    getString('readingInsights.achievements.day_5h.title'),
    getString('readingInsights.achievements.day_5h.description'),
    'flash',
    'tiempo',
    metrics.maxDaySeconds / 3600,
    5,
  );
  add(
    'week_20h',
    getString('readingInsights.achievements.week_20h.title'),
    getString('readingInsights.achievements.week_20h.description'),
    'calendar-week',
    'tiempo',
    metrics.maxWeekSeconds / 3600,
    20,
  );
  add(
    'month_50h',
    getString('readingInsights.achievements.month_50h.title'),
    getString('readingInsights.achievements.month_50h.description'),
    'calendar-month',
    'tiempo',
    metrics.maxMonthSeconds / 3600,
    50,
  );
  add(
    'year_100h',
    getString('readingInsights.achievements.year_100h.title'),
    getString('readingInsights.achievements.year_100h.description'),
    'calendar-star',
    'tiempo',
    metrics.maxYearSeconds / 3600,
    100,
  );
  add(
    'book_20h',
    getString('readingInsights.achievements.book_20h.title'),
    getString('readingInsights.achievements.book_20h.description'),
    'book-open-page-variant-outline',
    'tiempo',
    metrics.maxBookSeconds / 3600,
    20,
  );

  for (const chapters of [1, 10, 50, 100, 250, 500, 1000, 2500, 5000]) {
    add(
      `chapters_${chapters}`,
      getString('readingInsights.achievements.seriesChapters', {
        count: chapters,
      }),
      getString('readingInsights.achievements.chaptersDescription', {
        count: chapters,
      }),
      'book-open-page-variant-outline',
      'capitulos',
      metrics.chaptersRead,
      chapters,
    );
  }
  add(
    'chapters_day_10',
    getString('readingInsights.achievements.chapters_day_10.title'),
    getString('readingInsights.achievements.chaptersDayDescription', {
      count: 10,
    }),
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    10,
  );
  add(
    'chapters_day_25',
    getString('readingInsights.achievements.chapters_day_25.title'),
    getString('readingInsights.achievements.chaptersDayDescription', {
      count: 25,
    }),
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    25,
  );
  add(
    'chapters_day_50',
    getString('readingInsights.achievements.chapters_day_50.title'),
    getString('readingInsights.achievements.chaptersDayDescription', {
      count: 50,
    }),
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    50,
  );
  add(
    'chapters_day_100',
    getString('readingInsights.achievements.chapters_day_100.title'),
    getString('readingInsights.achievements.chaptersDayDescription', {
      count: 100,
    }),
    'book-multiple-outline',
    'capitulos',
    metrics.maxChaptersInDay,
    100,
  );

  for (const novels of [1, 5, 10, 25, 50, 100]) {
    add(
      `novels_${novels}`,
      getString('readingInsights.achievements.seriesNovels', {
        count: novels,
      }),
      getString('readingInsights.achievements.novelsDescription', {
        count: novels,
      }),
      'bookshelf',
      'novelas',
      metrics.completedNovels,
      novels,
    );
  }
  add(
    'distinct_10',
    getString('readingInsights.achievements.distinct_10.title'),
    getString('readingInsights.achievements.distinctDescription', {
      count: 10,
    }),
    'compass-outline',
    'novelas',
    metrics.distinctNovelsRead,
    10,
  );
  add(
    'distinct_50',
    getString('readingInsights.achievements.distinct_50.title'),
    getString('readingInsights.achievements.distinctDescription', {
      count: 50,
    }),
    'compass-outline',
    'novelas',
    metrics.distinctNovelsRead,
    50,
  );
  add(
    'distinct_100',
    getString('readingInsights.achievements.distinct_100.title'),
    getString('readingInsights.achievements.distinctDescription', {
      count: 100,
    }),
    'compass-outline',
    'novelas',
    metrics.distinctNovelsRead,
    100,
  );
  add(
    'authors_5',
    getString('readingInsights.achievements.authors_5.title'),
    getString('readingInsights.achievements.authorsDescription', {
      count: 5,
    }),
    'account-multiple-outline',
    'novelas',
    metrics.completedAuthors,
    5,
  );
  add(
    'authors_25',
    getString('readingInsights.achievements.authors_25.title'),
    getString('readingInsights.achievements.authorsDescription', {
      count: 25,
    }),
    'account-multiple-outline',
    'novelas',
    metrics.completedAuthors,
    25,
  );
  add(
    'author_loyalty',
    getString('readingInsights.achievements.author_loyalty.title'),
    getString('readingInsights.achievements.author_loyalty.description'),
    'account-star-outline',
    'novelas',
    metrics.maxBooksOneAuthor,
    5,
  );

  for (const days of [3, 7, 14, 30, 100, 365]) {
    add(
      `streak_${days}`,
      getString('readingInsights.achievements.seriesDays', { count: days }),
      getString('readingInsights.achievements.streakDescription', {
        count: days,
      }),
      'fire',
      'rachas',
      metrics.bestStreakDays,
      days,
    );
  }
  add(
    'weekly_4',
    getString('readingInsights.achievements.weekly_4.title'),
    getString('readingInsights.achievements.weeklyDescription', {
      count: 4,
    }),
    'calendar-check-outline',
    'rachas',
    metrics.bestStreakWeeks,
    4,
  );
  add(
    'weekly_12',
    getString('readingInsights.achievements.weekly_12.title'),
    getString('readingInsights.achievements.weeklyDescription', {
      count: 12,
    }),
    'calendar-check-outline',
    'rachas',
    metrics.bestStreakWeeks,
    12,
  );
  add(
    'weekly_52',
    getString('readingInsights.achievements.weekly_52.title'),
    getString('readingInsights.achievements.weeklyDescription', {
      count: 52,
    }),
    'calendar-check-outline',
    'rachas',
    metrics.bestStreakWeeks,
    52,
  );
  add(
    'days_100',
    getString('readingInsights.achievements.seriesDays', { count: 100 }),
    getString('readingInsights.achievements.daysDescription', {
      count: 100,
    }),
    'calendar-outline',
    'rachas',
    metrics.totalActiveDays,
    100,
  );
  add(
    'days_365',
    getString('readingInsights.achievements.seriesDays', { count: 365 }),
    getString('readingInsights.achievements.daysDescription', {
      count: 365,
    }),
    'calendar-outline',
    'rachas',
    metrics.totalActiveDays,
    365,
  );
  add(
    'days_1000',
    getString('readingInsights.achievements.seriesDays', { count: 1000 }),
    getString('readingInsights.achievements.daysDescription', {
      count: 1000,
    }),
    'calendar-outline',
    'rachas',
    metrics.totalActiveDays,
    1000,
  );

  add(
    'night_owl',
    getString('readingInsights.achievements.night_owl.title'),
    getString('readingInsights.achievements.night_owl.description'),
    'weather-night',
    'calendario',
    metrics.nightOwlChapters > 0 ? 1 : 0,
    1,
  );
  add(
    'early_bird',
    getString('readingInsights.achievements.early_bird.title'),
    getString('readingInsights.achievements.early_bird.description'),
    'weather-sunset-up',
    'calendario',
    metrics.earlyBirdChapters > 0 ? 1 : 0,
    1,
  );
  add(
    'lunch_reader',
    getString('readingInsights.achievements.lunch_reader.title'),
    getString('readingInsights.achievements.lunch_reader.description'),
    'coffee-outline',
    'calendario',
    metrics.lunchChapters > 0 ? 1 : 0,
    1,
  );
  add(
    'all_hours',
    getString('readingInsights.achievements.all_hours.title'),
    getString('readingInsights.achievements.all_hours.description'),
    'clock-outline',
    'calendario',
    metrics.distinctHours,
    24,
  );
  add(
    'all_weekdays',
    getString('readingInsights.achievements.all_weekdays.title'),
    getString('readingInsights.achievements.all_weekdays.description'),
    'calendar-week',
    'calendario',
    metrics.distinctWeekdays,
    7,
  );
  add(
    'dec31',
    getString('readingInsights.achievements.dec31.title'),
    getString('readingInsights.achievements.dec31.description'),
    'calendar-star',
    'calendario',
    metrics.readDec31 ? 1 : 0,
    1,
  );
  add(
    'jan1',
    getString('readingInsights.achievements.jan1.title'),
    getString('readingInsights.achievements.jan1.description'),
    'calendar-star',
    'calendario',
    metrics.readJan1 ? 1 : 0,
    1,
  );
  add(
    'perfect_month',
    getString('readingInsights.achievements.perfect_month.title'),
    getString('readingInsights.achievements.perfect_month.description'),
    'calendar-check-outline',
    'calendario',
    metrics.perfectMonth ? 1 : 0,
    1,
  );
  add(
    'every_month',
    getString('readingInsights.achievements.every_month.title'),
    getString('readingInsights.achievements.every_month.description'),
    'calendar-month',
    'calendario',
    metrics.everyMonthInYear ? 1 : 0,
    1,
  );
  add(
    'four_seasons',
    getString('readingInsights.achievements.four_seasons.title'),
    getString('readingInsights.achievements.four_seasons.description'),
    'weather-partly-cloudy',
    'calendario',
    metrics.fourSeasons ? 1 : 0,
    1,
  );
  add(
    'complete_week',
    getString('readingInsights.achievements.complete_week.title'),
    getString('readingInsights.achievements.complete_week.description'),
    'calendar-week',
    'calendario',
    metrics.completeWeek ? 1 : 0,
    1,
  );
  add(
    'weekend_warrior',
    getString('readingInsights.achievements.weekend_warrior.title'),
    getString('readingInsights.achievements.weekend_warrior.description'),
    'calendar-check-outline',
    'calendario',
    metrics.weekendWarrior ? 1 : 0,
    1,
  );
  add(
    'comeback',
    getString('readingInsights.achievements.comeback.title'),
    getString('readingInsights.achievements.comeback.description'),
    'restart',
    'calendario',
    metrics.hadComeback ? 1 : 0,
    1,
  );
  add(
    'anniversary',
    getString('readingInsights.achievements.anniversary.title'),
    getString('readingInsights.achievements.anniversary.description'),
    'cake-variant-outline',
    'calendario',
    metrics.historySpanDays,
    365,
  );
  add(
    'veteran',
    getString('readingInsights.achievements.veteran.title'),
    getString('readingInsights.achievements.veteran.description'),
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
  weeklyMinutes: number;
  yearlyNovels: number;
}

const DEFAULT_GOALS: ReadingGoals = {
  dailyMinutes: 30,
  weeklyMinutes: 180,
  yearlyNovels: 12,
};

const clampGoals = (goals: Partial<ReadingGoals>): ReadingGoals => ({
  dailyMinutes: Math.min(
    480,
    Math.max(5, Math.round(goals.dailyMinutes ?? DEFAULT_GOALS.dailyMinutes)),
  ),
  weeklyMinutes: Math.min(
    3360,
    Math.max(
      30,
      Math.round(goals.weeklyMinutes ?? DEFAULT_GOALS.weeklyMinutes),
    ),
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

const ACHIEVEMENTS_SEEN_KEY = 'READING_ACHIEVEMENTS_SEEN';

/** Achievement ids the user has already seen, mapped to when they were seen. */
export const getSeenAchievements = (): Record<string, number> => {
  try {
    return getMMKVObject<Record<string, number>>(ACHIEVEMENTS_SEEN_KEY) ?? {};
  } catch {
    return {};
  }
};

/**
 * On first use, every already-unlocked achievement becomes the baseline so
 * the user is not greeted by dozens of "new" stars at once.
 */
export const initializeSeenAchievements = (
  unlockedIds: string[],
): Record<string, number> => {
  const stored = getSeenAchievements();
  if (Object.keys(stored).length > 0) {
    return stored;
  }
  const now = Date.now();
  const baseline = Object.fromEntries(unlockedIds.map(id => [id, now]));
  setMMKVObject(ACHIEVEMENTS_SEEN_KEY, baseline);
  return baseline;
};

export const markAchievementsSeen = (ids: string[]): Record<string, number> => {
  const seen = getSeenAchievements();
  const now = Date.now();
  for (const id of ids) {
    if (seen[id] === undefined) {
      seen[id] = now;
    }
  }
  setMMKVObject(ACHIEVEMENTS_SEEN_KEY, seen);
  return seen;
};
