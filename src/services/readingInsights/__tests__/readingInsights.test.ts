import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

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
    expect(summary.days[6]).toEqual({ day: '2026-01-07', seconds: 3600 });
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
    expect(getReadingGoals()).toEqual({ dailyMinutes: 30, yearlyNovels: 12 });
  });

  it('clamps stored goals', () => {
    expect(setReadingGoals({ dailyMinutes: 1, yearlyNovels: 0 })).toEqual({
      dailyMinutes: 5,
      yearlyNovels: 1,
    });
    expect(setReadingGoals({ dailyMinutes: 9999 })).toMatchObject({
      dailyMinutes: 480,
    });
  });
});
