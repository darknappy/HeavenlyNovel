import { createLocalTtsSession, type LocalTtsChunk } from '../localSession';

type StartedSource = { when: number; duration: number };

const mockStarted: StartedSource[] = [];
let mockStopped = 0;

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

const createSession = () => {
  const session = createLocalTtsSession<
    { synthesizeStop?: () => void },
    'voice'
  >({
    sampleRate: 100,
    defaultVoice: 'voice',
    isVoice: (value): value is 'voice' => value === 'voice',
    clampSpeed: rate => rate ?? 1,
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
) =>
  session.load(
    [
      { id: '0', text: 'First paragraph' },
      { id: '1', text: 'Second paragraph' },
    ],
    0,
    { novelName: 'Novel', chapterName: 'Chapter' },
    { rate: 1, pitch: 1 },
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
        previous.when + previous.duration - 0.001,
      );
    }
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

  it('stops the scheduled audio when the session is paused', async () => {
    const session = createSession();
    await loadQueue(session, false);

    await session.play();
    await waitFor(() => mockStarted.length > 0);
    await session.pause();

    expect(mockStopped).toBeGreaterThan(0);
  });
});
