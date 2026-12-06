import NativeFile from '@modules/native-file';
import { getPlugin } from '@plugins/pluginManager';
import type {
  BackgroundTaskExecutionContext,
  BackgroundTaskMetadata,
  TaskProgressUpdater,
  TranslateNovelTask,
} from '@services/backgroundTasks/contracts';
import type { TranslationSettings } from '../types';

import { translateChapterHtml } from '../index';
import { translateNovel } from '../translateNovel';

jest.mock('@modules/native-file', () => ({
  __esModule: true,
  default: {
    exists: jest.fn(),
    readFile: jest.fn(),
  },
}));

jest.mock('@plugins/pluginManager', () => ({
  getPlugin: jest.fn(),
}));

jest.mock('../index', () => ({
  translateChapterHtml: jest.fn(),
}));

jest.mock('@i18n/translations', () => ({
  getString: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

jest.mock('@utils/Storages', () => ({
  NOVEL_STORAGE: '/novels',
}));

const settings = {
  autoTranslate: false,
  provider: 'google',
  targetLanguage: 'es',
  libreUrl: '',
  libreApiKey: '',
  geminiApiKey: '',
  geminiModel: '',
  microsoftApiKey: '',
} as TranslationSettings;

const chapter = (chapterId: number, isDownloaded = true) => ({
  chapterId,
  chapterName: `Capítulo ${chapterId}`,
  path: `/source/${chapterId}`,
  isDownloaded,
});

const createTaskData = (
  chapters = [chapter(1), chapter(2)],
): TranslateNovelTask['data'] => ({
  novelId: 7,
  novelName: 'Novela',
  pluginId: 'source',
  settings,
  chapters,
});

const initialMeta: BackgroundTaskMetadata = {
  name: 'Traduciendo novela',
  isRunning: false,
  progress: undefined,
  progressText: undefined,
};

const createContext = (
  overrides: Partial<BackgroundTaskExecutionContext> = {},
): BackgroundTaskExecutionContext => ({
  checkpoint: undefined,
  updateCheckpoint: jest.fn().mockResolvedValue(undefined),
  postWarning: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const createSetMeta = () => {
  let meta = initialMeta;
  const setMeta: TaskProgressUpdater = jest.fn(transformer => {
    meta = transformer(meta);
  });
  return { setMeta, getMeta: () => meta };
};

describe('translateNovel task', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (NativeFile.exists as jest.Mock).mockResolvedValue(true);
    (NativeFile.readFile as jest.Mock).mockResolvedValue('<p>Hola</p>');
    (translateChapterHtml as jest.Mock).mockResolvedValue('<p>Hello</p>');
  });

  it('translates downloaded chapters without hitting the source', async () => {
    const context = createContext();
    const { setMeta, getMeta } = createSetMeta();

    await translateNovel(createTaskData(), setMeta, context);

    expect(NativeFile.readFile).toHaveBeenCalledWith(
      '/novels/source/7/1/index.html',
    );
    expect(translateChapterHtml).toHaveBeenCalledTimes(2);
    expect(translateChapterHtml).toHaveBeenCalledWith(
      1,
      '<p>Hola</p>',
      settings,
    );
    expect(getPlugin).not.toHaveBeenCalled();
    expect(context.updateCheckpoint).toHaveBeenCalledTimes(2);
    expect(context.updateCheckpoint).toHaveBeenLastCalledWith(
      JSON.stringify({ nextIndex: 2, failures: [] }),
    );
    expect(getMeta().progress).toBe(1);
    expect(getMeta().isRunning).toBe(false);
    expect(getMeta().completionText).toContain(
      'notifications.novelTranslationCompleted',
    );
  });

  it('falls back to the plugin when the chapter was not downloaded', async () => {
    (NativeFile.exists as jest.Mock).mockResolvedValue(false);
    const parseChapter = jest.fn().mockResolvedValue('<p>Original</p>');
    (getPlugin as jest.Mock).mockReturnValue({ parseChapter });
    const context = createContext();
    const { setMeta } = createSetMeta();

    await translateNovel(createTaskData([chapter(3, false)]), setMeta, context);

    expect(parseChapter).toHaveBeenCalledWith('/source/3');
    expect(translateChapterHtml).toHaveBeenCalledWith(
      3,
      '<p>Original</p>',
      settings,
    );
  });

  it('resumes from the saved checkpoint', async () => {
    const context = createContext({
      checkpoint: JSON.stringify({ nextIndex: 1, failures: [] }),
    });
    const { setMeta } = createSetMeta();

    await translateNovel(createTaskData(), setMeta, context);

    expect(translateChapterHtml).toHaveBeenCalledTimes(1);
    expect(translateChapterHtml).toHaveBeenCalledWith(
      2,
      '<p>Hola</p>',
      settings,
    );
    expect(context.updateCheckpoint).toHaveBeenCalledWith(
      JSON.stringify({ nextIndex: 2, failures: [] }),
    );
  });

  it('keeps going after a failed chapter and reports the failure', async () => {
    (translateChapterHtml as jest.Mock)
      .mockRejectedValueOnce(new Error('límite alcanzado'))
      .mockResolvedValueOnce('<p>Hello</p>');
    const context = createContext();
    const { setMeta } = createSetMeta();

    await expect(
      translateNovel(createTaskData(), setMeta, context),
    ).rejects.toThrow('1 of 2 chapters failed: Capítulo 1: límite alcanzado');

    expect(translateChapterHtml).toHaveBeenCalledTimes(2);
    expect(context.postWarning).toHaveBeenCalledWith(
      expect.stringContaining('notifications.chapterTranslationFailed'),
      'Capítulo 1: límite alcanzado',
    );
    expect(context.updateCheckpoint).toHaveBeenLastCalledWith(
      JSON.stringify({
        nextIndex: 2,
        failures: ['Capítulo 1: límite alcanzado'],
      }),
    );
  });

  it('reports a missing plugin instead of silently skipping chapters', async () => {
    (NativeFile.exists as jest.Mock).mockResolvedValue(false);
    (getPlugin as jest.Mock).mockReturnValue(undefined);
    const context = createContext();
    const { setMeta } = createSetMeta();

    await expect(
      translateNovel(createTaskData([chapter(4, false)]), setMeta, context),
    ).rejects.toThrow(/translationScreen\.pluginNotFound/);

    expect(translateChapterHtml).not.toHaveBeenCalled();
    expect(context.postWarning).toHaveBeenCalled();
  });
});
