import type {
  TtsLoadOptions,
  TtsMetadata,
  TtsParagraph,
  TtsPlaybackState,
  TtsProgress,
  TtsSettings,
  TtsSleepTimerConfig,
  TtsSleepTimerState,
  TtsSession,
} from '@modules/nitro-tts';

import {
  DEFAULT_SUPERTONIC_VOICE,
  SUPERTONIC_SAMPLE_RATE,
  loadSupertonicPipeline,
  isSupertonicVoice,
  type SupertonicPipeline,
  type SupertonicVoiceId,
} from './index';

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
  if (audioApiModule !== undefined) return audioApiModule;
  try {
    audioApiModule = require('react-native-audio-api') as AudioApiLike;
  } catch {
    audioApiModule = null;
  }
  return audioApiModule;
};

const clampSpeed = (rate?: number): number =>
  Math.min(1.2, Math.max(0.8, rate && rate > 0 ? rate : 1));

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

export const createSupertonicSession = (): TtsSessionLike => {
  const stateListeners = new Set<(state: TtsPlaybackState) => void>();
  const progressListeners = new Set<(progress: TtsProgress) => void>();
  const errorListeners = new Set<(message: string) => void>();
  const sleepListeners = new Set<(state: TtsSleepTimerState) => void>();

  let context: AudioContextLike | null = null;
  let pipeline: Promise<SupertonicPipeline> | null = null;
  let paragraphs: TtsParagraph[] = [];
  let index = 0;
  let playing = false;
  let generation = 0;
  let voice: SupertonicVoiceId = DEFAULT_SUPERTONIC_VOICE;
  let speed = 1;
  let totalSteps = 6;
  let scheduledUntil = 0;
  const activeSources = new Set<BufferSourceLike>();
  let sleepTimerState: TtsSleepTimerState = { active: false, expired: false };
  let sleepHandle: ReturnType<typeof setInterval> | null = null;
  let remainingSeconds = 0;
  let remainingChapters = 0;

  const emitState = (s: TtsPlaybackState) => stateListeners.forEach(l => l(s));
  const emitProgress = () =>
    progressListeners.forEach(l =>
      l({
        index,
        total: paragraphs.length,
        paragraphId: paragraphs[index]?.id ?? '',
      }),
    );
  const emitError = (e: unknown) =>
    errorListeners.forEach(l => l(e instanceof Error ? e.message : String(e)));
  const emitSleepTimer = () =>
    sleepListeners.forEach(l => l({ ...sleepTimerState }));

  const stopSources = () => {
    activeSources.forEach(s => {
      try {
        s.stop();
      } catch {}
    });
    activeSources.clear();
  };

  const ensureContext = (): AudioContextLike | null => {
    if (context) return context;
    const api = getAudioApi();
    if (!api) return null;
    context = new api.AudioContext({ sampleRate: SUPERTONIC_SAMPLE_RATE });
    void context.resume?.();
    return context;
  };

  const ensurePipeline = (): Promise<SupertonicPipeline> => {
    if (!pipeline) {
      pipeline = loadSupertonicPipeline().catch(e => {
        pipeline = null;
        throw e;
      });
    }
    return pipeline;
  };

  const waitUntil = async (time: number, token: number) => {
    const ctx = context;
    if (!ctx) return;
    while (token === generation && playing && ctx.currentTime < time) {
      await sleep(120);
    }
    if (ctx.currentTime < time) stopSources();
  };

  const speakParagraph = async (
    runner: SupertonicPipeline,
    text: string,
    token: number,
  ): Promise<boolean> => {
    const ctx = ensureContext();
    if (!ctx) {
      throw new Error(
        'El reproductor de audio no está disponible en esta compilación de la app.',
      );
    }
    let cursor = Math.max(ctx.currentTime + 0.08, scheduledUntil);
    for await (const chunk of runner.synthesize(text, {
      voiceStyle: voice,
      speed,
      totalSteps,
    })) {
      if (token !== generation || !playing) break;
      const length = chunk.audio.length;
      if (length === 0) continue;
      const sampleRate = chunk.sampleRate || SUPERTONIC_SAMPLE_RATE;
      const buffer = ctx.createBuffer(1, length, sampleRate);
      buffer.getChannelData(0).set(chunk.audio);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(cursor);
      activeSources.add(source);
      source.onended = () => activeSources.delete(source);
      cursor += length / sampleRate;
    }
    scheduledUntil = cursor;
    await waitUntil(cursor, token);
    return token === generation && playing;
  };

  const finishQueue = () => {
    playing = false;
    emitState('completed');
    if (sleepTimerState.active && sleepTimerState.mode === 'chapters') {
      remainingChapters -= 1;
      if (remainingChapters <= 0) clearSleepTimer(true);
    }
  };

  const run = async (token: number) => {
    try {
      emitState('loading');
      const runner = await ensurePipeline();
      if (token !== generation || !playing) return;
      emitState('playing');
      while (token === generation && playing) {
        if (index >= paragraphs.length) {
          finishQueue();
          return;
        }
        emitProgress();
        const keepGoing = await speakParagraph(
          runner,
          paragraphs[index]?.text ?? '',
          token,
        );
        if (!keepGoing) return;
        index += 1;
      }
    } catch (error) {
      if (token === generation) {
        playing = false;
        emitState('error');
        emitError(error);
      }
    }
  };

  const restart = () => {
    generation += 1;
    stopSources();
    if (playing) void run(generation);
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

  return {
    async load(
      nextParagraphs: TtsParagraph[],
      initialIndex: number,
      _metadata: TtsMetadata,
      settings: TtsSettings,
      _options: TtsLoadOptions,
    ) {
      generation += 1;
      stopSources();
      playing = false;
      paragraphs = nextParagraphs;
      index = Math.min(
        Math.max(0, initialIndex),
        Math.max(0, nextParagraphs.length - 1),
      );
      scheduledUntil = 0;
      voice = isSupertonicVoice(settings.voiceIdentifier)
        ? settings.voiceIdentifier
        : voice;
      speed = clampSpeed(settings.rate);
      if (typeof settings.supertonicSteps === 'number') {
        totalSteps = Math.min(
          12,
          Math.max(2, Math.round(settings.supertonicSteps)),
        );
      }
      emitProgress();
      emitState('idle');
    },
    async play() {
      if (paragraphs.length === 0) return;
      if (index >= paragraphs.length) index = 0;
      playing = true;
      generation += 1;
      emitState('playing');
      void run(generation);
    },
    async pause() {
      playing = false;
      generation += 1;
      stopSources();
      emitState('paused');
    },
    async stop() {
      playing = false;
      generation += 1;
      stopSources();
      paragraphs = [];
      index = 0;
      scheduledUntil = 0;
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
    async updateSettings(settings: TtsSettings) {
      if (isSupertonicVoice(settings.voiceIdentifier)) {
        voice = settings.voiceIdentifier;
      }
      speed = clampSpeed(settings.rate);
      if (typeof settings.supertonicSteps === 'number') {
        totalSteps = Math.min(
          12,
          Math.max(2, Math.round(settings.supertonicSteps)),
        );
      }
    },
    async setSleepTimer(config: TtsSleepTimerConfig) {
      clearSleepTimer();
      if (config.mode === 'duration' && config.durationSeconds) {
        remainingSeconds = Math.max(1, Math.round(config.durationSeconds));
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
            emitState('paused');
            clearSleepTimer(true);
            return;
          }
          sleepTimerState = { ...sleepTimerState, remainingSeconds };
          emitSleepTimer();
        }, 1000);
      } else {
        remainingChapters = Math.max(1, config.chapterCount ?? 1);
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
    addOnStateChangedListener(l: (state: TtsPlaybackState) => void) {
      stateListeners.add(l);
      return { remove: () => stateListeners.delete(l) };
    },
    addOnProgressChangedListener(l: (progress: TtsProgress) => void) {
      progressListeners.add(l);
      return { remove: () => progressListeners.delete(l) };
    },
    addOnErrorListener(l: (message: string) => void) {
      errorListeners.add(l);
      return { remove: () => errorListeners.delete(l) };
    },
    addOnSleepTimerChangedListener(l: (state: TtsSleepTimerState) => void) {
      sleepListeners.add(l);
      return { remove: () => sleepListeners.delete(l) };
    },
  } as unknown as TtsSessionLike;
};
