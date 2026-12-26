import NativeFile from '@modules/native-file';
import { getChapterDownloadCooldownMs } from '@hooks/persisted/useSettings';
import { downloadFile } from '@plugins/helpers/fetch';
import { createPluginError } from '@plugins/helpers/pluginError';
import { PluginError } from '@plugins/types';
import { waitFor } from '@testing-library/react-native';
import type {
  BackgroundTaskExecutionContext,
  BackgroundTaskMetadata,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import { sleep } from '@utils/sleep';
import { downloadChapters } from '../downloadChapter';

const mockParseChapter = jest.fn<Promise<string>, [string]>();

jest.mock('@database/queries/ChapterQueries', () => ({
  getChapter: async (id: number) => ({ id, novelId: 1, path: String(id) }),
}));

jest.mock('@database/queries/NovelQueries', () => ({
  getNovelById: () => ({ id: 1, pluginId: 'source' }),
}));

jest.mock('@database/db', () => ({ dbManager: { write: jest.fn() } }));
jest.mock('@hooks/persisted/useSettings', () => ({
  getChapterDownloadCooldownMs: jest.fn(() => 0),
}));
jest.mock('@plugins/helpers/fetch', () => ({
  downloadFile: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@plugins/pluginManager', () => ({
  getPlugin: () => ({
    id: 'source',
    site: 'https://source.example',
    imageRequestInit: { headers: { Referer: 'https://source.example/' } },
    parseChapter: mockParseChapter,
  }),
}));
jest.mock('@utils/sleep', () => ({
  sleep: jest.fn().mockResolvedValue(undefined),
}));

const batch = {
  novelName: 'Example Novel',
  novelId: 1,
  chapters: [1, 2, 3, 4].map(chapterId => ({
    chapterId,
    chapterName: `Chapter ${chapterId}`,
  })),
};

describe('download warnings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getChapterDownloadCooldownMs).mockReturnValue(0);
    jest.mocked(sleep).mockResolvedValue(undefined);
    mockParseChapter.mockReset().mockResolvedValue('<p>Chapter text</p>');
  });

  it('warns with the first failed chapter and still processes the rest', async () => {
    mockParseChapter.mockImplementation(async path => {
      if (path === '2' || path === '3') throw new Error('Source unavailable');
      return '<p>Chapter text</p>';
    });
    const postWarning = jest.fn();

    await expect(
      downloadChapters(batch, jest.fn(), {
        postWarning,
        updateCheckpoint: jest.fn(),
      }),
    ).rejects.toThrow('2 of 4 chapters failed');

    expect(postWarning).toHaveBeenCalledTimes(1);
    expect(postWarning).toHaveBeenCalledWith(
      'Chapter download failed for Example Novel',
      'Chapter 2: Source unavailable',
    );
    expect(mockParseChapter).toHaveBeenCalledTimes(4);
    expect(mockParseChapter.mock.calls.map(([path]) => path).sort()).toEqual([
      '1',
      '2',
      '3',
      '4',
    ]);
    expect(NativeFile.writeFile).toHaveBeenCalledWith(
      expect.stringMatching(/\/4\/index\.html$/),
      expect.stringContaining('Chapter text'),
    );
  });

  it('includes checkpointed failures in the summary and warns for a new one', async () => {
    mockParseChapter.mockImplementation(async path => {
      if (path === '3') throw new Error('Source unavailable');
      return '<p>Chapter text</p>';
    });
    const postWarning = jest.fn();

    await expect(
      downloadChapters(batch, jest.fn(), {
        checkpoint: JSON.stringify({
          nextIndex: 2,
          failures: ['Chapter 2: Source unavailable'],
        }),
        postWarning,
        updateCheckpoint: jest.fn(),
      }),
    ).rejects.toThrow('2 of 4 chapters failed');

    expect(postWarning).toHaveBeenCalledTimes(1);
    expect(postWarning).toHaveBeenCalledWith(
      'Chapter download failed for Example Novel',
      'Chapter 3: Source unavailable',
    );
    expect(mockParseChapter.mock.calls.map(([path]) => path).sort()).toEqual([
      '3',
      '4',
    ]);
  });

  it('starts several chapters before the first one finishes', async () => {
    let releaseFirst = () => {};
    const firstDownload = new Promise<void>(resolve => {
      releaseFirst = resolve;
    });
    let started = 0;
    mockParseChapter.mockImplementation(async () => {
      started += 1;
      if (started === 1) {
        await firstDownload;
      }
      return '<p>Chapter text</p>';
    });

    const pending = downloadChapters(batch, jest.fn(), {
      postWarning: jest.fn(),
      updateCheckpoint: jest.fn(),
    });

    await new Promise(resolve => setTimeout(resolve, 10));
    expect(started).toBeGreaterThan(1);

    releaseFirst();
    await expect(pending).resolves.toBeUndefined();
  });

  it('does not move the checkpoint past a chapter that is still downloading', async () => {
    let releaseFirst = () => {};
    const firstDownload = new Promise<void>(resolve => {
      releaseFirst = resolve;
    });
    mockParseChapter.mockImplementation(async path => {
      if (path === '1') {
        await firstDownload;
      }
      return '<p>Chapter text</p>';
    });
    const updateCheckpoint = jest.fn<Promise<void>, [string]>();

    const pending = downloadChapters(batch, jest.fn(), {
      postWarning: jest.fn(),
      updateCheckpoint,
    });

    const checkpointedIndexes = () =>
      updateCheckpoint.mock.calls.map(
        ([value]) => JSON.parse(value).nextIndex as number,
      );

    await waitFor(() => expect(updateCheckpoint).toHaveBeenCalled());
    expect(checkpointedIndexes().every(index => index === 0)).toBe(true);

    releaseFirst();
    await expect(pending).resolves.toBeUndefined();
    expect(checkpointedIndexes()[checkpointedIndexes().length - 1]).toBe(4);
  });
});

describe('chapter images', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getChapterDownloadCooldownMs).mockReturnValue(0);
    jest.mocked(downloadFile).mockReset().mockResolvedValue(undefined);
    mockParseChapter.mockReset();
  });

  it('downloads repeated images once and keeps inline data images', async () => {
    mockParseChapter.mockResolvedValue(
      '<p>Text</p>' +
        '<img src="https://source.example/cover.png">' +
        '<img src="https://source.example/cover.png">' +
        '<img src="data:image/png;base64,AAAA">',
    );

    await downloadChapters(
      {
        novelName: 'Images',
        novelId: 1,
        chapters: [{ chapterId: 1, chapterName: 'Chapter 1' }],
      },
      jest.fn(),
      { postWarning: jest.fn(), updateCheckpoint: jest.fn() },
    );

    expect(downloadFile).toHaveBeenCalledTimes(1);
    expect(downloadFile).toHaveBeenCalledWith(
      'https://source.example/cover.png',
      expect.stringMatching(/\/1\/0\.b64\.png$/),
      { headers: { Referer: 'https://source.example/' } },
    );

    const html = jest
      .mocked(NativeFile.writeFile)
      .mock.calls.find(([path]) => String(path).endsWith('/index.html'))?.[1];
    expect(html).toContain('data:image/png;base64,AAAA');
    expect(html?.match(/file:\/\/[^"]*\/1\/0\.b64\.png/g)).toHaveLength(2);
  });

  const downloadSingleChapter = () =>
    downloadChapters(
      {
        novelName: 'Images',
        novelId: 1,
        chapters: [{ chapterId: 1, chapterName: 'Chapter 1' }],
      },
      jest.fn(),
      { postWarning: jest.fn(), updateCheckpoint: jest.fn() },
    );

  const writtenHtml = () =>
    jest
      .mocked(NativeFile.writeFile)
      .mock.calls.find(([path]) => String(path).endsWith('/index.html'))?.[1];

  it('localizes srcset, data-src and protocol-relative images', async () => {
    mockParseChapter.mockResolvedValue(
      '<img srcset="//cdn.example/a.jpg 480w, /img/b.jpg 800w">' +
        '<img data-src="https://cdn.example/c.jpg">',
    );

    await downloadSingleChapter();

    expect(downloadFile).toHaveBeenCalledTimes(3);
    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/a.jpg',
      expect.stringMatching(/\/1\/0\.b64\.png$/),
      expect.anything(),
    );
    expect(downloadFile).toHaveBeenCalledWith(
      'https://source.example/img/b.jpg',
      expect.stringMatching(/\/1\/1\.b64\.png$/),
      expect.anything(),
    );
    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/c.jpg',
      expect.stringMatching(/\/1\/2\.b64\.png$/),
      expect.anything(),
    );

    const html = writtenHtml();
    expect(html).toMatch(
      /srcset="file:\/\/[^"]*\/1\/0\.b64\.png 480w, file:\/\/[^"]*\/1\/1\.b64\.png 800w"/,
    );
    expect(html).toContain('/1/2.b64.png');
  });

  it('keeps the chapter when an image download fails, leaving the remote URL', async () => {
    mockParseChapter.mockResolvedValue(
      '<img src="https://cdn.example/missing.jpg" alt="cover">' +
        '<img src="https://cdn.example/ok.jpg">',
    );
    jest
      .mocked(downloadFile)
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValue(undefined);

    await expect(downloadSingleChapter()).resolves.toBeUndefined();

    const html = writtenHtml();
    expect(html).toContain('src="https://cdn.example/missing.jpg"');
    expect(html).toContain('alt="cover"');
    expect(html).toContain('/1/1.b64.png');
  });
});

const baseMeta: BackgroundTaskMetadata = {
  name: 'Download',
  isRunning: true,
  progress: 0,
  progressText: '',
};

describe('download rate-limit retry', () => {
  const updateCheckpoint = jest.fn<Promise<void>, [string]>();
  const postWarning = jest.fn<Promise<void>, [string, string]>();

  const setupContext = (): BackgroundTaskExecutionContext => ({
    updateCheckpoint,
    postWarning,
  });

  const singleChapterBatch = {
    novelName: 'Test Novel',
    novelId: 1,
    chapters: [{ chapterId: 1, chapterName: 'Chapter 1' }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(sleep).mockResolvedValue(undefined);
    jest.mocked(getChapterDownloadCooldownMs).mockReturnValue(1000);
    updateCheckpoint.mockReset().mockResolvedValue(undefined);
    postWarning.mockReset().mockResolvedValue(undefined);
    mockParseChapter.mockReset();
  });

  const expectRateLimitBackoff = () => {
    const calls = jest.mocked(sleep).mock.calls;
    const backoff = calls[calls.length - 1]?.[0];
    expect(backoff).toBeGreaterThan(3000);
    expect(backoff).toBeLessThanOrEqual(3500);
  };

  it('retries once after backoff on a 429 rate-limit error and saves clean checkpoint on success', async () => {
    mockParseChapter
      .mockRejectedValueOnce(
        createPluginError(PluginError.RateLimited, { status: 429 }),
      )
      .mockResolvedValueOnce('<p>Chapter 1 content</p>');

    const setMeta: TaskProgressUpdater = jest.fn(transformer => {
      transformer(baseMeta);
    });

    await expect(
      downloadChapters(singleChapterBatch, setMeta, setupContext()),
    ).resolves.toBeUndefined();

    expect(mockParseChapter).toHaveBeenCalledTimes(2);
    expectRateLimitBackoff();
    expect(postWarning).not.toHaveBeenCalled();
    expect(updateCheckpoint).toHaveBeenCalledWith(
      JSON.stringify({ nextIndex: 1, failures: [] }),
    );
  });

  it('records failure in checkpoint, posts warning once, and throws when the rate-limit retry also fails', async () => {
    const rateLimitError = createPluginError(PluginError.RateLimited, {
      status: 429,
    });
    mockParseChapter
      .mockRejectedValueOnce(rateLimitError)
      .mockRejectedValueOnce(rateLimitError);

    const setMeta: TaskProgressUpdater = jest.fn();

    await expect(
      downloadChapters(singleChapterBatch, setMeta, setupContext()),
    ).rejects.toThrow(
      `1 of 1 chapters failed: Chapter 1: ${PluginError.RateLimited}`,
    );

    expect(mockParseChapter).toHaveBeenCalledTimes(2);
    expectRateLimitBackoff();
    expect(postWarning).toHaveBeenCalledTimes(1);
    expect(postWarning).toHaveBeenCalledWith(
      'Chapter download failed for Test Novel',
      `Chapter 1: ${PluginError.RateLimited}`,
    );
    expect(updateCheckpoint).toHaveBeenCalledWith(
      JSON.stringify({
        nextIndex: 1,
        failures: [`Chapter 1: ${PluginError.RateLimited}`],
      }),
    );
  });

  it('does not retry on ordinary non-rate-limit errors', async () => {
    mockParseChapter.mockRejectedValueOnce(
      createPluginError(PluginError.EmptyContent),
    );

    const setMeta: TaskProgressUpdater = jest.fn();

    await expect(
      downloadChapters(singleChapterBatch, setMeta, setupContext()),
    ).rejects.toThrow(
      `1 of 1 chapters failed: Chapter 1: ${PluginError.EmptyContent}`,
    );

    expect(mockParseChapter).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(postWarning).toHaveBeenCalledTimes(1);
    expect(updateCheckpoint).toHaveBeenCalledWith(
      JSON.stringify({
        nextIndex: 1,
        failures: [`Chapter 1: ${PluginError.EmptyContent}`],
      }),
    );
  });

  it('aborts before retrying if the task is paused during rate-limit backoff', async () => {
    mockParseChapter.mockRejectedValueOnce(
      createPluginError(PluginError.RateLimited, { status: 429 }),
    );

    let paused = false;
    jest.mocked(sleep).mockImplementationOnce(async () => {
      paused = true;
    });

    const setMeta: TaskProgressUpdater = jest.fn(() => {
      if (paused) {
        throw new Error('Background task pause');
      }
    });

    await expect(
      downloadChapters(singleChapterBatch, setMeta, setupContext()),
    ).rejects.toThrow('Background task pause');

    expect(mockParseChapter).toHaveBeenCalledTimes(1);
    expect(updateCheckpoint).not.toHaveBeenCalled();
    expect(postWarning).not.toHaveBeenCalled();
  });
});
