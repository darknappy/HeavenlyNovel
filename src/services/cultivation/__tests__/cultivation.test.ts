import {
  calculateXp,
  getCultivationProgress,
  getDailyMissions,
  getRealmForLevel,
  levelFromXp,
  MAX_LEVEL,
  XP_PER_CHAPTER,
  XP_PER_MINUTE,
  xpForLevel,
} from '../index';

const DAILY_MISSION_XP =
  10 * XP_PER_CHAPTER + 30 * XP_PER_MINUTE + XP_PER_CHAPTER;

const stats = (overrides = {}) => ({
  chaptersRead: 0,
  completedNovels: 0,
  minutesRead: 0,
  currentStreak: 0,
  bestStreak: 0,
  ...overrides,
});

describe('cultivation', () => {
  it('applies the reference XP formula', () => {
    expect(
      calculateXp(
        stats({
          chaptersRead: 10,
          minutesRead: 120,
          completedNovels: 2,
        }),
      ),
    ).toBe(10 * 120 + 120 * 4 + 2 * 600);
  });

  it('turns XP into levels and clamps at the maximum', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(xpForLevel(1) - 1)).toBe(1);
    expect(levelFromXp(xpForLevel(1))).toBe(2);
    expect(levelFromXp(500_000_000)).toBe(MAX_LEVEL);
  });

  it('asks for more Qi on every level', () => {
    expect(xpForLevel(2)).toBeGreaterThan(xpForLevel(1));
    expect(xpForLevel(90)).toBeGreaterThan(xpForLevel(40));
  });

  it('needs around three years of reading 100-200 chapters a day', () => {
    // The database only grants chapter XP for the first 40 chapters of each
    // day, while minutes and completed novels keep counting for everything.
    // A dedicated reader also claims the three daily missions every day.
    const afterDays = (
      chaptersPerDay: number,
      days: number,
      novelLength: number,
    ) =>
      stats({
        chaptersRead: Math.min(chaptersPerDay, 40) * days,
        minutesRead: chaptersPerDay * 3 * days,
        completedNovels: Math.floor((chaptersPerDay * days) / novelLength),
        bonusXp: DAILY_MISSION_XP * days,
      });

    const oneYear = getCultivationProgress(afterDays(100, 365, 400));
    expect(oneYear.isMaxLevel).toBe(false);
    expect(oneYear.level).toBeGreaterThan(55);

    const twoYearsAt200 = getCultivationProgress(afterDays(200, 730, 400));
    expect(twoYearsAt200.isMaxLevel).toBe(false);

    const threeYearsAt100 = getCultivationProgress(afterDays(100, 1095, 400));
    expect(threeYearsAt100.isMaxLevel).toBe(false);
    expect(threeYearsAt100.level).toBeGreaterThanOrEqual(85);

    const threeYearsAt200 = getCultivationProgress(afterDays(200, 1095, 400));
    expect(threeYearsAt200.isMaxLevel).toBe(true);

    const shortNovels = getCultivationProgress(afterDays(150, 1095, 100));
    expect(shortNovels.isMaxLevel).toBe(true);

    const longNovels = getCultivationProgress(afterDays(150, 1095, 3000));
    expect(longNovels.level).toBeGreaterThanOrEqual(85);
  });

  it('pays daily missions according to the same XP rates', () => {
    const missions = getDailyMissions(10, 30);
    expect(missions).toHaveLength(3);
    expect(missions.every(mission => mission.completed)).toBe(true);
    expect(missions[0].rewardXp).toBe(10 * XP_PER_CHAPTER);
    expect(missions[1].rewardXp).toBe(30 * XP_PER_MINUTE);
    expect(missions[2].rewardXp).toBe(XP_PER_CHAPTER);
    expect(getDailyMissions(0, 0).some(mission => mission.completed)).toBe(
      false,
    );
  });

  it('maps levels to realms', () => {
    expect(getRealmForLevel(1).name).toBe('Alma Naciente');
    expect(getRealmForLevel(45).name).toBe('Núcleo Dorado');
    expect(getRealmForLevel(MAX_LEVEL).name).toBe('Gran Ascensión');
  });

  it('generates more than five hundred cultivation achievements', () => {
    const progress = getCultivationProgress(stats());
    expect(progress.achievements.length).toBeGreaterThanOrEqual(500);
    expect(
      new Set(progress.achievements.map(achievement => achievement.id)).size,
    ).toBe(progress.achievements.length);
    expect(
      new Set(progress.achievements.map(achievement => achievement.category)),
    ).toEqual(new Set(['chapters', 'minutes', 'novels', 'streak', 'level']));
  });

  it('unlocks achievements from local stats', () => {
    const progress = getCultivationProgress(
      stats({ chaptersRead: 100, completedNovels: 2, minutesRead: 600 }),
    );
    const unlocked = progress.achievements
      .filter(achievement => achievement.unlocked)
      .map(achievement => achievement.id);

    expect(unlocked).toEqual(
      expect.arrayContaining([
        'chapters-1',
        'chapters-25',
        'chapters-100',
        'novels-1',
        'minutes-600',
      ]),
    );
    expect(unlocked).not.toContain('novels-5');
  });

  it('keeps progress at 100% once the maximum level is reached', () => {
    const progress = getCultivationProgress(stats({ chaptersRead: 2_000_000 }));

    expect(progress.level).toBe(MAX_LEVEL);
    expect(progress.progress).toBe(1);
    expect(progress.isMaxLevel).toBe(true);
  });

  it('advances slowly: a single chapter no longer grants a level', () => {
    expect(getCultivationProgress(stats({ chaptersRead: 1 })).level).toBe(1);
    expect(getCultivationProgress(stats({ chaptersRead: 3 })).level).toBe(1);
  });
});
