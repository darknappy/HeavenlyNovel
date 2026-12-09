import { createLocalTtsSession, type LocalTtsChunk } from '../localSession';
import NativeBackgroundTasks from '@modules/native-background-tasks';

type StartedSource = { when: number; duration: number; rate: number };

const mockStarted: StartedSource[] = [];
let mockStopped = 0;

jest.mock('@modules/native-background-tasks', () => ({
  __esModule: true,
  default: {
    sleep: (milliseconds: number) =>
      new Promise<void>(resolve => setTimeout(resolve, milliseconds)),
    setPlaybackActive: jest.fn(() => Promise.resolve()),
  },
}));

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
        playbackRate: { value: 1 },
        connect: () => undefined,
        start: (when = 0) => {
          if (source.buffer) {
            mockStarted.push({
              when,
              duration: source.buffer.length / source.buffer.sampleRate,
              rate: source.playbackRate.value,
            });
          }
        },
        stop: () => {
          mockStopped += 1;
        },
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

const sleep = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

const waitFor = async (predicate: () => boolean) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) {
      return;
    }
    await sleep(20);
  }
  throw new Error('The playback condition was not reached in time.');
};

const createSession = (playbackRate?: (rate?: number) => number) => {
  const session = createLocalTtsSession<
    { synthesizeStop?: () => void },
    'voice'
  >({
    sampleRate: 100,
    defaultVoice: 'voice',
    isVoice: (value): value is 'voice' => value === 'voice',
    clampSpeed: rate => rate ?? 1,
    playbackRate,
    loadPipeline: async () => ({ synthesizeStop: jest.fn() }),
    prebufferSeconds: 0.4,
    lookaheadSeconds: 0.6,
    synthesize: async function* (): AsyncGenerator<LocalTtsChunk> {
      for (let chunk = 0; chunk < 2; chunk += 1) {
        await Promise.resolve();
        yield { audio: new Float32Array(20), sampleRate: 100 };
      }
    },
  });
  return session;
};

const loadQueue = (
  session: ReturnType<typeof createSession>,
  expectContinuation: boolean,
  rate = 1,
) =>
  session.load(
    [
      { id: '0', text: 'First paragraph' },
      { id: '1', text: 'Second paragraph' },
    ],
    0,
    { novelName: 'Novel', chapterName: 'Chapter' },
    { rate, pitch: 1 },
    { expectContinuation },
  );

describe('local TTS playback session', () => {
  beforeEach(() => {
    mockStarted.length = 0;
    mockStopped = 0;
  });

  it('schedules every chunk after the previous one instead of overlapping', async () => {
    const session = createSession();
    await loadQueue(session, false);
    const finished = new Promise<void>(resolve => {
      session.addOnStateChangedListener(state => {
        if (state === 'completed') {
          resolve();
        }
      });
    });

    await session.play();
    await finished;

    expect(mockStarted).toHaveLength(4);
    for (let index = 1; index < mockStarted.length; index += 1) {
      const previous = mockStarted[index - 1];
      expect(mockStarted[index].when).toBeGreaterThanOrEqual(
        previous.when + previous.duration / previous.rate - 0.001,
      );
    }
  });

  it('scales scheduled audio by the playback rate', async () => {
    const session = createSession(() => 2);
    await loadQueue(session, false);
    const finished = new Promise<void>(resolve => {
      session.addOnStateChangedListener(state => {
        if (state === 'completed') {
          resolve();
        }
      });
    });

    await session.play();
    await finished;

    expect(mockStarted.length).toBeGreaterThan(1);
    expect(mockStarted.every(source => source.rate === 2)).toBe(true);
    expect(mockStarted[1].when - mockStarted[0].when).toBeCloseTo(
      mockStarted[0].duration / mockStarted[0].rate,
      1,
    );
  });

  it('reports loading at the end when the next chapter is expected', async () => {
    const session = createSession();
    await loadQueue(session, true);
    let lastState = '';
    const loading = new Promise<void>(resolve => {
      session.addOnStateChangedListener(state => {
        lastState = state;
        if (state === 'loading') {
          resolve();
        }
      });
    });

    await session.play();
    await loading;

    expect(lastState).toBe('loading');
    expect(mockStarted.length).toBeGreaterThan(0);
  });

  it('does not restart the queue when play is pressed at the end', async () => {
    const session = createSession();
    await loadQueue(session, false);
    let completedCount = 0;
    const completed = new Promise<void>(resolve => {
      session.addOnStateChangedListener(state => {
        if (state === 'completed') {
          completedCount += 1;
          resolve();
        }
      });
    });
    await session.play();
    await completed;
    const scheduled = mockStarted.length;

    await session.play();

    expect(mockStarted).toHaveLength(scheduled);
    expect(completedCount).toBe(2);
  });

  it('holds the playback wake lock only while speaking', async () => {
    const setPlaybackActive = jest.mocked(
      NativeBackgroundTasks.setPlaybackActive,
    );
    setPlaybackActive.mockClear();
    const session = createSession();
    await loadQueue(session, false);

    await session.play();
    await waitFor(() => mockStarted.length > 0);
    expect(setPlaybackActive).toHaveBeenCalledWith(true);

    await session.pause();
    expect(setPlaybackActive).toHaveBeenLastCalledWith(false);
  });

  it('stops the scheduled audio when the session is paused', async () => {
    const session = createSession();
    await loadQueue(session, false);

    await session.play();
    await waitFor(() => mockStarted.length > 0);
    await session.pause();

    expect(mockStopped).toBeGreaterThan(0);
  });
});
