import type {
  TtsLoadOptions,
  TtsMetadata,
  TtsParagraph,
  TtsPlaybackState,
  TtsProgress,
  TtsSession,
  TtsSettings,
  TtsSleepTimerConfig,
  TtsSleepTimerState,
} from '@modules/nitro-tts';

export type TtsSessionLike = TtsSession;

interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

interface BufferSourceLike {
  buffer: AudioBufferLike | null;
  connect(node: unknown): void;
  start(when?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

interface AudioContextLike {
  currentTime: number;
  destination: unknown;
  createBuffer(
    channels: number,
    length: number,
    sampleRate: number,
  ): AudioBufferLike;
  createBufferSource(): BufferSourceLike;
  resume?(): Promise<void>;
  close?(): Promise<void>;
}

interface AudioApiLike {
  AudioContext: new (options?: { sampleRate?: number }) => AudioContextLike;
}

let audioApiModule: AudioApiLike | null | undefined;

const getAudioApi = (): AudioApiLike | null => {
  if (audioApiModule !== undefined) {
    return audioApiModule;
  }
  try {
    audioApiModule = require('react-native-audio-api') as AudioApiLike;
  } catch {
    audioApiModule = null;
  }
  return audioApiModule;
};

export interface LocalTtsChunk {
  audio: Float32Array;
  sampleRate: number;
}

export interface LocalTtsPipeline {
  synthesizeStop?(): void;
}

export interface LocalTtsSessionConfig<
  TPipeline extends LocalTtsPipeline,
  TVoice extends string,
> {
  sampleRate: number;
  defaultVoice: TVoice;
  isVoice: (value?: string) => value is TVoice;
  clampSpeed: (rate?: number) => number;
  loadPipeline: () => Promise<TPipeline>;
  synthesize: (
    pipeline: TPipeline,
    text: string,
    options: { voice: TVoice; speed: number; settings: TtsSettings },
  ) => AsyncIterable<LocalTtsChunk>;
  /** Seconds of audio synthesized before the first sound starts. */
  prebufferSeconds?: number;
  /** Maximum seconds of audio queued ahead of playback. */
  lookaheadSeconds?: number;
}

const START_DELAY_SECONDS = 0.06;
const WAIT_INTERVAL_MS = 60;
const DEFAULT_PREBUFFER_SECONDS = 3;
const DEFAULT_LOOKAHEAD_SECONDS = 12;

const sleep = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

/**
 * Shared playback for the on-device engines.
 *
 * The engines stream short audio chunks, and synthesis can be slower than
 * playback. Scheduling every chunk the moment it arrives makes a lagging chunk
 * start in the past, so it overlaps the previous one. This session keeps a
 * prebuffer, only schedules chunks ahead of the audio clock, and never lets a
 * new run start while the previous synthesis is still in flight.
 */
export const createLocalTtsSession = <
  TPipeline extends LocalTtsPipeline,
  TVoice extends string,
>(
  config: LocalTtsSessionConfig<TPipeline, TVoice>,
): TtsSessionLike => {
  const stateListeners = new Set<(state: TtsPlaybackState) => void>();
  const progressListeners = new Set<(progress: TtsProgress) => void>();
  const errorListeners = new Set<(message: string) => void>();
  const sleepListeners = new Set<(state: TtsSleepTimerState) => void>();

  let context: AudioContextLike | null = null;
  let pipeline: Promise<TPipeline> | null = null;
  let paragraphs: TtsParagraph[] = [];
  let index = 0;
  let playing = false;
  let generation = 0;
  let settings: TtsSettings = { rate: 1, pitch: 1 };
  let voice = config.defaultVoice;
  let speed = config.clampSpeed(settings.rate);
  let expectContinuation = false;
  let pumpPromise: Promise<void> | null = null;
  const activeSources = new Set<BufferSourceLike>();
  const progressTimers = new Set<ReturnType<typeof setTimeout>>();
  let sleepTimerState: TtsSleepTimerState = { active: false, expired: false };
  let sleepHandle: ReturnType<typeof setInterval> | null = null;
  let remainingSeconds = 0;
  let remainingChapters = 0;

  const emitState = (state: TtsPlaybackState) =>
    stateListeners.forEach(listener => listener(state));

  const emitProgress = () =>
    progressListeners.forEach(listener =>
      listener({
        index,
        total: paragraphs.length,
        paragraphId: paragraphs[index]?.id ?? '',
      }),
    );

  const emitError = (error: unknown) =>
    errorListeners.forEach(listener =>
      listener(error instanceof Error ? error.message : String(error)),
    );

  const emitSleepTimer = () =>
    sleepListeners.forEach(listener => listener({ ...sleepTimerState }));

  const stopSources = () => {
    activeSources.forEach(source => {
      try {
        source.stop();
      } catch {
        // Already finished: stopping it again is harmless.
      }
    });
    activeSources.clear();
  };

  const stopProgressTimers = () => {
    progressTimers.forEach(timer => clearTimeout(timer));
    progressTimers.clear();
  };

  const abortSynthesis = () => {
    const pending = pipeline;
    if (!pending) {
      return;
    }
    void pending
      .then(runner => runner.synthesizeStop?.())
      .catch(() => undefined);
  };

  const ensureContext = (): AudioContextLike | null => {
    if (context) {
      return context;
    }
    const api = getAudioApi();
    if (!api) {
      return null;
    }
    context = new api.AudioContext({ sampleRate: config.sampleRate });
    const resumed = context.resume?.();
    if (resumed) {
      void resumed.catch(() => undefined);
    }
    return context;
  };

  const ensurePipeline = (): Promise<TPipeline> => {
    if (!pipeline) {
      pipeline = config.loadPipeline().catch(error => {
        pipeline = null;
        throw error;
      });
    }
    return pipeline;
  };

  const waitUntil = async (time: number, token: number) => {
    const ctx = context;
    if (!ctx) {
      return;
    }
    while (token === generation && playing && ctx.currentTime < time) {
      await sleep(WAIT_INTERVAL_MS);
    }
    if (token !== generation || !playing) {
      stopSources();
    }
  };

  const waitForRoom = async (cursor: number, token: number) => {
    const ctx = context;
    if (!ctx) {
      return false;
    }
    const lookahead = config.lookaheadSeconds ?? DEFAULT_LOOKAHEAD_SECONDS;
    while (
      token === generation &&
      playing &&
      cursor - ctx.currentTime > lookahead
    ) {
      await sleep(WAIT_INTERVAL_MS);
    }
    return token === generation && playing;
  };

  const scheduleProgress = (
    paragraphIndex: number,
    at: number,
    token: number,
  ) => {
    const ctx = context;
    if (!ctx) {
      return;
    }
    const delay = Math.max(0, (at - ctx.currentTime) * 1000);
    const timer = setTimeout(() => {
      progressTimers.delete(timer);
      if (token !== generation || !playing) {
        return;
      }
      index = paragraphIndex;
      emitProgress();
    }, delay);
    progressTimers.add(timer);
  };

  const scheduleAudio = (
    ctx: AudioContextLike,
    chunk: LocalTtsChunk,
    when: number,
  ) => {
    const sampleRate = chunk.sampleRate || config.sampleRate;
    const buffer = ctx.createBuffer(1, chunk.audio.length, sampleRate);
    buffer.getChannelData(0).set(chunk.audio);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(when);
    activeSources.add(source);
    source.onended = () => activeSources.delete(source);
  };

  const clearSleepTimer = (expired = false) => {
    if (sleepHandle) {
      clearInterval(sleepHandle);
      sleepHandle = null;
    }
    remainingSeconds = 0;
    remainingChapters = 0;
    sleepTimerState = { active: false, expired };
    emitSleepTimer();
  };

  const finishQueue = () => {
    playing = false;
    let expiredAtBoundary = false;
    if (sleepTimerState.active && sleepTimerState.mode === 'chapters') {
      remainingChapters -= 1;
      if (remainingChapters <= 0) {
        clearSleepTimer(true);
        expiredAtBoundary = true;
      } else {
        sleepTimerState = { ...sleepTimerState, remainingChapters };
        emitSleepTimer();
      }
    }
    if (expectContinuation) {
      emitState('loading');
    } else {
      emitState('completed');
      if (!expiredAtBoundary) {
        clearSleepTimer(false);
      }
    }
  };

  const pump = async (token: number) => {
    try {
      const runner = await ensurePipeline();
      if (token !== generation || !playing) {
        return;
      }
      const ctx = ensureContext();
      if (!ctx) {
        throw new Error(
          'El reproductor de audio no está disponible en esta compilación de la app.',
        );
      }
      await ctx.resume?.();
      if (token !== generation || !playing) {
        return;
      }
      emitState('playing');

      const prebuffer = config.prebufferSeconds ?? DEFAULT_PREBUFFER_SECONDS;
      const scheduledProgress = new Set<number>();
      let pending: { chunk: LocalTtsChunk; paragraphIndex: number }[] = [];
      let pendingDuration = 0;
      let cursor = 0;
      let started = false;

      const schedule = (chunk: LocalTtsChunk, paragraphIndex: number) => {
        if (!scheduledProgress.has(paragraphIndex)) {
          scheduledProgress.add(paragraphIndex);
          scheduleProgress(paragraphIndex, cursor, token);
        }
        scheduleAudio(ctx, chunk, cursor);
        cursor += chunk.audio.length / (chunk.sampleRate || config.sampleRate);
      };

      const flushPending = () => {
        if (pending.length === 0) {
          return;
        }
        cursor = Math.max(cursor, ctx.currentTime + START_DELAY_SECONDS);
        pending.forEach(item => schedule(item.chunk, item.paragraphIndex));
        pending = [];
        pendingDuration = 0;
        started = true;
      };

      for (
        let paragraphIndex = index;
        paragraphIndex < paragraphs.length;
        paragraphIndex += 1
      ) {
        if (token !== generation || !playing) {
          runner.synthesizeStop?.();
          return;
        }
        const text = paragraphs[paragraphIndex]?.text ?? '';
        if (!text.trim()) {
          continue;
        }

        for await (const chunk of config.synthesize(runner, text, {
          voice,
          speed,
          settings,
        })) {
          if (token !== generation || !playing) {
            runner.synthesizeStop?.();
            return;
          }
          if (chunk.audio.length === 0) {
            continue;
          }

          if (!started) {
            pending.push({ chunk, paragraphIndex });
            pendingDuration +=
              chunk.audio.length / (chunk.sampleRate || config.sampleRate);
            if (pendingDuration < prebuffer) {
              continue;
            }
            flushPending();
            continue;
          }

          if (!(await waitForRoom(cursor, token))) {
            runner.synthesizeStop?.();
            return;
          }
          cursor = Math.max(cursor, ctx.currentTime + START_DELAY_SECONDS);
          schedule(chunk, paragraphIndex);
        }
      }

      if (!started) {
        flushPending();
      }
      if (!started) {
        finishQueue();
        return;
      }

      await waitUntil(cursor, token);
      if (token === generation && playing) {
        finishQueue();
      }
    } catch (error) {
      if (token === generation) {
        playing = false;
        stopSources();
        stopProgressTimers();
        emitState('error');
        emitError(error);
      }
    }
  };

  const startPump = (token: number) => {
    abortSynthesis();
    const previous = pumpPromise;
    const task = (async () => {
      if (previous) {
        await previous.catch(() => undefined);
      }
      if (token !== generation || !playing) {
        return;
      }
      await pump(token);
    })();
    pumpPromise = task;
    const clear = () => {
      if (pumpPromise === task) {
        pumpPromise = null;
      }
    };
    void task.then(clear, clear);
    return task;
  };

  const restart = () => {
    generation += 1;
    stopSources();
    stopProgressTimers();
    abortSynthesis();
    if (playing) {
      emitState('playing');
      void startPump(generation);
    }
  };

  return {
    async load(
      nextParagraphs: TtsParagraph[],
      initialIndex: number,
      _metadata: TtsMetadata,
      nextSettings: TtsSettings,
      options: TtsLoadOptions,
    ) {
      playing = false;
      generation += 1;
      stopSources();
      stopProgressTimers();
      abortSynthesis();
      paragraphs = nextParagraphs;
      index = Math.min(
        Math.max(0, initialIndex),
        Math.max(0, nextParagraphs.length - 1),
      );
      settings = nextSettings;
      if (config.isVoice(nextSettings.voiceIdentifier)) {
        voice = nextSettings.voiceIdentifier;
      }
      speed = config.clampSpeed(nextSettings.rate);
      expectContinuation = options.expectContinuation;
      emitProgress();
      emitState('paused');
    },

    async play() {
      if (paragraphs.length === 0) {
        return;
      }
      if (index >= paragraphs.length) {
        index = 0;
      }
      if (playing && pumpPromise) {
        return;
      }
      playing = true;
      generation += 1;
      emitState('playing');
      void startPump(generation);
    },

    async pause() {
      if (!playing) {
        return;
      }
      playing = false;
      generation += 1;
      stopSources();
      stopProgressTimers();
      abortSynthesis();
      emitState('paused');
    },

    async stop() {
      playing = false;
      generation += 1;
      stopSources();
      stopProgressTimers();
      abortSynthesis();
      paragraphs = [];
      index = 0;
      expectContinuation = false;
      clearSleepTimer();
      emitState('idle');
    },

    async skipPrevious() {
      index = Math.max(0, index - 1);
      restart();
      emitProgress();
    },

    async skipNext() {
      index = Math.min(paragraphs.length - 1, index + 1);
      restart();
      emitProgress();
    },

    async replayCurrent() {
      restart();
      emitProgress();
    },

    async seekTo(nextIndex: number) {
      index = Math.min(
        Math.max(0, nextIndex),
        Math.max(0, paragraphs.length - 1),
      );
      restart();
      emitProgress();
    },

    async updateSettings(nextSettings: TtsSettings) {
      settings = nextSettings;
      if (config.isVoice(nextSettings.voiceIdentifier)) {
        voice = nextSettings.voiceIdentifier;
      }
      speed = config.clampSpeed(nextSettings.rate);
    },

    async setSleepTimer(timerConfig: TtsSleepTimerConfig) {
      clearSleepTimer();
      if (timerConfig.mode === 'duration' && timerConfig.durationSeconds) {
        remainingSeconds = Math.max(1, Math.round(timerConfig.durationSeconds));
        sleepTimerState = {
          active: true,
          expired: false,
          mode: 'duration',
          remainingSeconds,
        };
        sleepHandle = setInterval(() => {
          remainingSeconds -= 1;
          if (remainingSeconds <= 0) {
            playing = false;
            generation += 1;
            stopSources();
            stopProgressTimers();
            abortSynthesis();
            emitState('paused');
            clearSleepTimer(true);
            return;
          }
          sleepTimerState = {
            ...sleepTimerState,
            remainingSeconds,
          };
          emitSleepTimer();
        }, 1000);
      } else {
        remainingChapters = Math.max(1, timerConfig.chapterCount ?? 1);
        sleepTimerState = {
          active: true,
          expired: false,
          mode: 'chapters',
          remainingChapters,
        };
      }
      emitSleepTimer();
    },

    async cancelSleepTimer() {
      clearSleepTimer();
    },

    addOnStateChangedListener(listener: (state: TtsPlaybackState) => void) {
      stateListeners.add(listener);
      return { remove: () => stateListeners.delete(listener) };
    },

    addOnProgressChangedListener(listener: (progress: TtsProgress) => void) {
      progressListeners.add(listener);
      return { remove: () => progressListeners.delete(listener) };
    },

    addOnErrorListener(listener: (message: string) => void) {
      errorListeners.add(listener);
      return { remove: () => errorListeners.delete(listener) };
    },

    addOnSleepTimerChangedListener(
      listener: (state: TtsSleepTimerState) => void,
    ) {
      sleepListeners.add(listener);
      return { remove: () => sleepListeners.delete(listener) };
    },
  } as unknown as TtsSessionLike;
};
