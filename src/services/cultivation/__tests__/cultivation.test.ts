import {
  calculateXp,
  getCultivationProgress,
  getRealmForLevel,
  levelFromXp,
  MAX_LEVEL,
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
    ).toBe(10 * 250 + 120 * 8 + 2 * 120);
  });

  it('turns XP into levels and clamps at the maximum', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(999)).toBe(1);
    expect(levelFromXp(1000)).toBe(2);
    expect(levelFromXp(999_999)).toBe(MAX_LEVEL);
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
    const progress = getCultivationProgress(stats({ chaptersRead: 1000 }));

    expect(progress.level).toBe(MAX_LEVEL);
    expect(progress.progress).toBe(1);
    expect(progress.isMaxLevel).toBe(true);
  });
});
