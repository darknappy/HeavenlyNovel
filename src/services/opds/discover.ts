import DeviceInfo from 'react-native-device-info';

import { fetchWithTimeout } from '@services/translation/utils';

export interface DiscoveredServer {
  url: string;
  kind: 'kavita' | 'opds';
}

type FetchFn = (
  url: string,
  init?: RequestInit,
  timeoutMs?: number,
) => Promise<Response>;

const DEFAULT_FETCH: FetchFn = (url, init, timeoutMs) =>
  fetchWithTimeout(url, init ?? {}, timeoutMs ?? 900);

const CANDIDATE_PORTS = [5000, 8080, 25600, 80] as const;

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Every host in the device's /24, excluding the device itself. */
export const getLanHosts = (ip: string): string[] => {
  const match = IPV4.exec(ip.trim());
  if (!match) {
    return [];
  }
  const octets = match.slice(1).map(Number);
  if (octets.some(octet => octet > 255)) {
    return [];
  }
  const base = octets.slice(0, 3).join('.');
  return Array.from({ length: 254 }, (_, i) => `${base}.${i + 1}`).filter(
    host => host !== ip.trim(),
  );
};

/** Path (+query) of a server URL, e.g. `/api/Opds/<key>/` for Kavita. */
export const extractUrlSuffix = (serverUrl: string): string => {
  try {
    const url = new URL(serverUrl);
    return `${url.pathname}${url.search}`;
  } catch {
    return '';
  }
};

export const buildCandidateUrl = (
  host: string,
  port: number,
  suffix: string,
): string =>
  `http://${host}${port === 80 ? '' : `:${port}`}${
    suffix.startsWith('/') ? suffix : `/${suffix}`
  }`;

const probe = async (fetchFn: FetchFn, url: string): Promise<boolean> => {
  try {
    const response = await fetchFn(url, { method: 'GET' }, 900);
    return response.ok;
  } catch {
    return false;
  }
};

/**
 * Finds OPDS servers on the current LAN. When a suffix is known (the path of
 * the currently saved server URL, e.g. Kavita's `/api/Opds/<key>/`) it is
 * reused against every host, so a server whose IP changed is found again
 * with a working URL. Without a suffix it probes the well-known web/OPDS
 * entry points and reports likely Kavita/OPDS servers.
 */
export const discoverOpdsServers = async (options?: {
  suffix?: string;
  fetchFn?: FetchFn;
  getIp?: () => Promise<string>;
}): Promise<DiscoveredServer[]> => {
  const fetchFn = options?.fetchFn ?? DEFAULT_FETCH;
  let ip = '';
  try {
    ip = await (options?.getIp?.() ?? DeviceInfo.getIpAddress());
  } catch {
    return [];
  }
  const hosts = getLanHosts(ip);
  if (!hosts.length) {
    return [];
  }

  const suffix = options?.suffix ?? '';
  const probes: { url: string; kind: DiscoveredServer['kind'] }[] = [];
  if (suffix) {
    const kind = suffix.toLowerCase().includes('/api/opds/')
      ? 'kavita'
      : 'opds';
    for (const host of hosts) {
      for (const port of CANDIDATE_PORTS) {
        probes.push({ url: buildCandidateUrl(host, port, suffix), kind });
      }
    }
  } else {
    for (const host of hosts) {
      probes.push({
        url: buildCandidateUrl(host, 5000, '/api/Opds/'),
        kind: 'kavita',
      });
      probes.push({
        url: buildCandidateUrl(host, 8080, '/opds'),
        kind: 'opds',
      });
      probes.push({
        url: buildCandidateUrl(host, 25600, '/opds/v1.11/catalog'),
        kind: 'opds',
      });
      probes.push({ url: buildCandidateUrl(host, 80, '/opds'), kind: 'opds' });
    }
  }

  const found: DiscoveredServer[] = [];
  const batchSize = 24;
  for (let i = 0; i < probes.length; i += batchSize) {
    const batch = probes.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async candidate =>
        (await probe(fetchFn, candidate.url)) ? candidate : null,
      ),
    );
    for (const result of results) {
      if (result) {
        found.push(result);
      }
    }
    // With a known suffix any working hit is the server; stop early.
    if (suffix && found.length) {
      break;
    }
    if (found.length >= 8) {
      break;
    }
  }
  return found;
};
