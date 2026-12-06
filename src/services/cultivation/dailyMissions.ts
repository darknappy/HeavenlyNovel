import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

import type { CultivationMission } from './index';

const DAILY_MISSIONS_KEY = 'CULTIVATION_DAILY_MISSIONS';

export interface DailyMissionState {
  day: string;
  claimed: string[];
  bonusXp: number;
}

const getLocalDayKey = (date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Claimed daily missions add permanent Qi, while the claimed list resets when
 * the local day changes so each day has a fresh set of rewards.
 */
export const getDailyMissionState = (): DailyMissionState => {
  const stored = getMMKVObject<Partial<DailyMissionState>>(DAILY_MISSIONS_KEY);
  const day = getLocalDayKey();
  const bonusXp =
    typeof stored?.bonusXp === 'number' && Number.isFinite(stored.bonusXp)
      ? stored.bonusXp
      : 0;

  if (!stored || stored.day !== day) {
    return { day, claimed: [], bonusXp };
  }

  return {
    day,
    claimed: Array.isArray(stored.claimed) ? stored.claimed : [],
    bonusXp,
  };
};

export const claimDailyMissionReward = (
  mission: CultivationMission,
): DailyMissionState => {
  const state = getDailyMissionState();
  if (!mission.completed || state.claimed.includes(mission.id)) {
    return state;
  }

  const next: DailyMissionState = {
    ...state,
    claimed: [...state.claimed, mission.id],
    bonusXp: state.bonusXp + mission.rewardXp,
  };
  setMMKVObject(DAILY_MISSIONS_KEY, next);
  return next;
};
