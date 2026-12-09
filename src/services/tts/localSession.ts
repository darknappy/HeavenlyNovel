import type {
  ListenerSubscription,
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

import { setPlaybackKeepAwake, sleepFor } from './backgroundTimer';
import {
  cachedParagraphSeconds,
  concatPcm16,
  floatToPcm16,
  paragraphCachePath,
  pcm16ToFloat,
  pruneTtsCache,
  readParagraph,
  writeParagraph,
  type TtsCacheScope,
} from './chapterCache';
import { createLocalPlaybackNotification } from './localPlaybackNotification';
import { hasEnoughLead } from './prebufferPolicy';

/** Progress of the audio that is generated ahead of playback. */
export interface TtsPrepareProgress {
  readyParagraphs: number;
  totalParagraphs: number;
  readySeconds: number;
  /** Generated audio plus an estimate for what is still missing. */
  estimatedSeconds: number;
  /** Measured synthesis time per second of audio; 0 if not measured yet. */
  rtf: number;
  /** True while playback is held back until enough audio is ready. */
  waiting: boolean;
}

export interface TtsSessionLike extends TtsSession {
  /** Local engines that cache audio report how much is ready to play. */
  addOnPrepareProgressListener?(
    listener: (progress: TtsPrepareProgress) => void,
  ): ListenerSubscription;
}

interface ReadyParagraph {
  seconds: number;
  path: string;
  /** Kept in memory only when the file could not be written. */
  mem?: Int16Array;
}

interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

interface BufferSourceLike {
  buffer: AudioBufferLike | null;
  playbackRate?: { value: number };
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
  /**
   * Extra rate applied by the player on top of the engine's own speed, for
   * engines whose native speed range is narrower than the reader slider.
   */
  playbackRate?: (rate?: number) => number;
  loadPipeline: () => Promise<TPipeline>;
  synthesize: (
    pipeline: TPipeline,
    text: string,
    options: {
      voice: TVoice;
      speed: number;
      settings: TtsSettings;
      language?: string;
    },
  ) => AsyncIterable<LocalTtsChunk>;
  /** ISO language used for this paragraph, when the engine needs one. */
  language?: (text: string) => string | undefined;
  /** Seconds of audio synthesized before the first sound starts. */
  prebufferSeconds?: number;
  /** Maximum seconds of audio queued ahead of playback. */
  lookaheadSeconds?: number;
  /**
   * Generate every paragraph into a disk cache and play from there, holding
   * playback back until it can run without stalling. Without it the engine
   * streams straight into the player.
   */
  cache?: {
    engine: string;
    textVersion?: string;
    /**
     * Whether the current settings ask for disk preloading. Return false to
     * stream from the engine instead; the session switches modes on load or
     * when its settings change.
     */
    enabled?: (settings: TtsSettings) => boolean;
  };
}

const START_DELAY_SECONDS = 0.06;
const WAIT_INTERVAL_MS = 60;
const DEFAULT_PREBUFFER_SECONDS = 3;
const DEFAULT_LOOKAHEAD_SECONDS = 12;
const CACHE_WAIT_MS = 250;
const DEFAULT_CHARS_PER_SECOND = 14;
const RTF_DECAY = 0.85;
const MIN_PLAYBACK_RATE = 0.1;
const MAX_PLAYBACK_RATE = 5;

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
  let playbackRate = 1;
  let expectContinuation = false;
  let reachedEnd = false;
  let pumpPromise: Promise<void> | null = null;
  const activeSources = new Set<BufferSourceLike>();
  const progressTimers = new Set<{ cancelled: boolean }>();
  let sleepTimerState: TtsSleepTimerState = { active: false, expired: false };
  let sleepTimerToken = 0;
  let remainingSeconds = 0;
  let remainingChapters = 0;
  let metadata: TtsMetadata | null = null;

  const notification = createLocalPlaybackNotification({
    play: () => {
      void playSession().catch(() => undefined);
    },
    pause: () => {
      void pauseSession().catch(() => undefined);
    },
    stop: () => {
      void stopSession().catch(() => undefined);
    },
    next: () => {
      void skipNextSession().catch(() => undefined);
    },
    previous: () => {
      void skipPreviousSession().catch(() => undefined);
    },
  });

  const notificationInfo = (state: 'playing' | 'paused') => ({
    title: metadata?.chapterName,
    artist: metadata?.novelName,
    artwork: metadata?.coverUri,
    state,
    speed,
  });

  // --- Cached mode: a producer fills the disk cache, the player reads from it.
  let useCache =
    config.cache !== undefined && config.cache.enabled?.(settings) !== false;
  const ready = new Map<number, ReadyParagraph>();
  const prepareListeners = new Set<(progress: TtsPrepareProgress) => void>();
  let producerToken = 0;
  let producerTask: Promise<void> | null = null;
  let producerTaskToken = -1;
  let producerError: unknown = null;
  let playhead = 0;
  let seekEpoch = 0;
  let cacheSignature = '';
  let waitingToStart = false;
  // Decayed, so recent paragraphs weigh more than the cold start.
  let rtfSynthSeconds = 0;
  let rtfAudioSeconds = 0;
  // Used to estimate the length of paragraphs that are not generated yet.
  let totalChars = 0;
  let totalAudioSeconds = 0;

  const emitState = (state: TtsPlaybackState) => {
    setPlaybackKeepAwake(state === 'playing' || state === 'loading');
    if (state === 'playing') {
      notification.show(notificationInfo('playing'));
    } else if (state === 'paused') {
      notification.update(notificationInfo('paused'));
    } else if (state === 'idle' || state === 'completed' || state === 'error') {
      notification.hide();
    }
    stateListeners.forEach(listener => listener(state));
  };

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
    progressTimers.forEach(timer => {
      timer.cancelled = true;
    });
    progressTimers.clear();
  };

  const abortSynthesis = () => {
    if (useCache) {
      // The producer keeps working through pauses and seeks; only
      // `resetProducer` stops it.
      return;
    }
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
      await sleepFor(WAIT_INTERVAL_MS);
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
      await sleepFor(WAIT_INTERVAL_MS);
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
    const timer = { cancelled: false };
    progressTimers.add(timer);
    void sleepFor(delay).then(() => {
      progressTimers.delete(timer);
      if (timer.cancelled || token !== generation || !playing) {
        return;
      }
      index = paragraphIndex;
      emitProgress();
    });
  };

  const resolvePlaybackRate = (rate?: number): number => {
    const requested = config.playbackRate?.(rate) ?? 1;
    return Number.isFinite(requested) && requested > 0
      ? Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, requested))
      : 1;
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
    if (playbackRate !== 1 && source.playbackRate) {
      source.playbackRate.value = playbackRate;
    }
    source.connect(ctx.destination);
    source.start(when);
    activeSources.add(source);
    source.onended = () => activeSources.delete(source);
  };

  const clearSleepTimer = (expired = false) => {
    sleepTimerToken += 1;
    remainingSeconds = 0;
    remainingChapters = 0;
    sleepTimerState = { active: false, expired };
    emitSleepTimer();
  };

  const finishQueue = () => {
    reachedEnd = true;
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
        cursor +=
          chunk.audio.length /
          (chunk.sampleRate || config.sampleRate) /
          playbackRate;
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
          language: config.language?.(text),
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
              chunk.audio.length /
              (chunk.sampleRate || config.sampleRate) /
              playbackRate;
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

  const cacheScope = (text = ''): TtsCacheScope => ({
    engine: config.cache?.engine ?? '',
    sampleRate: config.sampleRate,
    voice,
    speed,
    steps:
      config.cache?.engine === 'supertonic'
        ? settings.supertonicSteps
        : undefined,
    language: config.language?.(text),
    textVersion: config.cache?.textVersion,
  });

  /** First paragraph with text, used to resolve settings that depend on it. */
  const sampleText = () =>
    paragraphs.find(paragraph => paragraph.text.trim())?.text ?? '';

  const currentRtf = () =>
    rtfAudioSeconds > 0 ? rtfSynthSeconds / rtfAudioSeconds : 0;

  const estimateSeconds = (text: string) =>
    text.length /
    (totalAudioSeconds > 0 && totalChars > 0
      ? totalChars / totalAudioSeconds
      : DEFAULT_CHARS_PER_SECOND);

  const recordParagraph = (
    chars: number,
    seconds: number,
    synthSeconds?: number,
  ) => {
    totalChars += chars;
    totalAudioSeconds += seconds;
    if (synthSeconds !== undefined && seconds > 0) {
      rtfSynthSeconds = rtfSynthSeconds * RTF_DECAY + synthSeconds;
      rtfAudioSeconds = rtfAudioSeconds * RTF_DECAY + seconds;
    }
  };

  const emitPrepare = () => {
    if (prepareListeners.size === 0) {
      return;
    }
    let readySeconds = 0;
    let estimatedSeconds = 0;
    paragraphs.forEach((paragraph, i) => {
      const entry = ready.get(i);
      if (entry) {
        readySeconds += entry.seconds;
        estimatedSeconds += entry.seconds;
      } else {
        estimatedSeconds += estimateSeconds(paragraph.text);
      }
    });
    const progress: TtsPrepareProgress = {
      readyParagraphs: ready.size,
      totalParagraphs: paragraphs.length,
      readySeconds,
      estimatedSeconds,
      rtf: currentRtf(),
      waiting: waitingToStart,
    };
    prepareListeners.forEach(listener => listener(progress));
  };

  const setWaiting = (value: boolean) => {
    if (waitingToStart !== value) {
      waitingToStart = value;
      emitPrepare();
    }
  };

  // First paragraph that is not generated, preferring what is still to play.
  const nextMissing = (): number => {
    for (let i = playhead; i < paragraphs.length; i += 1) {
      if (!ready.has(i)) {
        return i;
      }
    }
    for (let i = 0; i < Math.min(playhead, paragraphs.length); i += 1) {
      if (!ready.has(i)) {
        return i;
      }
    }
    return -1;
  };

  const runProducer = async (token: number) => {
    try {
      const runner = await ensurePipeline();
      for (;;) {
        if (token !== producerToken) {
          return;
        }
        const i = nextMissing();
        if (i < 0) {
          return;
        }
        const text = paragraphs[i]?.text ?? '';
        if (!text.trim()) {
          ready.set(i, { path: '', seconds: 0 });
          continue;
        }
        const path = paragraphCachePath(cacheScope(text), text);
        const cachedSeconds = await cachedParagraphSeconds(
          path,
          config.sampleRate,
        );
        if (token !== producerToken) {
          return;
        }
        if (cachedSeconds !== null) {
          ready.set(i, { path, seconds: cachedSeconds });
          recordParagraph(text.length, cachedSeconds);
          emitPrepare();
          continue;
        }

        const epoch = seekEpoch;
        const startedAt = Date.now();
        const parts: Int16Array[] = [];
        let abandoned = false;
        for await (const chunk of config.synthesize(runner, text, {
          voice,
          speed,
          settings,
          language: config.language?.(text),
        })) {
          if (token !== producerToken) {
            runner.synthesizeStop?.();
            return;
          }
          if (epoch !== seekEpoch && i < playhead) {
            // The reader jumped past this paragraph while it was in flight.
            abandoned = true;
            runner.synthesizeStop?.();
            break;
          }
          if (chunk.audio.length > 0) {
            parts.push(floatToPcm16(chunk.audio));
          }
        }
        if (token !== producerToken) {
          return;
        }
        if (abandoned) {
          continue;
        }

        const pcm = concatPcm16(parts);
        if (pcm.length === 0) {
          ready.set(i, { path: '', seconds: 0 });
          continue;
        }
        const seconds = pcm.length / config.sampleRate;
        recordParagraph(text.length, seconds, (Date.now() - startedAt) / 1000);
        const written = await writeParagraph(path, pcm);
        if (token !== producerToken) {
          return;
        }
        ready.set(i, written ? { path, seconds } : { path, seconds, mem: pcm });
        emitPrepare();
      }
    } catch (error) {
      if (token === producerToken) {
        producerError = error;
        if (!playing) {
          emitError(error);
        }
      }
    }
  };

  const ensureProducer = () => {
    if (!useCache || paragraphs.length === 0 || producerError) {
      return;
    }
    if (producerTask && producerTaskToken === producerToken) {
      return;
    }
    const token = producerToken;
    const previous = producerTask;
    const task = (async () => {
      if (previous) {
        await previous.catch(() => undefined);
      }
      if (token !== producerToken) {
        return;
      }
      await runProducer(token);
    })();
    producerTask = task;
    producerTaskToken = token;
    const clear = () => {
      if (producerTask === task) {
        producerTask = null;
        producerTaskToken = -1;
      }
    };
    void task.then(clear, clear);
  };

  /** Drops everything generated for the current queue and stops the producer. */
  const resetProducer = () => {
    producerToken += 1;
    producerError = null;
    ready.clear();
    const pending = pipeline;
    if (pending) {
      void pending
        .then(runner => runner.synthesizeStop?.())
        .catch(() => undefined);
    }
  };

  /**
   * Switches between the disk-cache producer and direct streaming. Returns
   * whether the mode changed so a running pump can be restarted.
   */
  const applyCacheMode = (nextSettings: TtsSettings): boolean => {
    const next =
      config.cache !== undefined &&
      config.cache.enabled?.(nextSettings) !== false;
    if (next === useCache) {
      return false;
    }
    useCache = next;
    resetProducer();
    setWaiting(false);
    return true;
  };

  // Audio ahead of paragraph `from`: the part that is ready without gaps and
  // the total still to play (generated or estimated).
  const gateOpen = (from: number): boolean => {
    let readyAhead = 0;
    let total = 0;
    let contiguous = true;
    for (let i = from; i < paragraphs.length; i += 1) {
      const entry = ready.get(i);
      if (entry) {
        total += entry.seconds;
        if (contiguous) {
          readyAhead += entry.seconds;
        }
      } else {
        contiguous = false;
        total += estimateSeconds(paragraphs[i]?.text ?? '');
      }
    }
    return hasEnoughLead(
      readyAhead / playbackRate,
      total / playbackRate,
      currentRtf(),
    );
  };

  const pumpCached = async (token: number) => {
    try {
      producerError = null;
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
      // Not 'loading': the reader takes that state as "chapter finished".
      emitState('playing');
      ensureProducer();

      let started = false;
      let cursor = 0;
      let paragraphIndex = index;
      while (paragraphIndex < paragraphs.length) {
        if (token !== generation || !playing) {
          return;
        }
        if (producerError) {
          throw producerError;
        }
        playhead = paragraphIndex;
        const entry = ready.get(paragraphIndex);
        if (!entry) {
          if (started && cursor <= ctx.currentTime) {
            // The audio ran dry: wait for a new lead instead of stuttering.
            started = false;
          }
          if (!started) {
            setWaiting(true);
          }
          ensureProducer();
          await sleepFor(CACHE_WAIT_MS);
          continue;
        }
        if (entry.seconds === 0) {
          paragraphIndex += 1;
          continue;
        }
        if (!started) {
          setWaiting(true);
          if (!gateOpen(paragraphIndex)) {
            await sleepFor(CACHE_WAIT_MS);
            continue;
          }
          started = true;
          setWaiting(false);
        }
        if (!(await waitForRoom(cursor, token))) {
          return;
        }
        const pcm = entry.mem ?? (await readParagraph(entry.path));
        if (token !== generation || !playing) {
          return;
        }
        if (!pcm) {
          // The file vanished (cache cleaned by the system): make it again.
          ready.delete(paragraphIndex);
          ensureProducer();
          continue;
        }
        cursor = Math.max(cursor, ctx.currentTime + START_DELAY_SECONDS);
        scheduleProgress(paragraphIndex, cursor, token);
        scheduleAudio(
          ctx,
          { audio: pcm16ToFloat(pcm), sampleRate: config.sampleRate },
          cursor,
        );
        cursor += pcm.length / config.sampleRate / playbackRate;
        paragraphIndex += 1;
      }

      await waitUntil(cursor, token);
      if (token === generation && playing) {
        finishQueue();
      }
    } catch (error) {
      if (token === generation) {
        playing = false;
        setWaiting(false);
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
      await (useCache ? pumpCached(token) : pump(token));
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
    reachedEnd = false;
    generation += 1;
    seekEpoch += 1;
    stopSources();
    stopProgressTimers();
    abortSynthesis();
    if (playing) {
      emitState('playing');
      void startPump(generation);
    }
  };

  const playSession = async () => {
    if (paragraphs.length === 0) {
      return;
    }
    if (index >= paragraphs.length || reachedEnd) {
      // The queue is exhausted. Restarting it from the first paragraph would
      // make Play look like it ignored the end of the chapter, so report the
      // boundary again and let the reader continue with the next one.
      playing = false;
      generation += 1;
      stopSources();
      stopProgressTimers();
      emitState(expectContinuation ? 'loading' : 'completed');
      return;
    }
    if (playing && pumpPromise) {
      return;
    }
    playing = true;
    generation += 1;
    emitState('playing');
    void startPump(generation);
  };

  const pauseSession = async () => {
    if (!playing) {
      return;
    }
    playing = false;
    generation += 1;
    stopSources();
    stopProgressTimers();
    abortSynthesis();
    setWaiting(false);
    emitState('paused');
  };

  const stopSession = async () => {
    playing = false;
    generation += 1;
    stopSources();
    stopProgressTimers();
    abortSynthesis();
    paragraphs = [];
    index = 0;
    reachedEnd = false;
    metadata = null;
    expectContinuation = false;
    if (useCache) {
      resetProducer();
      setWaiting(false);
    }
    clearSleepTimer();
    emitState('idle');
  };

  const skipPreviousSession = async () => {
    index = Math.max(0, index - 1);
    restart();
    emitProgress();
  };

  const skipNextSession = async () => {
    index = Math.min(paragraphs.length - 1, index + 1);
    restart();
    emitProgress();
  };

  return {
    async load(
      nextParagraphs: TtsParagraph[],
      initialIndex: number,
      nextMetadata: TtsMetadata,
      nextSettings: TtsSettings,
      options: TtsLoadOptions,
    ) {
      playing = false;
      generation += 1;
      stopSources();
      stopProgressTimers();
      abortSynthesis();
      metadata = nextMetadata;
      paragraphs = nextParagraphs;
      reachedEnd = false;
      index = Math.min(
        Math.max(0, initialIndex),
        Math.max(0, nextParagraphs.length - 1),
      );
      settings = nextSettings;
      if (config.isVoice(nextSettings.voiceIdentifier)) {
        voice = nextSettings.voiceIdentifier;
      }
      speed = config.clampSpeed(nextSettings.rate);
      playbackRate = resolvePlaybackRate(nextSettings.rate);
      applyCacheMode(nextSettings);
      expectContinuation = options.expectContinuation;
      if (useCache) {
        resetProducer();
        playhead = index;
        cacheSignature = JSON.stringify(cacheScope(sampleText()));
        setWaiting(false);
        // Pruned per chapter instead of once per session: a few long chapters
        // at 44.1 kHz fill the cache quickly.
        void pruneTtsCache();
      }
      emitProgress();
      emitState('paused');
    },

    play: playSession,

    pause: pauseSession,

    stop: stopSession,

    skipPrevious: skipPreviousSession,

    skipNext: skipNextSession,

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
      playbackRate = resolvePlaybackRate(nextSettings.rate);
      if (applyCacheMode(nextSettings)) {
        // The running pump used the other strategy; start over with this one.
        if (playing) {
          restart();
        }
        return;
      }
      if (useCache) {
        const signature = JSON.stringify(cacheScope(sampleText()));
        if (signature !== cacheSignature) {
          // Another voice, speed or quality: what was generated no longer fits.
          cacheSignature = signature;
          resetProducer();
        }
      }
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
        const token = ++sleepTimerToken;
        void (async () => {
          while (token === sleepTimerToken && sleepTimerState.active) {
            await sleepFor(1000);
            if (token !== sleepTimerToken || !sleepTimerState.active) {
              return;
            }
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
          }
        })();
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

    addOnPrepareProgressListener(
      listener: (progress: TtsPrepareProgress) => void,
    ) {
      prepareListeners.add(listener);
      return { remove: () => prepareListeners.delete(listener) };
    },

    addOnSleepTimerChangedListener(
      listener: (state: TtsSleepTimerState) => void,
    ) {
      sleepListeners.add(listener);
      return { remove: () => sleepListeners.delete(listener) };
    },
  } as unknown as TtsSessionLike;
};
