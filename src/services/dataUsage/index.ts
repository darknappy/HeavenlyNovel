import { MMKVStorage, getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

export type DataUsageKind =
  | 'downloads'
  | 'translations'
  | 'updates'
  | 'plugins'
  | 'other';

export interface MonthlyDataUsage {
  /** YYYY-MM */
  month: string;
  downloads: number;
  translations: number;
  updates: number;
  plugins: number;
  other: number;
}

const USAGE_KEY = 'DATA_USAGE_V1';
// Same key as APP_SETTINGS in useSettings; read directly to avoid pulling
// the whole settings module (and its native deps) into background services.
const APP_SETTINGS_KEY = 'APP_SETTINGS';
export const DEFAULT_DATA_BUDGET_MB = 40;

const emptyUsage = (month: string): MonthlyDataUsage => ({
  month,
  downloads: 0,
  translations: 0,
  updates: 0,
  plugins: 0,
  other: 0,
});

const currentMonth = (now = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

export const getMonthlyDataUsage = (now = new Date()): MonthlyDataUsage => {
  const month = currentMonth(now);
  try {
    const stored = getMMKVObject<MonthlyDataUsage>(USAGE_KEY);
    if (stored?.month === month) {
      return { ...emptyUsage(month), ...stored, month };
    }
  } catch {
    // Fall through to a fresh counter.
  }
  return emptyUsage(month);
};

export const recordDataUsage = (kind: DataUsageKind, bytes: number): void => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return;
  }
  try {
    const usage = getMonthlyDataUsage();
    usage[kind] += Math.round(bytes);
    setMMKVObject(USAGE_KEY, usage);
  } catch {
    // Metering must never break the feature it measures.
  }
};

export const getDataUsageTotal = (usage = getMonthlyDataUsage()): number =>
  usage.downloads +
  usage.translations +
  usage.updates +
  usage.plugins +
  usage.other;

export const getDataBudgetMb = (): number => {
  try {
    const settings = getMMKVObject<{ dataBudgetMb?: number }>(APP_SETTINGS_KEY);
    const budget = settings?.dataBudgetMb;
    return typeof budget === 'number' && budget > 0
      ? budget
      : DEFAULT_DATA_BUDGET_MB;
  } catch {
    return DEFAULT_DATA_BUDGET_MB;
  }
};

export const getDataUsageBudgetBytes = (): number =>
  getDataBudgetMb() * 1024 * 1024;

export const wouldExceedDataBudget = (additionalBytes: number): boolean =>
  getDataUsageTotal() + Math.max(0, additionalBytes) >
  getDataUsageBudgetBytes();

export const estimateTextBytes = (text: string): number => {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length;
  }
};

export const formatDataBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const resetMonthlyDataUsage = (): void => {
  try {
    MMKVStorage.remove(USAGE_KEY);
  } catch {
    // Nothing to reset when storage is unavailable.
  }
};
