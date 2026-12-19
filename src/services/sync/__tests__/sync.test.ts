import { md5Hex, md5HexOfString } from '../md5';
import {
  getKosyncProgress,
  kosyncDocumentHash,
  kosyncUserKeyForPassword,
  updateKosyncProgress,
  type KosyncSettings,
} from '../kosync';
import {
  extractKavitaBookLink,
  getKavitaChapterProgress,
  parseKavitaServerUrl,
  updateKavitaChapterProgress,
  type KavitaBookLink,
} from '../kavita';
import {
  computeOverallRatio,
  locateChapterAtRatio,
  sortChaptersForReading,
  type RemoteProgressSource,
} from '../bookSync';
import type { ChapterInfo } from '@database/types';
import type { OpdsEntry } from '@services/opds/types';

const mockStore = new Map<string, unknown>();
jest.mock('@utils/mmkv/mmkv', () => ({
  MMKVStorage: {
    remove: jest.fn(),
    set: jest.fn(),
    getString: jest.fn(),
  },
  getMMKVObject: (key: string) => mockStore.get(key),
  setMMKVObject: (key: string, value: unknown) => {
    mockStore.set(key, value);
  },
}));

describe('md5', () => {
  it('matches RFC 1321 vectors', () => {
    expect(md5Hex(new Uint8Array())).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5HexOfString('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5HexOfString('The quick brown fox jumps over the lazy dog')).toBe(
      '9e107d9d372bb6826bd81d3542a419d6',
    );
  });
});

describe('kosync', () => {
  const settings: KosyncSettings = {
    serverUrl: 'https://sync.example.com/',
    username: 'ana',
    userKey: kosyncUserKeyForPassword('secret'),
    enabled: true,
  };

  it('derives the user key and document hash like KOReader', () => {
    expect(settings.userKey).toBe(md5HexOfString('secret'));
    const bytes = new Uint8Array([1, 2, 3]);
    expect(kosyncDocumentHash(bytes)).toBe(md5Hex(bytes));
    const big = new Uint8Array(1024 * 1024 + 5).fill(7);
    expect(kosyncDocumentHash(big)).toBe(md5Hex(big.subarray(0, 1024 * 1024)));
  });

  it('reads flat progress responses', async () => {
    const fetchFn = jest.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            document: 'abc',
            progress: '12',
            percentage: 0.42,
            device: 'Kobo',
            device_id: 'kobo-1',
            timestamp: 123,
          }),
        } as Response),
    );

    const progress = await getKosyncProgress('abc', settings, fetchFn as never);

    expect(fetchFn).toHaveBeenCalledWith(
      'https://sync.example.com/syncs/progress/abc',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-auth-user': 'ana',
          'x-auth-key': settings.userKey,
        }),
      }),
    );
    expect(progress?.percentage).toBe(0.42);
    expect(progress?.device).toBe('Kobo');
  });

  it('PUTs progress with the KOReader payload fields', async () => {
    const fetchFn = jest.fn(async () => ({ status: 200 } as Response));

    const ok = await updateKosyncProgress(
      {
        document: 'abc',
        percentage: 0.5,
        progress: 'chapter-3',
        deviceId: 'dev-1',
      },
      settings,
      fetchFn as never,
    );

    expect(ok).toBe(true);
    const [url, init] = (fetchFn.mock.calls as unknown[])[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://sync.example.com/syncs/progress');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      document: 'abc',
      progress: 'chapter-3',
      percentage: 0.5,
      device: 'Heavenly Novel',
      device_id: 'dev-1',
    });
  });
});

describe('kavita links and progress', () => {
  it('extracts the API base and key from OPDS URLs', () => {
    expect(
      parseKavitaServerUrl('http://192.168.1.50:5000/api/Opds/MI-KEY/'),
    ).toEqual({
      apiBase: 'http://192.168.1.50:5000/api',
      apiKey: 'MI-KEY',
    });
    expect(
      parseKavitaServerUrl('https://example.com/kavita/api/Opds/KEY'),
    ).toEqual({
      apiBase: 'https://example.com/kavita/api',
      apiKey: 'KEY',
    });
    expect(
      parseKavitaServerUrl('https://calibre.example/opds'),
    ).toBeUndefined();
  });

  it('extracts series/volume/chapter ids from OPDS download hrefs', () => {
    const entry: OpdsEntry = {
      id: 'x',
      title: 'Cap',
      authors: [],
      categories: [],
      downloads: [],
      links: [],
    };
    const download = {
      href: 'http://host:5000/api/Opds/KEY/series/42/volume/3/chapter/99/download/book.epub',
      type: 'application/epub+zip',
    };

    const link = extractKavitaBookLink(
      entry,
      download,
      'http://host:5000/api/Opds/KEY/',
    );

    expect(link).toEqual({
      apiBase: 'http://host:5000/api',
      apiKey: 'KEY',
      seriesId: 42,
      volumeId: 3,
      chapterId: 99,
    });
  });

  it('converts Kavita page numbers to ratios and back', async () => {
    const link: KavitaBookLink = {
      apiBase: 'http://host:5000/api',
      apiKey: 'KEY',
      seriesId: 42,
      volumeId: 3,
      chapterId: 99,
      libraryId: 1,
      pages: 100,
    };
    const bodies: Record<string, unknown> = {
      '/Reader/chapter-info': { pages: 100, volumeId: 3, libraryId: 1 },
      '/Reader/get-progress': { pageNum: 25 },
    };
    const fetchFn = jest.fn(async (url: string) => {
      const path = Object.keys(bodies).find(key => url.includes(key));
      return {
        ok: true,
        status: 200,
        json: async () => (path ? bodies[path] : {}),
      } as Response;
    });

    await expect(
      getKavitaChapterProgress(7, link, fetchFn as never),
    ).resolves.toBe(0.25);

    const postFetch = jest.fn(
      async () => ({ ok: true, status: 200 } as Response),
    );
    await expect(
      updateKavitaChapterProgress(7, link, 0.5, postFetch as never),
    ).resolves.toBe(true);
    const [, init] = (postFetch.mock.calls as unknown[])[0] as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toEqual({
      volumeId: 3,
      chapterId: 99,
      pageNum: 50,
      seriesId: 42,
      libraryId: 1,
    });
  });
});

describe('overall ratio conversion', () => {
  const chapter = (id: number, position: number): ChapterInfo =>
    ({
      id,
      novelId: 1,
      path: `p${id}`,
      name: `c${id}`,
      readTime: null,
      bookmark: null,
      unread: null,
      isDownloaded: null,
      updatedTime: null,
      page: null,
      progress: null,
      position,
      timeSpent: null,
    } as ChapterInfo);

  it('sorts by position and computes/locates ratios', () => {
    const chapters = sortChaptersForReading([
      chapter(3, 2),
      chapter(1, 0),
      chapter(2, 1),
    ]);
    expect(chapters.map(item => item.id)).toEqual([1, 2, 3]);
    expect(computeOverallRatio(chapters, 2, 50)).toBeCloseTo(0.5);
    const located = locateChapterAtRatio(chapters, 0.5);
    expect(located?.chapter.id).toBe(2);
    expect(located?.intraPercent).toBeCloseTo(50);
    const source: RemoteProgressSource = 'kosync';
    expect(source).toBe('kosync');
  });
});
