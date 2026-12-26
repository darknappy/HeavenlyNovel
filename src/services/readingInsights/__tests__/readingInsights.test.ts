import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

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
  type ReadingDayInput,
} from '../index';

jest.mock('@utils/mmkv/mmkv', () => ({
  getMMKVObject: jest.fn(),
  setMMKVObject: jest.fn(),
}));

const getStored = jest.mocked(getMMKVObject);
const setStored = jest.mocked(setMMKVObject);

const day = (key: string, seconds: number): ReadingDayInput => ({
  day: key,
  seconds,
});

describe('reading insights summaries', () => {
  it('aggregates a year by month', () => {
    const summary = summarizeYear(
      [
        day('2026-01-05', 3600),
        day('2026-01-06', 1800),
        day('2025-12-31', 7200),
      ],
      [
        { day: '2026-01-05', chapters: 3 },
        { day: '2026-02-01', chapters: 2 },
      ],
      [{ year: 2026, novels: 4 }],
      2026,
    );

    expect(summary.seconds).toBe(5400);
    expect(summary.activeDays).toBe(2);
    expect(summary.chapters).toBe(5);
    expect(summary.novels).toBe(4);
    expect(summary.months[0]).toMatchObject({
      seconds: 5400,
      activeDays: 2,
      chapters: 3,
    });
    expect(summary.months[1].chapters).toBe(2);
  });

  it('compares the last 7 days with the previous 7', () => {
    const summary = summarizeLast7(
      [
        day('2026-01-07', 3600),
        day('2026-01-01', 1800),
        day('2025-12-31', 7200),
      ],
      [{ day: '2026-01-07', chapters: 4 }],
      '2026-01-07',
    );

    expect(summary.seconds).toBe(5400);
    expect(summary.chapters).toBe(4);
    expect(summary.previousSeconds).toBe(7200);
    expect(summary.deltaPercent).toBe(-25);
    expect(summary.days).toHaveLength(7);
    expect(summary.days[6]).toEqual({
      day: '2026-01-07',
      seconds: 3600,
      chapters: 4,
    });
  });

  it('counts weekly streaks even when the current week has no reading yet', () => {
    // 2026-01-07 is a Wednesday; reading on 2025-12-29 (Mon) and 2026-01-05 happens
    // in consecutive Monday-start weeks.
    const streaks = computeWeeklyStreaks(
      [day('2025-12-29', 600), day('2026-01-05', 600)],
      '2026-01-07',
    );
    expect(streaks).toEqual({ current: 2, best: 2 });
  });

  it('finds the best daily streak range', () => {
    const range = bestDailyStreakRange([
      day('2026-01-01', 60),
      day('2026-01-02', 60),
      day('2026-01-03', 60),
      day('2026-01-10', 60),
    ]);
    expect(range).toEqual({
      days: 3,
      start: '2026-01-01',
      end: '2026-01-03',
    });
  });

  it('reports last and next hour milestones with the date reached', () => {
    const records = computeRecords(
      [day('2026-01-01', 3 * 3600), day('2026-01-02', 3 * 3600)],
      [{ day: '2026-01-02', chapters: 12 }],
    );
    expect(records.lastMilestone).toEqual({ hours: 5, date: '2026-01-02' });
    expect(records.nextMilestoneHours).toBe(10);
    expect(records.secondsToNextMilestone).toBe(4 * 3600);
    expect(records.mostChaptersDay).toEqual({
      day: '2026-01-02',
      chapters: 12,
    });
  });
});

describe('reading insights achievements', () => {
  it('unlocks hour and calendar achievements from the metrics', () => {
    const february = Array.from({ length: 28 }, (_, index) =>
      day(`2026-02-${String(index + 1).padStart(2, '0')}`, 3600),
    );
    const chaptersByHour = Array.from({ length: 24 }, () => 0);
    chaptersByHour[2] = 3;

    const metrics = buildAchievementMetrics({
      days: february,
      chaptersByDay: [{ day: '2026-02-01', chapters: 15 }],
      chaptersByHour,
      chaptersRead: 15,
      distinctNovelsRead: 1,
      completedNovels: 0,
      completedAuthors: [],
      maxBookMilliseconds: 0,
      todayKey: '2026-02-28',
    });
    const achievements = buildAchievements(metrics);
    const byId = new Map(achievements.map(entry => [entry.id, entry]));

    expect(achievements.length).toBeGreaterThan(0);
    expect(
      achievements.every(
        entry =>
          entry.title.trim().length > 0 &&
          entry.description.trim().length > 0 &&
          !entry.title.includes('readingInsights.achievements'),
      ),
    ).toBe(true);

    expect(metrics.perfectMonth).toBe(true);
    expect(byId.get('perfect_month')?.unlocked).toBe(true);
    expect(byId.get('night_owl')?.unlocked).toBe(true);
    expect(byId.get('hours_1')?.unlocked).toBe(true);
    // 28 days at 1 hour each total 28 hours.
    expect(byId.get('hours_25')?.unlocked).toBe(true);
    expect(byId.get('hours_50')?.unlocked).toBe(false);
    expect(byId.get('streak_30')?.unlocked).toBe(false);
    expect(byId.get('streak_30')?.current).toBe(28);
    expect(byId.get('chapters_day_10')?.unlocked).toBe(true);
  });
});

describe('reading goals', () => {
  let storage: unknown;

  beforeEach(() => {
    storage = undefined;
    getStored.mockReset();
    setStored.mockReset();
    getStored.mockImplementation(() => storage);
    setStored.mockImplementation((_key, value) => {
      storage = value;
    });
  });

  it('defaults to 30 minutes a day and 12 novels a year', () => {
    expect(getReadingGoals()).toEqual({
      dailyMinutes: 30,
      weeklyMinutes: 180,
      yearlyNovels: 12,
    });
  });

  it('clamps stored goals', () => {
    expect(setReadingGoals({ dailyMinutes: 1, yearlyNovels: 0 })).toEqual({
      dailyMinutes: 5,
      weeklyMinutes: 180,
      yearlyNovels: 1,
    });
    expect(setReadingGoals({ dailyMinutes: 9999 })).toMatchObject({
      dailyMinutes: 480,
    });
  });
});

describe('reading insights trends, habits and goal streaks', () => {
  it('summarizes the last 8 Monday-start weeks', () => {
    // 2026-01-07 is Wednesday; its week starts Monday 2026-01-05.
    const weeks = summarizeWeeks(
      [day('2026-01-05', 3600), day('2025-12-29', 1800)],
      [
        { day: '2026-01-05', chapters: 2 },
        { day: '2025-12-30', chapters: 1 },
      ],
      '2026-01-07',
    );
    expect(weeks).toHaveLength(8);
    expect(weeks[7]).toMatchObject({
      weekStart: '2026-01-05',
      seconds: 3600,
      chapters: 2,
      elapsedDays: 3,
    });
    expect(weeks[6]).toMatchObject({
      weekStart: '2025-12-29',
      seconds: 1800,
      chapters: 1,
      elapsedDays: 7,
    });
  });

  it('sums the current week from Monday to today', () => {
    expect(
      summarizeCurrentWeek(
        [
          day('2026-01-05', 600),
          day('2026-01-07', 1200),
          day('2026-01-04', 9999),
        ],
        '2026-01-07',
      ),
    ).toEqual({ weekStart: '2026-01-05', seconds: 1800 });
  });

  it('counts goal streaks without breaking on the unfinished current period', () => {
    // Daily goal 30 min: met Mon and Tue, today (Wed) not yet.
    const streaks = computeGoalStreaks(
      [
        day('2026-01-05', 1800),
        day('2026-01-06', 2400),
        day('2025-12-29', 3600),
      ],
      1800,
      3600,
      '2026-01-07',
    );
    expect(streaks.daily.current).toBe(2);
    expect(streaks.daily.best).toBe(2);
    // Weekly goal 1 h: last week met (1 h), current week has 1.5 h -> met too.
    expect(streaks.weekly.current).toBe(2);
  });

  it('describes habits by weekday and hour band', () => {
    const chaptersByHour = Array.from({ length: 24 }, () => 0);
    chaptersByHour[14] = 5;
    chaptersByHour[15] = 3;
    const habits = computeHabits(
      // 2026-01-03 is Saturday, 2026-01-05 is Monday.
      [day('2026-01-03', 3600), day('2026-01-05', 1800)],
      chaptersByHour,
    );
    expect(habits.weekdaySeconds[5]).toBe(3600);
    expect(habits.weekdaySeconds[0]).toBe(1800);
    expect(habits.averageSecondsPerActiveDay).toBe(2700);
    expect(habits.weekendPercent).toBe(67);
    expect(habits.peakTwoHourStart).toBe(14);
    expect(habits.peakSixHourBand).toBe(2);
  });

  it('computes annual goal pace against the elapsed year', () => {
    const pace = annualGoalPace(3, 12, '2026-07-02');
    expect(pace.remaining).toBe(9);
    expect(pace.percent).toBeCloseTo(0.25);
    // 182 of 365 days elapsed -> expected is 5.98, so 3 is behind.
    expect(pace.onTrack).toBe(false);
    expect(annualGoalPace(7, 12, '2026-07-02').onTrack).toBe(true);
  });

  it('baselines seen achievements once, then marks new ones', () => {
    expect(initializeSeenAchievements(['a', 'b'])).toMatchObject({
      a: expect.any(Number),
      b: expect.any(Number),
    });
    // A second call keeps the baseline instead of re-starring everything.
    expect(initializeSeenAchievements(['a', 'b', 'c'])).not.toHaveProperty('c');
    const seen = markAchievementsSeen(['a', 'c']);
    expect(seen).toMatchObject({
      a: expect.any(Number),
      c: expect.any(Number),
    });
  });

  beforeEach(() => {
    storageReset();
  });
});

let storageValue: unknown;
const storageReset = () => {
  storageValue = undefined;
  getStored.mockReset();
  setStored.mockReset();
  getStored.mockImplementation(() => storageValue);
  setStored.mockImplementation((_key, value) => {
    storageValue = value;
  });
};
