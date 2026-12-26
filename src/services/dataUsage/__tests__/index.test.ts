import { setMMKVObject } from '@utils/mmkv/mmkv';

import {
  getDataBudgetMb,
  getDataUsageTotal,
  getMonthlyDataUsage,
  recordDataUsage,
  resetMonthlyDataUsage,
  wouldExceedDataBudget,
} from '../index';

jest.mock('@utils/mmkv/mmkv', () => {
  const data = new Map<string, string>();
  return {
    MMKVStorage: {
      getString: (key: string) => data.get(key),
      set: (key: string, value: string) => {
        data.set(key, value);
      },
      remove: (key: string) => {
        data.delete(key);
      },
      getAllKeys: () => [...data.keys()],
    },
    getMMKVObject: (key: string) => {
      const value = data.get(key);
      return value ? JSON.parse(value) : undefined;
    },
    setMMKVObject: (key: string, value: unknown) => {
      data.set(key, JSON.stringify(value));
    },
  };
});

describe('data usage meter', () => {
  beforeEach(() => {
    resetMonthlyDataUsage();
    setMMKVObject('APP_SETTINGS', {});
  });

  it('records usage per kind and totals it', () => {
    recordDataUsage('downloads', 1000);
    recordDataUsage('translations', 500);
    recordDataUsage('downloads', 250);

    const usage = getMonthlyDataUsage();
    expect(usage.downloads).toBe(1250);
    expect(usage.translations).toBe(500);
    expect(getDataUsageTotal(usage)).toBe(1750);
  });

  it('rolls over to a fresh counter in a new month', () => {
    setMMKVObject('DATA_USAGE_V1', {
      month: '2020-01',
      downloads: 9999,
      translations: 0,
      updates: 0,
      plugins: 0,
      other: 0,
    });

    const usage = getMonthlyDataUsage(new Date(2026, 5, 15));
    expect(usage.month).toBe('2026-06');
    expect(getDataUsageTotal(usage)).toBe(0);
  });

  it('checks the configured budget', () => {
    expect(getDataBudgetMb()).toBe(40);
    setMMKVObject('APP_SETTINGS', { dataBudgetMb: 1 });
    expect(getDataBudgetMb()).toBe(1);

    expect(wouldExceedDataBudget(1024 * 1024)).toBe(false);
    recordDataUsage('downloads', 1024 * 1024);
    expect(wouldExceedDataBudget(1)).toBe(true);
  });

  it('ignores invalid byte counts', () => {
    recordDataUsage('downloads', 0);
    recordDataUsage('downloads', -5);
    recordDataUsage('downloads', Number.NaN);
    expect(getDataUsageTotal()).toBe(0);
  });
});
