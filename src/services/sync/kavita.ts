import { fetchWithTimeout } from '@services/translation/utils';
import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

import type { OpdsEntry, OpdsDownloadLink } from '@services/opds/types';

/**
 * Kavita API client for progress/rating sync.
 *
 * The user's OPDS URL already carries their Kavita API key
 * (`/api/Opds/<apiKey>/`), and Kavita accepts that key as `?apiKey=` on its
 * REST endpoints. OPDS chapter download URLs embed the ids we need:
 * `/api/Opds/<key>/series/<seriesId>/volume/<volumeId>/chapter/<chapterId>/download/<file>`.
 */

export interface KavitaBookLink {
  /** Origin + path prefix of the Kavita `/api` base, without trailing slash. */
  apiBase: string;
  apiKey: string;
  seriesId: number;
  volumeId?: number;
  chapterId: number;
  libraryId?: number;
  /** Total pages of the Kavita chapter, cached from chapter-info. */
  pages?: number;
}

export interface KavitaServerRef {
  apiBase: string;
  apiKey: string;
}

type FetchFn = (
  url: string,
  init?: RequestInit,
  timeoutMs?: number,
) => Promise<Response>;

const defaultFetch: FetchFn = (url, init, timeoutMs) =>
  fetchWithTimeout(url, init ?? {}, timeoutMs ?? 15000);

const BOOK_LINKS_KEY = 'KAVITA_BOOK_LINKS';

export const parseKavitaServerUrl = (
  serverUrl: string,
): KavitaServerRef | undefined => {
  try {
    const url = new URL(serverUrl.trim());
    const match = /^(.*)\/api\/opds\/([^/]+)\/?$/i.exec(url.pathname);
    if (!match) {
      return undefined;
    }
    const prefix = match[1].replace(/\/+$/, '');
    const apiKey = decodeURIComponent(match[2]);
    if (!apiKey) {
      return undefined;
    }
    return { apiBase: `${url.origin}${prefix}/api`, apiKey };
  } catch {
    return undefined;
  }
};

const NUMBER_SEGMENT =
  /\/series\/(\d+)(?:\/volume\/(\d+))?(?:\/chapter\/(\d+))?/;

export const extractKavitaBookLink = (
  entry: OpdsEntry,
  download: OpdsDownloadLink,
  serverUrl: string,
): KavitaBookLink | undefined => {
  const server = parseKavitaServerUrl(serverUrl);
  if (!server) {
    return undefined;
  }
  const candidates = [
    download.href,
    entry.navigationUrl,
    entry.id,
    ...entry.links.map(link => link.href),
  ];
  let seriesId: number | undefined;
  let volumeId: number | undefined;
  let chapterId: number | undefined;
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    let path = candidate;
    try {
      path = new URL(candidate).pathname;
    } catch {
      // Relative href: use as-is.
    }
    const match = NUMBER_SEGMENT.exec(decodeURIComponent(path));
    if (!match) {
      continue;
    }
    seriesId ??= Number.parseInt(match[1], 10);
    volumeId ??= match[2] ? Number.parseInt(match[2], 10) : undefined;
    chapterId ??= match[3] ? Number.parseInt(match[3], 10) : undefined;
    if (chapterId !== undefined) {
      break;
    }
  }
  if (seriesId === undefined || chapterId === undefined) {
    return undefined;
  }
  return { ...server, seriesId, volumeId, chapterId };
};

const readBookLinks = (): Record<string, KavitaBookLink> => {
  try {
    return getMMKVObject<Record<string, KavitaBookLink>>(BOOK_LINKS_KEY) ?? {};
  } catch {
    return {};
  }
};

export const saveKavitaBookLink = (
  novelId: number,
  link: KavitaBookLink,
): void => {
  const links = readBookLinks();
  links[String(novelId)] = link;
  setMMKVObject(BOOK_LINKS_KEY, links);
};

export const getKavitaBookLink = (
  novelId: number,
): KavitaBookLink | undefined => readBookLinks()[String(novelId)];

export const removeKavitaBookLink = (novelId: number): void => {
  const links = readBookLinks();
  if (!(String(novelId) in links)) {
    return;
  }
  delete links[String(novelId)];
  setMMKVObject(BOOK_LINKS_KEY, links);
};

const kavitaUrl = (link: KavitaBookLink, path: string): string =>
  `${link.apiBase}${path}${
    path.includes('?') ? '&' : '?'
  }apiKey=${encodeURIComponent(link.apiKey)}`;

interface KavitaChapterInfo {
  pages?: number;
  volumeId?: number;
  libraryId?: number;
  seriesId?: number;
}

export const getKavitaChapterInfo = async (
  link: KavitaBookLink,
  fetchFn: FetchFn = defaultFetch,
): Promise<KavitaChapterInfo> => {
  const response = await fetchFn(
    kavitaUrl(link, `/Reader/chapter-info?chapterId=${link.chapterId}`),
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(
      `Kavita chapter-info responded with HTTP ${response.status}`,
    );
  }
  const body = (await response.json()) as Record<string, unknown>;
  const number = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  return {
    pages: number(body.pages),
    volumeId: number(body.volumeId),
    libraryId: number(body.libraryId),
    seriesId: number(body.seriesId),
  };
};

const ensureChapterInfo = async (
  novelId: number,
  link: KavitaBookLink,
  fetchFn: FetchFn,
): Promise<KavitaBookLink> => {
  if (link.pages && link.volumeId && link.libraryId) {
    return link;
  }
  const info = await getKavitaChapterInfo(link, fetchFn);
  const updated: KavitaBookLink = {
    ...link,
    pages: info.pages ?? link.pages,
    volumeId: info.volumeId ?? link.volumeId,
    libraryId: info.libraryId ?? link.libraryId,
    seriesId: info.seriesId ?? link.seriesId,
  };
  saveKavitaBookLink(novelId, updated);
  return updated;
};

/** Reading progress inside the Kavita chapter, as a 0..1 ratio. */
export const getKavitaChapterProgress = async (
  novelId: number,
  link: KavitaBookLink,
  fetchFn: FetchFn = defaultFetch,
): Promise<number | undefined> => {
  const resolved = await ensureChapterInfo(novelId, link, fetchFn);
  const response = await fetchFn(
    kavitaUrl(resolved, `/Reader/get-progress?chapterId=${resolved.chapterId}`),
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    return undefined;
  }
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const pageNum = body.pageNum;
  if (typeof pageNum !== 'number' || !resolved.pages) {
    return undefined;
  }
  return Math.min(1, Math.max(0, pageNum / resolved.pages));
};

export const updateKavitaChapterProgress = async (
  novelId: number,
  link: KavitaBookLink,
  ratio: number,
  fetchFn: FetchFn = defaultFetch,
): Promise<boolean> => {
  const resolved = await ensureChapterInfo(novelId, link, fetchFn);
  if (!resolved.pages || !resolved.volumeId || !resolved.libraryId) {
    return false;
  }
  const pageNum = Math.round(Math.min(1, Math.max(0, ratio)) * resolved.pages);
  const response = await fetchFn(kavitaUrl(resolved, '/Reader/progress'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      volumeId: resolved.volumeId,
      chapterId: resolved.chapterId,
      pageNum,
      seriesId: resolved.seriesId,
      libraryId: resolved.libraryId,
    }),
  });
  return response.ok;
};

/** The logged-in user's own rating for the series (0 when unset). */
export const getKavitaSeriesRating = async (
  link: KavitaBookLink,
  fetchFn: FetchFn = defaultFetch,
): Promise<number | undefined> => {
  const response = await fetchFn(kavitaUrl(link, `/Series/${link.seriesId}`), {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    return undefined;
  }
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const rating = body.userRating;
  return typeof rating === 'number' && Number.isFinite(rating)
    ? rating
    : undefined;
};

export const updateKavitaSeriesRating = async (
  link: KavitaBookLink,
  rating: number,
  fetchFn: FetchFn = defaultFetch,
): Promise<boolean> => {
  const response = await fetchFn(kavitaUrl(link, '/Rating/series'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      seriesId: link.seriesId,
      userRating: rating,
    }),
  });
  return response.ok;
};
