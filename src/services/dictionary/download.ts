import { Directory, Paths } from 'expo-file-system';

import NativeZipArchive from '@modules/native-zip-archive';
import { downloadFile } from '@plugins/helpers/fetch';
import { fetchWithTimeout } from '@services/translation/utils';

import {
  importLocalDictionaryFromDirectory,
  type DictionaryImportResult,
} from './index';

export type DictionaryDownloadResult =
  | DictionaryImportResult
  | { status: 'unsupported-format' };

export const parseContentLength = (value: string | null): number | null => {
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Size of a remote file via HEAD, or null when the server does not declare
 * it. Only called from the explicit "check size" tap in the UI.
 */
export const getRemoteSize = async (url: string): Promise<number | null> => {
  try {
    const response = await fetchWithTimeout(url, { method: 'HEAD' }, 15000);
    return parseContentLength(response.headers.get('content-length'));
  } catch {
    return null;
  }
};

export const classifyDictionaryUrl = (
  url: string,
): 'zip' | 'text' | 'unsupported' => {
  let pathname: string;
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    return 'unsupported';
  }
  if (pathname.endsWith('.zip')) {
    return 'zip';
  }
  if (pathname.endsWith('.txt') || pathname.endsWith('.tsv')) {
    return 'text';
  }
  return 'unsupported';
};

const toNativePath = (uri: string): string => {
  const withoutScheme = uri.startsWith('file://') ? uri.slice(7) : uri;
  try {
    return decodeURIComponent(withoutScheme);
  } catch {
    return withoutScheme;
  }
};

const deleteQuietly = (directory: Directory): void => {
  try {
    if (directory.exists) {
      directory.delete();
    }
  } catch {
    // Cache cleanup is best-effort.
  }
};

/**
 * Downloads a dictionary from a direct link and imports it. Nothing is
 * bundled in the app and nothing downloads until the user confirms the
 * size in the UI. Supports .zip archives containing StarDict files and
 * plain .txt/.tsv dictionaries.
 */
export const downloadDictionaryFromUrl = async (
  url: string,
): Promise<DictionaryDownloadResult> => {
  const kind = classifyDictionaryUrl(url);
  if (kind === 'unsupported') {
    return { status: 'unsupported-format' };
  }

  const tempDir = new Directory(
    Paths.cache,
    `dictionary-download-${Date.now()}`,
  );
  tempDir.create({ intermediates: true, idempotent: true });

  try {
    if (kind === 'zip') {
      await NativeZipArchive.remoteUnzip(toNativePath(tempDir.uri), url, {});
    } else {
      const rawName = decodeURIComponent(
        new URL(url).pathname.split('/').filter(Boolean).pop() ?? '',
      ).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileName = rawName || 'dictionary.txt';
      await downloadFile(url, toNativePath(`${tempDir.uri}/${fileName}`));
    }
    return await importLocalDictionaryFromDirectory(tempDir);
  } finally {
    deleteQuietly(tempDir);
  }
};
