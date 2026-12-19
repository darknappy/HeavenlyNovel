import { MMKVStorage, getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

import type { OpdsSettings } from './types';

const OPDS_SETTINGS_KEY = 'OPDS_SETTINGS';

export const isValidOpdsServerUrl = (value: string): boolean => {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const normalizeOpdsSettings = (settings: OpdsSettings): OpdsSettings => {
  const serverUrl = settings.serverUrl.trim();
  if (!isValidOpdsServerUrl(serverUrl)) {
    throw new Error('Invalid OPDS server URL');
  }
  return {
    serverUrl,
    username: settings.username?.trim() || undefined,
    password: settings.password || undefined,
    syncProgress: settings.syncProgress ?? true,
  };
};

export const getOpdsSettings = (): OpdsSettings | undefined => {
  try {
    const saved = getMMKVObject<OpdsSettings>(OPDS_SETTINGS_KEY);
    if (!saved?.serverUrl?.trim() || !isValidOpdsServerUrl(saved.serverUrl)) {
      return undefined;
    }
    return {
      serverUrl: saved.serverUrl.trim(),
      username: saved.username?.trim() || undefined,
      password: saved.password || undefined,
      syncProgress: saved.syncProgress ?? true,
    };
  } catch {
    return undefined;
  }
};

export const saveOpdsSettings = (settings: OpdsSettings): OpdsSettings => {
  const normalized = normalizeOpdsSettings(settings);
  setMMKVObject(OPDS_SETTINGS_KEY, normalized);
  return normalized;
};

export const clearOpdsSettings = (): void => {
  MMKVStorage.remove(OPDS_SETTINGS_KEY);
};

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** UTF-8 safe base64 without relying on a global btoa. */
export const encodeBase64Utf8 = (value: string): string => {
  const bytes: number[] = [];
  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const first = bytes[i];
    const second = bytes[i + 1];
    const third = bytes[i + 2];
    result += BASE64_ALPHABET[first >> 2];
    result += BASE64_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    result +=
      second === undefined
        ? '='
        : BASE64_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    result += third === undefined ? '=' : BASE64_ALPHABET[third & 0x3f];
  }
  return result;
};

/**
 * `Authorization` value for Basic auth, or undefined when there are no
 * credentials. Kavita API-key URLs need no credentials at all.
 */
export const buildBasicAuthHeader = (
  username?: string,
  password?: string,
): string | undefined => {
  const user = username?.trim();
  if (!user) {
    return undefined;
  }
  return `Basic ${encodeBase64Utf8(`${user}:${password ?? ''}`)}`;
};

export const buildOpdsAuthHeader = (
  settings?: OpdsSettings,
): string | undefined =>
  buildBasicAuthHeader(settings?.username, settings?.password);
