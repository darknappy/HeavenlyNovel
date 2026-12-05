import {
  calculateXp,
  getCultivationProgress,
  getRealmForLevel,
  levelFromXp,
  MAX_LEVEL,
  xpForLevel,
} from '../index';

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
    const afterDays = (
      chaptersPerDay: number,
      days: number,
      novelLength: number,
    ) =>
      stats({
        chaptersRead: Math.min(chaptersPerDay, 40) * days,
        minutesRead: chaptersPerDay * 3 * days,
        completedNovels: Math.floor((chaptersPerDay * days) / novelLength),
      });

    const oneYear = getCultivationProgress(afterDays(100, 365, 400));
    expect(oneYear.isMaxLevel).toBe(false);
    expect(oneYear.level).toBeGreaterThan(55);

    const threeYearsAt100 = getCultivationProgress(afterDays(100, 1095, 400));
    expect(threeYearsAt100.isMaxLevel).toBe(false);
    expect(threeYearsAt100.level).toBeGreaterThanOrEqual(85);

    const threeYearsAt200 = getCultivationProgress(afterDays(200, 1095, 400));
    expect(threeYearsAt200.isMaxLevel).toBe(true);

    const shortNovels = getCultivationProgress(afterDays(150, 1095, 100));
    expect(shortNovels.isMaxLevel).toBe(true);

    const longNovels = getCultivationProgress(afterDays(150, 1095, 3000));
    expect(longNovels.level).toBeGreaterThanOrEqual(90);
  });

  it('maps levels to realms', () => {
    expect(getRealmForLevel(1).name).toBe('Alma Naciente');
    expect(getRealmForLevel(45).name).toBe('Núcleo Dorado');
    expect(getRealmForLevel(MAX_LEVEL).name).toBe('Gran Ascensión');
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
        'first-chapter',
        'twenty-five-chapters',
        'hundred-chapters',
        'first-novel',
        'ten-hours',
      ]),
    );
    expect(unlocked).not.toContain('five-novels');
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
