import { act, renderHook } from '@testing-library/react-native';
import { useNovelScreenActions } from '../useNovelScreenActions';

const mockDeleteChapters = jest.fn();
const mockGetDownloaded = jest.fn();
const mockGetAllNovelChapters = jest.fn();
const mockGetTranslatedChapterIds = jest.fn();
const mockInvalidateNovelTranslations = jest.fn();
const mockClearChapterTextCache = jest.fn();
const mockEnqueue = jest.fn();
const mockGetTaskSnapshot = jest.fn((): unknown[] => []);
const mockGetNovelTranslationProgress = jest.fn();
const mockShowToast = jest.fn();

jest.mock('@utils/showToast', () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args),
}));

jest.mock('@database/queries/ChapterQueries', () => ({
  getAllNovelChaptersForBackup: (...args: unknown[]) =>
    mockGetAllNovelChapters(...args),
  getAllUndownloadedAndUnreadChapters: jest.fn(),
  getAllUndownloadedChapters: jest.fn(),
  getChaptersByIds: jest.fn(),
  getNovelDownloadedChapters: (...args: unknown[]) =>
    mockGetDownloaded(...args),
}));

jest.mock('@database/queries/ChapterTranslationQueries', () => ({
  getTranslatedChapterIds: (...args: unknown[]) =>
    mockGetTranslatedChapterIds(...args),
}));

jest.mock('@services/backgroundTasks', () => ({
  backgroundTasks: {
    enqueue: (...args: unknown[]) => mockEnqueue(...args),
    getSnapshot: () => mockGetTaskSnapshot(),
  },
  getNovelTranslationProgress: (...args: unknown[]) =>
    mockGetNovelTranslationProgress(...args),
}));

jest.mock('@services/translation', () => ({
  DEFAULT_TRANSLATION_SETTINGS: {
    autoTranslate: false,
    provider: 'google',
    targetLanguage: 'es',
    libreUrl: '',
    libreApiKey: '',
    geminiApiKey: '',
    geminiModel: '',
    microsoftApiKey: '',
  },
  TRANSLATION_SETTINGS_KEY: 'TRANSLATION_SETTINGS',
  invalidateNovelTranslations: (...args: unknown[]) =>
    mockInvalidateNovelTranslations(...args),
}));

jest.mock('@utils/mmkv/mmkv', () => ({
  getMMKVObject: jest.fn(() => undefined),
}));

jest.mock('@hooks/persisted', () => ({
  useDownload: () => ({ downloadChapters: jest.fn() }),
}));

jest.mock('@services/plugin/fetch', () => ({ resolveUrl: jest.fn() }));

jest.mock('@plugins/pluginManager', () => ({
  getPlugin: jest.fn(),
}));

jest.mock('../../NovelContext', () => ({
  useNovelActions: () => ({
    bookmarkChapters: jest.fn(),
    chapterTextCache: { clear: mockClearChapterTextCache },
    deleteChapters: mockDeleteChapters,
    markChaptersRead: jest.fn(),
    markChaptersUnreadAndResetProgress: jest.fn(),
    markPreviouschaptersRead: jest.fn(),
    markPreviousChaptersUnread: jest.fn(),
  }),
}));

const novel = { id: 1, name: 'Novel', pluginId: 'p', isLocal: false } as any;
const ch = (id: number) => ({ id, isDownloaded: true } as any);
const flush = () => new Promise(resolve => setImmediate(resolve));

const setup = (chapters: any[] = [], withNovel = true) =>
  renderHook(() =>
    useNovelScreenActions({
      chapters,
      clearSelection: jest.fn(),
      novel: withNovel ? novel : undefined,
      selectedIds: [],
      selectedChapters: [],
    }),
  ).result.current;

describe('deleteDownloadedChapters', () => {
  beforeEach(() => jest.clearAllMocks());

  it('deletes every downloaded chapter, not only the ones loaded on screen', async () => {
    mockGetDownloaded.mockResolvedValue([ch(1), ch(2), ch(900), ch(1500)]);

    setup([ch(1), ch(2)]).deleteDownloadedChapters();
    await flush();

    expect(mockGetDownloaded).toHaveBeenCalledWith(1);
    expect(mockDeleteChapters).toHaveBeenCalledWith([1, 2, 900, 1500]);
  });

  it('does nothing when no chapter is downloaded', async () => {
    mockGetDownloaded.mockResolvedValue([]);

    setup().deleteDownloadedChapters();
    await flush();

    expect(mockDeleteChapters).not.toHaveBeenCalled();
  });

  it('tells the user when the lookup fails instead of failing silently', async () => {
    mockGetDownloaded.mockRejectedValue(new Error('db failed'));

    setup().deleteDownloadedChapters();
    await flush();

    expect(mockShowToast).toHaveBeenCalledWith('db failed');
    expect(mockDeleteChapters).not.toHaveBeenCalled();
  });

  it('does nothing without a novel', async () => {
    setup([], false).deleteDownloadedChapters();
    await flush();

    expect(mockGetDownloaded).not.toHaveBeenCalled();
    expect(mockDeleteChapters).not.toHaveBeenCalled();
  });
});

describe('translateNovel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetTaskSnapshot.mockReturnValue([]);
    mockGetNovelTranslationProgress.mockReturnValue(undefined);
    mockGetTranslatedChapterIds.mockResolvedValue(new Set([2]));
    mockGetAllNovelChapters.mockResolvedValue([
      { id: 1, name: 'Cap 1', path: '/1', isDownloaded: true },
      { id: 2, name: 'Cap 2', path: '/2', isDownloaded: null },
      { id: 3, name: 'Cap 3', path: '/3', isDownloaded: false },
    ]);
  });

  it('queues only the chapters that are not translated yet', async () => {
    const actions = setup();
    await act(async () => {
      await actions.translateNovel();
    });

    expect(mockGetTranslatedChapterIds).toHaveBeenCalledWith(1, 'es', 'google');
    expect(mockEnqueue).toHaveBeenCalledWith({
      name: 'TRANSLATE_NOVEL',
      data: {
        novelId: 1,
        novelName: 'Novel',
        pluginId: 'p',
        settings: expect.objectContaining({
          provider: 'google',
          targetLanguage: 'es',
        }),
        chapters: [
          {
            chapterId: 1,
            chapterName: 'Cap 1',
            path: '/1',
            isDownloaded: true,
          },
          {
            chapterId: 3,
            chapterName: 'Cap 3',
            path: '/3',
            isDownloaded: false,
          },
        ],
      },
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      'Traducción en cola: 2 capítulos.',
    );
  });

  it('does not queue when every chapter is already translated', async () => {
    mockGetTranslatedChapterIds.mockResolvedValue(new Set([1, 2, 3]));

    const actions = setup();
    await act(async () => {
      await actions.translateNovel();
    });

    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      'Todos los capítulos ya están traducidos.',
    );
  });

  it('does not start a second translation for the same novel', async () => {
    mockGetNovelTranslationProgress.mockReturnValue({
      id: 'translate-1',
      state: 'running',
      totalChapters: 3,
    });

    const actions = setup();
    await act(async () => {
      await actions.translateNovel();
    });

    expect(mockGetAllNovelChapters).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      'Ya hay una traducción en curso para esta novela.',
    );
  });
});

describe('regenerateTranslations', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetTaskSnapshot.mockReturnValue([]);
    mockGetNovelTranslationProgress.mockReturnValue(undefined);
    mockGetAllNovelChapters.mockResolvedValue([
      { id: 1, name: 'Cap 1', path: '/1', isDownloaded: true },
      { id: 2, name: 'Cap 2', path: '/2', isDownloaded: null },
      { id: 3, name: 'Cap 3', path: '/3', isDownloaded: false },
    ]);
  });

  it('drops every cached layer and queues all chapters again', async () => {
    const actions = setup();
    await act(async () => {
      await actions.regenerateTranslations();
    });

    expect(mockInvalidateNovelTranslations).toHaveBeenCalledWith(
      1,
      [1, 2, 3],
      expect.objectContaining({ provider: 'google', targetLanguage: 'es' }),
    );
    expect(mockClearChapterTextCache).toHaveBeenCalled();
    expect(mockEnqueue).toHaveBeenCalledWith({
      name: 'TRANSLATE_NOVEL',
      data: expect.objectContaining({
        novelId: 1,
        chapters: [
          {
            chapterId: 1,
            chapterName: 'Cap 1',
            path: '/1',
            isDownloaded: true,
          },
          {
            chapterId: 2,
            chapterName: 'Cap 2',
            path: '/2',
            isDownloaded: false,
          },
          {
            chapterId: 3,
            chapterName: 'Cap 3',
            path: '/3',
            isDownloaded: false,
          },
        ],
      }),
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      'Regeneración en cola: 3 capítulos.',
    );
  });

  it('does not touch stored translations while another run is active', async () => {
    mockGetNovelTranslationProgress.mockReturnValue({
      id: 'translate-1',
      state: 'paused',
      totalChapters: 3,
    });

    const actions = setup();
    await act(async () => {
      await actions.regenerateTranslations();
    });

    expect(mockGetAllNovelChapters).not.toHaveBeenCalled();
    expect(mockInvalidateNovelTranslations).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it('reports an empty novel instead of queueing nothing', async () => {
    mockGetAllNovelChapters.mockResolvedValue([]);

    const actions = setup();
    await act(async () => {
      await actions.regenerateTranslations();
    });

    expect(mockInvalidateNovelTranslations).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      'Esta novela no tiene capítulos.',
    );
  });
});
