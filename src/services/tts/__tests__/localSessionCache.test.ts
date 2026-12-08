import {
  createLocalTtsSession,
  type LocalTtsChunk,
  type TtsPrepareProgress,
} from '../localSession';

type StartedSource = { when: number; duration: number };

const mockStarted: StartedSource[] = [];

jest.mock('react-native-audio-api', () => {
  class MockAudioContext {
    readonly destination = {};
    private readonly startedAt = Date.now();

    get currentTime() {
      return (Date.now() - this.startedAt) / 1000;
    }

    createBuffer(_channels: number, length: number, sampleRate: number) {
      return {
        length,
        sampleRate,
        getChannelData: () => new Float32Array(length),
      };
    }

    createBufferSource() {
      const source = {
        buffer: null as {
          length: number;
          sampleRate: number;
        } | null,
        connect: () => undefined,
        start: (when = 0) => {
          if (source.buffer) {
            mockStarted.push({
              when,
              duration: source.buffer.length / source.buffer.sampleRate,
            });
          }
        },
        stop: () => undefined,
        onended: null as (() => void) | null,
      };
      return source;
    }

    resume() {
      return Promise.resolve();
    }
  }

  return { AudioContext: MockAudioContext };
});

jest.mock('react-native-blob-util', () => {
  const files = new Map<string, string>();
  const folders = new Set<string>();
  const fs = {
    dirs: { CacheDir: '/cache' },
    exists: async (path: string) => files.has(path) || folders.has(path),
    mkdir: async (path: string) => {
      folders.add(path);
    },
    writeFile: async (path: string, data: string) => {
      files.set(path, data);
    },
    mv: async (from: string, to: string) => {
      const data = files.get(from);
      if (data === undefined) {
        throw new Error(`Missing temp file ${from}`);
      }
      files.set(to, data);
      files.delete(from);
    },
    readFile: async (path: string) => {
      const data = files.get(path);
      if (data === undefined) {
        throw new Error(`Missing file ${path}`);
      }
      return data;
    },
    stat: async (path: string) => {
      const data = files.get(path);
      if (data === undefined) {
        throw new Error(`Missing file ${path}`);
      }
      return { size: Buffer.from(data, 'base64').length };
    },
    ls: async () => [],
    lstat: async () => [],
    unlink: async (path: string) => {
      files.delete(path);
    },
  };
  return { __esModule: true, default: { fs } };
});

const sleep = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

const waitFor = async (predicate: () => boolean) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) {
      return;
    }
    await sleep(20);
  }
  throw new Error('The playback condition was not reached in time.');
};

const createSession = (
  language?: string,
  cacheEnabled?: (settings: { kokoroPrecache?: boolean }) => boolean,
) => {
  let synthesizeCalls = 0;
  const languages: (string | undefined)[] = [];
  const session = createLocalTtsSession<
    { synthesizeStop?: () => void },
    'voice'
  >({
    sampleRate: 100,
    defaultVoice: 'voice',
    isVoice: (value): value is 'voice' => value === 'voice',
    clampSpeed: rate => rate ?? 1,
    loadPipeline: async () => ({ synthesizeStop: jest.fn() }),
    language: () => language,
    synthesize: async function* (
      _pipeline,
      _text,
      options,
    ): AsyncGenerator<LocalTtsChunk> {
      synthesizeCalls += 1;
      languages.push(options.language);
      for (let chunk = 0; chunk < 2; chunk += 1) {
        await Promise.resolve();
        yield { audio: new Float32Array(20), sampleRate: 100 };
      }
    },
    cache: { engine: 'test', textVersion: 'v1', enabled: cacheEnabled },
  });
  return {
    session,
    getSynthesizeCalls: () => synthesizeCalls,
    getLanguages: () => languages,
  };
};

const loadQueue = (
  session: ReturnType<typeof createSession>['session'],
  suffix = 'progress',
  settings: { rate: number; pitch: number; kokoroPrecache?: boolean } = {
    rate: 1,
    pitch: 1,
  },
) =>
  session.load(
    [
      { id: '0', text: `First cached paragraph ${suffix}` },
      { id: '1', text: `Second cached paragraph ${suffix}` },
    ],
    0,
    { novelName: 'Novel', chapterName: 'Chapter' },
    settings,
    { expectContinuation: false },
  );

const playUntilCompleted = async (
  session: ReturnType<typeof createSession>['session'],
) => {
  const completed = new Promise<void>(resolve => {
    session.addOnStateChangedListener(state => {
      if (state === 'completed') {
        resolve();
      }
    });
  });
  await session.play();
  await completed;
};

describe('cached local TTS playback', () => {
  beforeEach(() => {
    mockStarted.length = 0;
  });

  it('waits for the lead, reports progress and plays without overlaps', async () => {
    const { session, getSynthesizeCalls } = createSession();
    const progress: TtsPrepareProgress[] = [];
    session.addOnPrepareProgressListener?.(value => progress.push(value));
    await loadQueue(session);

    await playUntilCompleted(session);

    expect(getSynthesizeCalls()).toBe(2);
    expect(mockStarted).toHaveLength(2);
    for (let index = 1; index < mockStarted.length; index += 1) {
      const previous = mockStarted[index - 1];
      expect(mockStarted[index].when).toBeGreaterThanOrEqual(
        previous.when + previous.duration - 0.001,
      );
    }
    expect(progress.some(value => value.waiting)).toBe(true);
    expect(progress.some(value => value.readyParagraphs > 0)).toBe(true);
    expect(progress.at(-1)?.waiting).toBe(false);
  });

  it('passes the resolved language to every synthesis call', async () => {
    const { session, getLanguages } = createSession('es');
    await loadQueue(session, 'language');
    await playUntilCompleted(session);

    expect(getLanguages()).toEqual(['es', 'es']);
  });

  it('streams without preloading and switches to the cache when asked', async () => {
    const { session, getSynthesizeCalls } = createSession(undefined, settings =>
      Boolean(settings.kokoroPrecache),
    );
    const progress: TtsPrepareProgress[] = [];
    session.addOnPrepareProgressListener?.(value => progress.push(value));

    await loadQueue(session, 'mode-switch');
    await playUntilCompleted(session);

    expect(getSynthesizeCalls()).toBe(2);
    expect(progress).toHaveLength(0);

    await loadQueue(session, 'mode-switch', {
      rate: 1,
      pitch: 1,
      kokoroPrecache: true,
    });
    await playUntilCompleted(session);

    expect(getSynthesizeCalls()).toBe(4);
    expect(progress.some(value => value.waiting)).toBe(true);

    const startedWhileCached = mockStarted.length;
    await loadQueue(session, 'mode-switch', {
      rate: 1,
      pitch: 1,
      kokoroPrecache: true,
    });
    await playUntilCompleted(session);

    expect(getSynthesizeCalls()).toBe(4);
    await waitFor(() => mockStarted.length === startedWhileCached + 2);
  });

  it('plays a repeated chapter from the disk cache without synthesizing again', async () => {
    const { session, getSynthesizeCalls } = createSession();
    await loadQueue(session, 'reuse');
    await playUntilCompleted(session);

    expect(getSynthesizeCalls()).toBe(2);
    const startedFirstTime = mockStarted.length;

    await loadQueue(session, 'reuse');
    await playUntilCompleted(session);

    expect(getSynthesizeCalls()).toBe(2);
    await waitFor(() => mockStarted.length === startedFirstTime + 2);
  });
});
