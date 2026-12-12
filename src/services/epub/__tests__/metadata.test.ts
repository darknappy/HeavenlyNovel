import type { NovelInfo } from '@database/types';
import NativeFile from '@modules/native-file';
import { downloadFile } from '@plugins/helpers/fetch';

import {
  buildEpubMetadata,
  htmlToPlainText,
  resolveNovelCoverPath,
  splitGenres,
  truncateDescription,
} from '../metadata';

jest.mock('@plugins/helpers/fetch', () => ({
  downloadFile: jest.fn(),
}));

const novel: NovelInfo = {
  id: 7,
  path: '/novela',
  pluginId: 'test-plugin',
  name: 'La novela',
  cover: 'https://example.com/cover.jpg?size=large',
  summary: '<p>Sinopsis &amp; m&aacute;s</p><br>Línea',
  author: ' Autora ',
  artist: ' Artista ',
  status: 'Ongoing',
  genres: 'Fantasía, Romance; fantasía',
};

const mockDownloadFile = downloadFile as jest.MockedFunction<
  typeof downloadFile
>;

describe('htmlToPlainText', () => {
  it('strips HTML and decodes entities while keeping line breaks', () => {
    expect(htmlToPlainText(novel.summary)).toBe('Sinopsis & más\n\nLínea');
  });

  it('returns an empty string for missing summaries', () => {
    expect(htmlToPlainText(null)).toBe('');
    expect(htmlToPlainText('')).toBe('');
  });

  it('drops scripts and styles', () => {
    expect(
      htmlToPlainText(
        '<style>p { color: red; }</style><p>Hola</p><script>alert(1)</script>',
      ),
    ).toBe('Hola');
  });
});

describe('truncateDescription', () => {
  it('keeps short descriptions untouched', () => {
    expect(truncateDescription('Sinopsis corta')).toBe('Sinopsis corta');
  });

  it('truncates long descriptions at a word boundary', () => {
    const truncated = truncateDescription('palabra '.repeat(200).trim());

    expect(truncated.length).toBeLessThanOrEqual(503);
    expect(truncated.endsWith('palabra...')).toBe(true);
  });

  it('hard-cuts descriptions without whitespace', () => {
    expect(truncateDescription('x'.repeat(600))).toBe(`${'x'.repeat(500)}...`);
  });
});

describe('splitGenres', () => {
  it('splits, trims and deduplicates genres', () => {
    expect(splitGenres(novel.genres)).toEqual(['Fantasía', 'Romance']);
  });

  it('returns no genres when the field is empty', () => {
    expect(splitGenres(null)).toEqual([]);
    expect(splitGenres(' , ; ')).toEqual([]);
  });
});

describe('buildEpubMetadata', () => {
  it('exports the metadata stored in the app', () => {
    expect(
      buildEpubMetadata({
        novel,
        coverPath: '/covers/7.png',
        fallbackLanguage: 'en-US',
        plugin: { lang: 'Español', site: 'https://example.com' },
        stylesheet: 'body {}',
        javascript: '',
      }),
    ).toEqual({
      title: 'La novela',
      language: 'es',
      coverPath: '/covers/7.png',
      description: 'Sinopsis & más\n\nLínea',
      author: 'Autora',
      bookId: 'urn:lnreader:test-plugin:7',
      stylesheet: 'body {}',
      javascript: '',
      artist: 'Artista',
      status: 'Ongoing',
      genres: ['Fantasía', 'Romance'],
      source: 'https://example.com',
    });
  });

  it('falls back to the app language and omits empty optional fields', () => {
    const metadata = buildEpubMetadata({
      novel: {
        ...novel,
        author: null,
        artist: null,
        status: null,
        genres: null,
        summary: null,
      },
      coverPath: '',
      fallbackLanguage: 'fr-FR',
      stylesheet: '',
      javascript: '',
    });

    expect(metadata.language).toBe('fr-FR');
    expect(metadata.author).toBe('');
    expect(metadata.description).toBe('');
    expect(metadata.artist).toBeUndefined();
    expect(metadata.status).toBeUndefined();
    expect(metadata.genres).toBeUndefined();
    expect(metadata.source).toBeUndefined();
  });

  it('omits the placeholder author stored by the library', () => {
    const metadata = buildEpubMetadata({
      novel: { ...novel, author: 'unknown' },
      coverPath: '',
      fallbackLanguage: 'en',
      stylesheet: '',
      javascript: '',
    });

    expect(metadata.author).toBe('');
  });
});

describe('resolveNovelCoverPath', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDownloadFile.mockResolvedValue();
    jest.mocked(NativeFile.exists).mockResolvedValue(true);
  });

  it('keeps local covers untouched', async () => {
    await expect(
      resolveNovelCoverPath({ ...novel, cover: 'file:///cover.png' }),
    ).resolves.toBe('file:///cover.png');
    expect(mockDownloadFile).not.toHaveBeenCalled();
  });

  it('downloads remote covers into the novel folder', async () => {
    await expect(resolveNovelCoverPath(novel)).resolves.toBe(
      'file:///mock/external/Novels/test-plugin/7/cover.png',
    );
    expect(mockDownloadFile).toHaveBeenCalledWith(
      novel.cover,
      '/mock/external/Novels/test-plugin/7/cover.png',
      undefined,
    );
  });

  it('falls back to an existing local cover when the download fails', async () => {
    mockDownloadFile.mockRejectedValue(new Error('offline'));

    await expect(resolveNovelCoverPath(novel)).resolves.toBe(
      'file:///mock/external/Novels/test-plugin/7/cover.png',
    );
  });

  it('exports without a cover when the download fails and no copy exists', async () => {
    mockDownloadFile.mockRejectedValue(new Error('offline'));
    jest.mocked(NativeFile.exists).mockResolvedValue(false);

    await expect(resolveNovelCoverPath(novel)).resolves.toBe('');
  });
});
