import {
  addPositionBookmark,
  deletePositionBookmark,
  getPositionBookmarks,
  removeNovelPositionBookmarks,
} from '../readerBookmarks';

jest.mock('@utils/mmkv/mmkv', () => {
  const data = new Map<string, string>();
  return {
    MMKVStorage: {
      getString: (key: string) => data.get(key),
      set: (key: string, value: string) => {
        data.set(key, value);
      },
      remove: (key: string) => {
        data.delete(key);
      },
      getAllKeys: () => [...data.keys()],
    },
    getMMKVObject: (key: string) => {
      const value = data.get(key);
      return value ? JSON.parse(value) : undefined;
    },
    setMMKVObject: (key: string, value: unknown) => {
      data.set(key, JSON.stringify(value));
    },
  };
});

describe('readerBookmarks', () => {
  it('adds, lists and deletes bookmarks per novel', () => {
    const first = addPositionBookmark({
      novelId: 7,
      chapterId: 70,
      chapterName: 'Capítulo 7',
      percent: 42,
      note: '  buena parte  ',
    });
    addPositionBookmark({
      novelId: 7,
      chapterId: 71,
      percent: 130,
      note: '',
    });
    addPositionBookmark({ novelId: 8, chapterId: 1, percent: 1, note: 'x' });

    const bookmarks = getPositionBookmarks(7);
    expect(bookmarks).toHaveLength(2);
    expect(bookmarks[1].note).toBe('buena parte');
    expect(bookmarks[0].percent).toBe(100); // clamped

    deletePositionBookmark(7, first.id);
    expect(getPositionBookmarks(7)).toHaveLength(1);

    removeNovelPositionBookmarks(7);
    expect(getPositionBookmarks(7)).toEqual([]);
    expect(getPositionBookmarks(8)).toHaveLength(1);
  });
});
