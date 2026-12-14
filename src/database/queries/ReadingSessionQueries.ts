import { asc } from 'drizzle-orm';
import dayjs from 'dayjs';

import { dbManager } from '@database/db';
import { readingSessionSchema } from '@database/schema';

export interface ReadingDay {
  day: string;
  seconds: number;
}

export interface ReadingActivity {
  /** The last 12 weeks, oldest first, including days with no reading. */
  days: ReadingDay[];
  totalSeconds: number;
  todaySeconds: number;
  last7Seconds: number;
  currentStreak: number;
  bestStreak: number;
}

const HEATMAP_DAYS = 84;
const MS_PER_SECOND = 1000;

/** Every recorded day, oldest first, including days with no reading time. */
export const getAllReadingDays = async (): Promise<ReadingDay[]> => {
  const rows = await dbManager
    .select()
    .from(readingSessionSchema)
    .orderBy(asc(readingSessionSchema.day))
    .all();

  return rows.map(row => ({
    day: row.day,
    seconds: row.milliseconds / MS_PER_SECOND,
  }));
};

export const getReadingActivity = async (): Promise<ReadingActivity> => {
  const rows = await dbManager
    .select()
    .from(readingSessionSchema)
    .orderBy(asc(readingSessionSchema.day))
    .all();

  const byDay = new Map(
    rows.map(row => [row.day, row.milliseconds / MS_PER_SECOND]),
  );
  const today = dayjs();
  const todayKey = today.format('YYYY-MM-DD');

  const days: ReadingDay[] = [];
  let last7Seconds = 0;
  for (let offset = HEATMAP_DAYS - 1; offset >= 0; offset--) {
    const day = today.subtract(offset, 'day').format('YYYY-MM-DD');
    const seconds = byDay.get(day) ?? 0;
    days.push({ day, seconds });
    if (offset < 7) {
      last7Seconds += seconds;
    }
  }

  const hasReading = (day: string) => (byDay.get(day) ?? 0) > 0;
  let cursor = today;
  if (!hasReading(todayKey)) {
    // A streak is not broken until the day is over.
    cursor = today.subtract(1, 'day');
  }
  let currentStreak = 0;
  while (hasReading(cursor.format('YYYY-MM-DD'))) {
    currentStreak++;
    cursor = cursor.subtract(1, 'day');
  }

  let bestStreak = 0;
  let run = 0;
  let previousDay: string | undefined;
  for (const row of rows) {
    if (row.milliseconds <= 0) {
      continue;
    }
    const isConsecutive =
      previousDay !== undefined &&
      dayjs(row.day).diff(dayjs(previousDay), 'day') === 1;
    run = isConsecutive ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    previousDay = row.day;
  }

  return {
    days,
    totalSeconds: rows.reduce(
      (total, row) => total + row.milliseconds / MS_PER_SECOND,
      0,
    ),
    todaySeconds: byDay.get(todayKey) ?? 0,
    last7Seconds,
    currentStreak,
    bestStreak,
  };
};
