import NativeFile from '@modules/native-file';
import { downloadFile } from '@plugins/helpers/fetch';
import { fetchWithTimeout } from '@services/translation/utils';
import { recordDataUsage } from '@services/dataUsage';

import { classifyOpdsDownload, parseOpdsFeed, resolveOpdsUrl } from './parse';
import { buildOpdsAuthHeader, getOpdsSettings } from './settings';
import type {
  OpdsDownloadLink,
  OpdsDownloadedFile,
  OpdsEntry,
  OpdsFeed,
  OpdsSettings,
} from './types';

export const OPDS_TIMEOUT_MS = 30000;
const OPDS_HEAD_TIMEOUT_MS = 15000;

const resolveSettings = (settings?: OpdsSettings): OpdsSettings | undefined =>
  settings ?? getOpdsSettings();

const requestHeaders = (settings?: OpdsSettings): Record<string, string> => {
  const auth = buildOpdsAuthHeader(resolveSettings(settings));
  return {
    Accept:
      'application/atom+xml;profile=opds-catalog, application/atom+xml, application/xml;q=0.9, */*;q=0.8',
    ...(auth ? { Authorization: auth } : {}),
  };
};

/**
 * Fetches and parses an OPDS feed. Relative hrefs are resolved against the
 * feed URL. Error messages never include the URL: Kavita URLs carry the API
 * key in the path.
 */
export const fetchFeed = async (
  url: string,
  settings?: OpdsSettings,
): Promise<OpdsFeed> => {
  const response = await fetchWithTimeout(
    url,
    { headers: requestHeaders(settings) },
    OPDS_TIMEOUT_MS,
  );
  if (!response.ok) {
    throw new Error(`OPDS server responded with HTTP ${response.status}`);
  }
  const xmlText = await response.text();
  return parseOpdsFeed(xmlText, url);
};

export const buildOpdsSearchUrl = (template: string, term: string): string =>
  template.replace(/\{searchTerms\}/g, encodeURIComponent(term.trim()));

export const searchOpdsFeed = async (
  template: string,
  term: string,
  settings?: OpdsSettings,
): Promise<OpdsFeed> => fetchFeed(buildOpdsSearchUrl(template, term), settings);

export const parseOpdsContentLength = (value: string | null): number | null => {
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/** Size of a remote book via HEAD, or null when the server does not say. */
export const getOpdsRemoteSize = async (
  url: string,
  settings?: OpdsSettings,
): Promise<number | null> => {
  try {
    const response = await fetchWithTimeout(
      url,
      { method: 'HEAD', headers: requestHeaders(settings) },
      OPDS_HEAD_TIMEOUT_MS,
    );
    return parseOpdsContentLength(response.headers.get('content-length'));
  } catch {
    return null;
  }
};

/** Preferred download for an entry: EPUB first, then PDF. */
export const pickOpdsDownload = (
  entry: OpdsEntry,
): OpdsDownloadLink | undefined =>
  entry.downloads.find(link => classifyOpdsDownload(link) === 'epub') ??
  entry.downloads.find(link => classifyOpdsDownload(link) === 'pdf') ??
  entry.downloads[0];

const sanitizeFilenameBase = (value: string): string =>
  value
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .slice(0, 120)
    .trim();

const decodeSegment = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export const getOpdsDownloadFilename = (
  entry: OpdsEntry,
  download: OpdsDownloadLink,
): string => {
  const kind = classifyOpdsDownload(download) ?? 'epub';
  let basename = '';
  try {
    basename =
      new URL(download.href).pathname.split('/').filter(Boolean).pop() ?? '';
  } catch {
    basename =
      download.href.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
  }
  let base = sanitizeFilenameBase(
    decodeSegment(basename).replace(/\.(epub|pdf)$/i, ''),
  );
  if (
    !base ||
    base.toLowerCase() === 'download' ||
    /^books?$/i.test(base) ||
    /^\d+$/.test(base)
  ) {
    base = sanitizeFilenameBase(entry.title);
  }
  if (!base) {
    base = 'opds-book';
  }
  return `${base}.${kind}`;
};

/**
 * Downloads an entry's EPUB/PDF into the app cache and returns it ready for
 * the local import pipeline (`importEpub` / `importPdf`).
 */
export const downloadEntry = async (
  entry: OpdsEntry,
  download: OpdsDownloadLink,
  settings?: OpdsSettings,
): Promise<OpdsDownloadedFile> => {
  if (!download.href?.trim()) {
    throw new Error('OPDS download link has no URL');
  }
  const kind = classifyOpdsDownload(download);
  if (!kind) {
    throw new Error('Unsupported OPDS download format (only EPUB/PDF)');
  }
  const filename = getOpdsDownloadFilename(entry, download);
  const mime =
    download.type?.split(';')[0].trim() ||
    (kind === 'pdf' ? 'application/pdf' : 'application/epub+zip');
  const cacheDir = `${NativeFile.ExternalCachesDirectoryPath}/opds`;
  await NativeFile.mkdir(cacheDir);
  const destPath = `${cacheDir}/${filename}`;
  const auth = buildOpdsAuthHeader(resolveSettings(settings));
  await downloadFile(
    resolveOpdsUrl(download.href),
    destPath,
    auth ? { headers: { Authorization: auth } } : undefined,
  );
  const downloadedBytes = await NativeFile.fileSize(destPath).catch(() => 0);
  recordDataUsage('downloads', downloadedBytes);
  return {
    uri: destPath.startsWith('file://') ? destPath : `file://${destPath}`,
    filename,
    mime,
  };
};
