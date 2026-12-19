import { downloadFile } from '@plugins/helpers/fetch';
import { MMKVStorage, getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

import {
  buildOpdsSearchUrl,
  downloadEntry,
  fetchFeed,
  getOpdsDownloadFilename,
  getOpdsRemoteSize,
  pickOpdsDownload,
} from '../client';
import {
  clearOpdsSettings,
  getOpdsSettings,
  saveOpdsSettings,
} from '../settings';
import type { OpdsEntry } from '../types';

jest.mock('@plugins/helpers/fetch', () => ({
  downloadFile: jest.fn(),
}));

jest.mock('@utils/mmkv/mmkv', () => ({
  MMKVStorage: { remove: jest.fn(), set: jest.fn(), getString: jest.fn() },
  getMMKVObject: jest.fn(),
  setMMKVObject: jest.fn(),
}));

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

const mockDownloadFile = downloadFile as jest.MockedFunction<
  typeof downloadFile
>;

const API_KEY = 'SECRET-API-KEY';
const SERVER_URL = `https://kavita.example.com:5000/api/Opds/${API_KEY}/`;

const feedXml = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Catalogo</title>
  <link rel="next" href="?page=2" />
  <entry>
    <id>book-1</id>
    <title>Mi Libro</title>
    <author><name>Ana</name></author>
    <link rel="http://opds-spec.org/image/thumbnail" href="thumb/1.jpg" type="image/jpeg" />
    <link rel="acquisition" href="books/1/download" type="application/epub+zip" />
  </entry>
</feed>`;

const textResponse = (body: string, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(body),
  } as Response);

const entry: OpdsEntry = {
  id: 'book-1',
  title: 'Mi Libro: Volumen 1',
  authors: ['Ana'],
  categories: [],
  downloads: [
    {
      href: 'https://kavita.example.com:5000/api/Opds/KEY/books/1/volume1.pdf',
      type: 'application/pdf',
    },
    {
      href: 'https://kavita.example.com:5000/api/Opds/KEY/books/1/download',
      type: 'application/epub+zip',
    },
  ],
  links: [],
};

describe('fetchFeed', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('fetches a feed and resolves relative hrefs against the request URL', async () => {
    mockFetch.mockResolvedValue(textResponse(feedXml));

    const feed = await fetchFeed(SERVER_URL, { serverUrl: SERVER_URL });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(url).toBe(SERVER_URL);
    expect(init.headers.Accept).toContain('application/atom+xml');
    // API-key URLs need no credentials.
    expect(init.headers.Authorization).toBeUndefined();

    expect(feed.title).toBe('Catalogo');
    expect(feed.nextUrl).toBe(`${SERVER_URL}?page=2`);
    expect(feed.entries[0]?.thumbnailUrl).toBe(`${SERVER_URL}thumb/1.jpg`);
    expect(feed.entries[0]?.downloads).toEqual([
      { href: `${SERVER_URL}books/1/download`, type: 'application/epub+zip' },
    ]);
  });

  it('sends Basic auth when credentials are configured', async () => {
    mockFetch.mockResolvedValue(textResponse(feedXml));

    await fetchFeed(SERVER_URL, {
      serverUrl: SERVER_URL,
      username: 'ana',
      password: 'clavé',
    });

    const init = mockFetch.mock.calls[0]?.[1] as {
      headers: Record<string, string>;
    };
    expect(init.headers.Authorization).toBe(
      `Basic ${Buffer.from('ana:clavé', 'utf8').toString('base64')}`,
    );
  });

  it('rejects with a clear HTTP error that never leaks the API key', async () => {
    mockFetch.mockResolvedValue(textResponse('unauthorized', 401));

    await expect(
      fetchFeed(SERVER_URL, { serverUrl: SERVER_URL }),
    ).rejects.toThrow('HTTP 401');
    await expect(
      fetchFeed(SERVER_URL, { serverUrl: SERVER_URL }),
    ).rejects.not.toThrow(API_KEY);
  });
});

describe('buildOpdsSearchUrl', () => {
  it('fills the search template with an encoded term', () => {
    expect(
      buildOpdsSearchUrl(
        `${SERVER_URL}search?query={searchTerms}`,
        'mi libro & más',
      ),
    ).toBe(`${SERVER_URL}search?query=mi%20libro%20%26%20m%C3%A1s`);
  });
});

describe('getOpdsRemoteSize', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('reads Content-Length from a HEAD response', async () => {
    mockFetch.mockResolvedValue({
      headers: { get: () => '1234567' },
    } as unknown as Response);

    await expect(
      getOpdsRemoteSize('https://example.com/book.epub', {
        serverUrl: SERVER_URL,
      }),
    ).resolves.toBe(1234567);
  });

  it('returns null when the size is missing or the request fails', async () => {
    mockFetch.mockResolvedValue({
      headers: { get: () => null },
    } as unknown as Response);
    await expect(
      getOpdsRemoteSize('https://example.com/book.epub', {
        serverUrl: SERVER_URL,
      }),
    ).resolves.toBeNull();

    mockFetch.mockRejectedValue(new Error('offline'));
    await expect(
      getOpdsRemoteSize('https://example.com/book.epub', {
        serverUrl: SERVER_URL,
      }),
    ).resolves.toBeNull();
  });
});

describe('downloadEntry', () => {
  beforeEach(() => {
    mockDownloadFile.mockReset();
    mockDownloadFile.mockResolvedValue(undefined);
  });

  it('prefers EPUB over PDF and derives a safe filename', () => {
    const download = pickOpdsDownload(entry);
    expect(download?.type).toBe('application/epub+zip');
    expect(getOpdsDownloadFilename(entry, download!)).toBe(
      'Mi Libro_ Volumen 1.epub',
    );
  });

  it('downloads into the cache with auth headers and returns uri/filename/mime', async () => {
    const download = pickOpdsDownload(entry)!;
    const result = await downloadEntry(entry, download, {
      serverUrl: SERVER_URL,
      username: 'ana',
      password: 'clave',
    });

    expect(mockDownloadFile).toHaveBeenCalledWith(
      download.href,
      '/mock/caches/opds/Mi Libro_ Volumen 1.epub',
      {
        headers: {
          Authorization: `Basic ${Buffer.from('ana:clave').toString('base64')}`,
        },
      },
    );
    expect(result).toEqual({
      uri: 'file:///mock/caches/opds/Mi Libro_ Volumen 1.epub',
      filename: 'Mi Libro_ Volumen 1.epub',
      mime: 'application/epub+zip',
    });
  });

  it('keeps the basename of a direct PDF link', async () => {
    const download = {
      href: 'https://example.com/files/Mi%20Libro.pdf?token=x',
      type: 'application/pdf',
    };
    const result = await downloadEntry(entry, download, {
      serverUrl: SERVER_URL,
    });
    expect(result.filename).toBe('Mi Libro.pdf');
    expect(result.mime).toBe('application/pdf');
    expect(mockDownloadFile).toHaveBeenCalledWith(
      download.href,
      '/mock/caches/opds/Mi Libro.pdf',
      undefined,
    );
  });

  it('rejects unsupported formats and empty hrefs', async () => {
    await expect(
      downloadEntry(
        entry,
        { href: 'https://example.com/book.cbz' },
        {
          serverUrl: SERVER_URL,
        },
      ),
    ).rejects.toThrow('Unsupported OPDS download format');
    await expect(
      downloadEntry(entry, { href: '' }, { serverUrl: SERVER_URL }),
    ).rejects.toThrow('no URL');
    expect(mockDownloadFile).not.toHaveBeenCalled();
  });
});

describe('OPDS settings', () => {
  beforeEach(() => {
    jest.mocked(getMMKVObject).mockReset();
    jest.mocked(setMMKVObject).mockReset();
    jest.mocked(MMKVStorage.remove).mockReset();
  });

  it('normalizes and stores settings in MMKV', () => {
    const saved = saveOpdsSettings({
      serverUrl: `  ${SERVER_URL}  `,
      username: '  ana  ',
      password: '',
    });
    expect(saved).toEqual({
      serverUrl: SERVER_URL,
      username: 'ana',
      syncProgress: true,
    });
    expect(setMMKVObject).toHaveBeenCalledWith('OPDS_SETTINGS', saved);
  });

  it('rejects invalid server URLs', () => {
    expect(() => saveOpdsSettings({ serverUrl: 'ftp://x/feed' })).toThrow(
      'Invalid OPDS server URL',
    );
    expect(() => saveOpdsSettings({ serverUrl: 'not a url' })).toThrow(
      'Invalid OPDS server URL',
    );
  });

  it('reads stored settings and ignores invalid ones', () => {
    jest.mocked(getMMKVObject).mockReturnValue({
      serverUrl: SERVER_URL,
      username: 'ana',
      password: 'clave',
    });
    expect(getOpdsSettings()).toEqual({
      serverUrl: SERVER_URL,
      username: 'ana',
      password: 'clave',
      syncProgress: true,
    });

    jest.mocked(getMMKVObject).mockReturnValue({ serverUrl: '::bad::' });
    expect(getOpdsSettings()).toBeUndefined();

    jest.mocked(getMMKVObject).mockReturnValue(undefined);
    expect(getOpdsSettings()).toBeUndefined();
  });

  it('clears stored settings', () => {
    clearOpdsSettings();
    expect(MMKVStorage.remove).toHaveBeenCalledWith('OPDS_SETTINGS');
  });
});
