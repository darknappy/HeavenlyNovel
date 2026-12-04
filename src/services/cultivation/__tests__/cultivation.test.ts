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

  it('needs one to two years of reading to reach the maximum level', () => {
    // At 30-45 chapters a day, one to two years is roughly 15,000-30,000
    // chapters; both long serials and short novels end up in that range.
    const oneLongNovel = getCultivationProgress(
      stats({ chaptersRead: 3000, minutesRead: 24_000, completedNovels: 1 }),
    );
    expect(oneLongNovel.level).toBeGreaterThan(40);
    expect(oneLongNovel.isMaxLevel).toBe(false);

    const hundredShortNovels = getCultivationProgress(
      stats({
        chaptersRead: 15_000,
        minutesRead: 120_000,
        completedNovels: 100,
      }),
    );
    expect(hundredShortNovels.level).toBeGreaterThan(75);
    expect(hundredShortNovels.isMaxLevel).toBe(false);

    const thirtyThousandChapters = getCultivationProgress(
      stats({
        chaptersRead: 30_000,
        minutesRead: 240_000,
        completedNovels: 50,
      }),
    );
    expect(thirtyThousandChapters.isMaxLevel).toBe(true);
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
