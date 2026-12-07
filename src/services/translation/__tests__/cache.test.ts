import { MMKVStorage } from '@utils/mmkv/mmkv';

import { clearChapterTranslationCache } from '../cache';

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

const reset = () => {
  for (const key of MMKVStorage.getAllKeys()) {
    MMKVStorage.remove(key);
  }
};

describe('clearChapterTranslationCache', () => {
  beforeEach(reset);

  it('removes only the entries of the given chapters', () => {
    MMKVStorage.set('TRANSLATION_CACHE_1_aaa', 'first');
    MMKVStorage.set('TRANSLATION_CACHE_2_bbb', 'second');
    MMKVStorage.set('TRANSLATION_CACHE_10_ccc', 'tenth');
    MMKVStorage.set('UNRELATED', 'value');

    expect(clearChapterTranslationCache([1, 10])).toBe(2);
    expect(MMKVStorage.getAllKeys()).toEqual([
      'TRANSLATION_CACHE_2_bbb',
      'UNRELATED',
    ]);
  });

  it('ignores entries without a chapter id', () => {
    MMKVStorage.set('TRANSLATION_CACHE_broken', 'value');

    expect(clearChapterTranslationCache([1])).toBe(0);
    expect(MMKVStorage.getAllKeys()).toEqual(['TRANSLATION_CACHE_broken']);
  });

  it('does nothing with an empty list', () => {
    MMKVStorage.set('TRANSLATION_CACHE_1_aaa', 'first');

    expect(clearChapterTranslationCache([])).toBe(0);
    expect(MMKVStorage.getAllKeys()).toEqual(['TRANSLATION_CACHE_1_aaa']);
  });
});
