import { fetchWithTimeout } from '@services/translation/utils';
import { MMKVStorage, getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

import { md5Hex, md5HexOfString } from './md5';

/**
 * KOReader kosync client (the protocol used by KOReader on Kobo/e-ink and
 * the self-hostable sync server). Authentication follows KOSyncClient.lua:
 * header `x-auth-user` + `x-auth-key` where the key is md5(password).
 * The document identifier is KOReader's partial MD5 checksum: MD5 of the
 * first megabyte of the book file, so the same EPUB/PDF syncs across
 * devices regardless of file name or location.
 */

export const KOSYNC_DEFAULT_SERVER = 'https://sync.koreader.rocks';
export const KOSYNC_HASH_BYTES = 1024 * 1024;

export interface KosyncSettings {
  serverUrl: string;
  username?: string;
  /** md5(password) hex — what KOReader sends as x-auth-key. */
  userKey?: string;
  enabled: boolean;
}

export interface KosyncProgress {
  document: string;
  percentage: number;
  progress?: string;
  device?: string;
  deviceId?: string;
  timestamp?: number;
}

type FetchFn = (
  url: string,
  init?: RequestInit,
  timeoutMs?: number,
) => Promise<Response>;

const defaultFetch: FetchFn = (url, init, timeoutMs) =>
  fetchWithTimeout(url, init ?? {}, timeoutMs ?? 15000);

const SETTINGS_KEY = 'KOSYNC_SETTINGS';
const BOOK_HASHES_KEY = 'KOSYNC_BOOK_HASHES';
const DEVICE_ID_KEY = 'KOSYNC_DEVICE_ID';

export const normalizeKosyncServerUrl = (value: string): string =>
  value.trim().replace(/\/+$/, '');

export const isValidKosyncServerUrl = (value: string): boolean => {
  try {
    const url = new URL(normalizeKosyncServerUrl(value));
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const getKosyncSettings = (): KosyncSettings | undefined => {
  try {
    const saved = getMMKVObject<KosyncSettings>(SETTINGS_KEY);
    if (!saved?.serverUrl || !isValidKosyncServerUrl(saved.serverUrl)) {
      return undefined;
    }
    return {
      serverUrl: normalizeKosyncServerUrl(saved.serverUrl),
      username: saved.username?.trim() || undefined,
      userKey: saved.userKey || undefined,
      enabled: saved.enabled === true,
    };
  } catch {
    return undefined;
  }
};

export const saveKosyncSettings = (
  settings: KosyncSettings,
): KosyncSettings => {
  const normalized: KosyncSettings = {
    serverUrl: normalizeKosyncServerUrl(settings.serverUrl),
    username: settings.username?.trim() || undefined,
    userKey: settings.userKey || undefined,
    enabled: settings.enabled === true,
  };
  setMMKVObject(SETTINGS_KEY, normalized);
  return normalized;
};

export const clearKosyncSettings = (): void => {
  MMKVStorage.remove(SETTINGS_KEY);
};

export const kosyncUserKeyForPassword = (password: string): string =>
  md5HexOfString(password);

/** KOReader's document digest for in-memory bytes (first megabyte). */
export const kosyncDocumentHash = (bytes: Uint8Array): string =>
  md5Hex(bytes.subarray(0, KOSYNC_HASH_BYTES));

const readBookHashes = (): Record<string, string> => {
  try {
    return getMMKVObject<Record<string, string>>(BOOK_HASHES_KEY) ?? {};
  } catch {
    return {};
  }
};

export const registerKosyncDocument = (novelId: number, hash: string): void => {
  if (!hash) {
    return;
  }
  const hashes = readBookHashes();
  hashes[String(novelId)] = hash;
  setMMKVObject(BOOK_HASHES_KEY, hashes);
};

export const getKosyncDocumentHash = (novelId: number): string | undefined =>
  readBookHashes()[String(novelId)];

export const removeKosyncDocument = (novelId: number): void => {
  const hashes = readBookHashes();
  if (!(String(novelId) in hashes)) {
    return;
  }
  delete hashes[String(novelId)];
  setMMKVObject(BOOK_HASHES_KEY, hashes);
};

export const getKosyncDeviceId = (): string => {
  const existing = getMMKVObject<string>(DEVICE_ID_KEY);
  if (existing) {
    return existing;
  }
  const generated = `heavenly-${Date.now().toString(36)}-${Math.floor(
    Math.random() * 0xffffffff,
  ).toString(16)}`;
  setMMKVObject(DEVICE_ID_KEY, generated);
  return generated;
};

const authHeaders = (settings: KosyncSettings): Record<string, string> => ({
  Accept: 'application/vnd.koreader.v1+json',
  ...(settings.username ? { 'x-auth-user': settings.username } : {}),
  ...(settings.userKey ? { 'x-auth-key': settings.userKey } : {}),
});

export const authorizeKosync = async (
  settings: KosyncSettings,
  fetchFn: FetchFn = defaultFetch,
): Promise<boolean> => {
  const response = await fetchFn(
    `${normalizeKosyncServerUrl(settings.serverUrl)}/users/auth`,
    { headers: authHeaders(settings) },
  );
  return response.status === 200;
};

export const registerKosyncUser = async (
  serverUrl: string,
  username: string,
  password: string,
  fetchFn: FetchFn = defaultFetch,
): Promise<boolean> => {
  const response = await fetchFn(
    `${normalizeKosyncServerUrl(serverUrl)}/users/create`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.koreader.v1+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username, password }),
    },
  );
  return response.status === 201 || response.status === 402;
};

export const getKosyncProgress = async (
  documentHash: string,
  settings: KosyncSettings,
  fetchFn: FetchFn = defaultFetch,
): Promise<KosyncProgress | undefined> => {
  const response = await fetchFn(
    `${normalizeKosyncServerUrl(
      settings.serverUrl,
    )}/syncs/progress/${encodeURIComponent(documentHash)}`,
    { headers: authHeaders(settings) },
  );
  if (!response.ok) {
    return undefined;
  }
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const nested =
    body.progress && typeof body.progress === 'object'
      ? (body.progress as Record<string, unknown>)
      : {};
  const percentage = Number(body.percentage ?? nested.percentage);
  if (!Number.isFinite(percentage)) {
    return undefined;
  }
  const pickString = (...values: unknown[]): string | undefined => {
    const found = values.find(value => typeof value === 'string' && value);
    return found ? String(found) : undefined;
  };
  const timestamp = Number(body.timestamp ?? nested.timestamp);
  return {
    document: documentHash,
    percentage,
    progress:
      typeof body.progress === 'string'
        ? body.progress
        : pickString(nested.progress),
    device: pickString(body.device, nested.device),
    deviceId: pickString(body.device_id, body.deviceId, nested.device_id),
    timestamp: Number.isFinite(timestamp) ? timestamp : undefined,
  };
};

export const updateKosyncProgress = async (
  progress: Omit<KosyncProgress, 'document'> & { document: string },
  settings: KosyncSettings,
  fetchFn: FetchFn = defaultFetch,
): Promise<boolean> => {
  const response = await fetchFn(
    `${normalizeKosyncServerUrl(settings.serverUrl)}/syncs/progress`,
    {
      method: 'PUT',
      headers: {
        ...authHeaders(settings),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        document: progress.document,
        progress: String(progress.progress ?? ''),
        percentage: progress.percentage,
        device: progress.device ?? 'Heavenly Novel',
        device_id: progress.deviceId ?? getKosyncDeviceId(),
      }),
    },
  );
  return response.status === 200 || response.status === 202;
};
