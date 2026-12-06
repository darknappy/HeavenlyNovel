import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

import {
  claimDailyMissionReward,
  getDailyMissionState,
  type DailyMissionState,
} from '../dailyMissions';
import type { CultivationMission } from '../index';

jest.mock('@utils/mmkv/mmkv', () => ({
  getMMKVObject: jest.fn(),
  setMMKVObject: jest.fn(),
}));

const getStored = jest.mocked(getMMKVObject);
const setStored = jest.mocked(setMMKVObject);

const mission = (overrides: Partial<CultivationMission> = {}) =>
  ({
    id: 'daily-chapters',
    title: 'Refinar el Qi',
    description: 'Lee 10 capítulos hoy.',
    current: 10,
    target: 10,
    rewardXp: 1200,
    completed: true,
    ...overrides,
  } satisfies CultivationMission);

describe('daily mission rewards', () => {
  let storage: DailyMissionState | undefined;

  beforeEach(() => {
    storage = undefined;
    getStored.mockReset();
    setStored.mockReset();
    getStored.mockImplementation(() => storage);
    setStored.mockImplementation((_key, value) => {
      storage = value as DailyMissionState;
    });
    jest.useFakeTimers().setSystemTime(new Date('2026-12-05T12:00:00'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts a fresh day without losing the accumulated bonus', () => {
    storage = {
      day: '2026-12-04',
      claimed: ['daily-chapters'],
      bonusXp: 1200,
    };
    expect(getDailyMissionState()).toEqual({
      day: '2026-12-05',
      claimed: [],
      bonusXp: 1200,
    });
  });

  it('claims a completed mission only once', () => {
    const first = claimDailyMissionReward(mission());
    expect(first.claimed).toEqual(['daily-chapters']);
    expect(first.bonusXp).toBe(1200);

    const second = claimDailyMissionReward(mission());
    expect(second).toEqual(first);
    expect(setStored).toHaveBeenCalledTimes(1);
  });

  it('does not pay a mission that is not complete', () => {
    const result = claimDailyMissionReward(mission({ completed: false }));
    expect(result.bonusXp).toBe(0);
    expect(result.claimed).toEqual([]);
    expect(setStored).not.toHaveBeenCalled();
  });
});
