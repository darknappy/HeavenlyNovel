import { MMKVStorage } from '@utils/mmkv/mmkv';

import { translateChapterHtml } from '../index';
import { translateHtml } from '../html';
import { DEFAULT_TRANSLATION_SETTINGS } from '../constants';

jest.mock('@database/queries/ChapterQueries', () => ({
  getChapter: jest.fn().mockResolvedValue({ novelId: 1 }),
}));

jest.mock('@database/queries/GlossaryQueries', () => ({
  getGlossary: jest.fn().mockResolvedValue([]),
}));

jest.mock('@database/queries/ChapterTranslationQueries', () => ({
  getChapterTranslation: jest.fn().mockResolvedValue(null),
  saveChapterTranslation: jest.fn().mockResolvedValue(undefined),
  deleteNovelTranslations: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../html', () => ({
  translateHtml: jest.fn(),
}));

jest.mock('@utils/mmkv/mmkv', () => {
  const store = new Map<string, string>();
  return {
    MMKVStorage: {
      getString: (key: string) => store.get(key),
      set: (key: string, value: string) => store.set(key, value),
      remove: (key: string) => store.delete(key),
      getAllKeys: () => [...store.keys()],
    },
  };
});

jest.mock('@services/dataUsage', () => ({
  recordDataUsage: jest.fn(),
  estimateTextBytes: (text: string) => text.length,
}));

describe('translateChapterHtml deduplication', () => {
  const settings = {
    ...DEFAULT_TRANSLATION_SETTINGS,
    provider: 'google' as const,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of MMKVStorage.getAllKeys()) {
      MMKVStorage.remove(key);
    }
    jest.mocked(translateHtml).mockImplementation(async () => {
      await new Promise(resolve => {
        setTimeout(resolve, 10);
      });
      return '<p>hola</p>';
    });
  });

  it('shares one provider call between concurrent requests for a chapter', async () => {
    const [first, second] = await Promise.all([
      translateChapterHtml(7, '<p>hello</p>', settings),
      translateChapterHtml(7, '<p>hello</p>', settings),
    ]);

    expect(first).toBe('<p>hola</p>');
    expect(second).toBe('<p>hola</p>');
    expect(translateHtml).toHaveBeenCalledTimes(1);
  });

  it('serves later requests from the cache without new provider calls', async () => {
    await translateChapterHtml(7, '<p>hello</p>', settings);
    const again = await translateChapterHtml(7, '<p>hello</p>', settings);

    expect(again).toBe('<p>hola</p>');
    expect(translateHtml).toHaveBeenCalledTimes(1);
  });
});
