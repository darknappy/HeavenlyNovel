import {
  DEFAULT_SUPERTONIC_VOICE,
  SUPERTONIC_SAMPLE_RATE,
  isSupertonicVoice,
  loadSupertonicPipeline,
  type SupertonicPipeline,
  type SupertonicVoiceId,
} from './index';
import {
  createLocalTtsSession,
  type LocalTtsChunk,
  type TtsSessionLike,
} from '../localSession';
import {
  SUPERTONIC_TEXT_VERSION,
  normalizeSupertonicText,
  resolveSupertonicLanguage,
  splitSupertonicText,
} from './text';

export type { TtsSessionLike } from '../localSession';

/** The Superaudio reference voice is a touch faster than the neutral rate. */
const BASE_SPEED = 1.05;
/** Pause inserted between the sentence groups of one paragraph. */
const SILENCE_SECONDS = 0.35;
const DEFAULT_STEPS = 10;
const MAX_ATTEMPTS = 2;
const MIN_CPS = 8;
const MAX_CPS = 26;

const clampSpeed = (rate?: number): number => {
  const base = rate && rate > 0 ? rate : 1;
  return Math.min(1.2, Math.max(0.8, base * BASE_SPEED));
};

const resolveSteps = (steps?: number): number =>
  Math.min(12, Math.max(2, Math.round(steps ?? DEFAULT_STEPS)));

const concatAudio = (parts: Float32Array[]): Float32Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const audio = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    audio.set(part, offset);
    offset += part.length;
  }
  return audio;
};

const silenceSamples = Math.round(SILENCE_SECONDS * SUPERTONIC_SAMPLE_RATE);
const SILENCE = new Float32Array(silenceSamples);

const durationLooksWrong = (text: string, seconds: number): boolean => {
  if (seconds <= 0) {
    return true;
  }
  if (text.length < 40) {
    return seconds > 30;
  }
  const charactersPerSecond = text.length / seconds;
  return charactersPerSecond < MIN_CPS || charactersPerSecond > MAX_CPS;
};

/**
 * A repeated or dragged syllable shows up as several consecutive windows that
 * are almost identical. Comparing at 8 kHz keeps this cheap enough to run on
 * every paragraph without slowing synthesis down noticeably.
 */
const detectStutter = (audio: Float32Array, sampleRate: number): boolean => {
  const step = Math.max(1, Math.floor(sampleRate / 8000));
  const samples = Math.floor(audio.length / step);
  if (samples < 2 * 0.18 * 8000) {
    return false;
  }
  const windowSize = Math.round(0.18 * 8000);
  const hop = Math.round(0.06 * 8000);
  if (samples < windowSize * 2) {
    return false;
  }

  let previous: Float32Array | null = null;
  let streak = 0;
  for (let start = 0; start + windowSize <= samples; start += hop) {
    const segment = new Float32Array(windowSize);
    let energy = 0;
    for (let index = 0; index < windowSize; index += 1) {
      const sample = audio[(start + index) * step] ?? 0;
      segment[index] = sample;
      energy += sample * sample;
    }
    if (Math.sqrt(energy / windowSize) < 0.01) {
      previous = null;
      streak = 0;
      continue;
    }
    if (previous) {
      let dot = 0;
      let previousEnergy = 0;
      for (let index = 0; index < windowSize; index += 1) {
        dot += segment[index]! * previous[index]!;
        previousEnergy += previous[index]! * previous[index]!;
      }
      const similarity =
        previousEnergy > 1e-6
          ? dot / (Math.sqrt(energy) * Math.sqrt(previousEnergy))
          : 0;
      if (similarity > 0.985) {
        streak += 1;
        if (streak >= 5) {
          return true;
        }
      } else {
        streak = 0;
      }
    }
    previous = segment;
  }
  return false;
};

const synthesizeOnce = async (
  pipeline: SupertonicPipeline,
  text: string,
  options: {
    voiceStyle: SupertonicVoiceId;
    speed: number;
    totalSteps: number;
    lang: string;
  },
): Promise<{ audio: Float32Array; complete: boolean }> => {
  const parts: Float32Array[] = [];
  let totalChunks = 0;
  let lastChunk = -1;
  // Keep the library's own chunk limit: it uses a shorter one for Japanese
  // and Korean, which the model handles better.
  for await (const chunk of pipeline.synthesize(text, options)) {
    totalChunks = Math.max(totalChunks, chunk.totalChunks ?? 0);
    lastChunk = Math.max(lastChunk, chunk.chunkIndex ?? 0);
    if (chunk.audio.length > 0) {
      parts.push(chunk.audio);
    }
  }
  // A stopped generator yields fewer chunks than announced; retrying then
  // would start the paragraph again after the reader already moved on.
  return {
    audio: concatAudio(parts),
    complete: totalChunks === 0 || lastChunk + 1 >= totalChunks,
  };
};

const synthesizeChunk = async (
  pipeline: SupertonicPipeline,
  text: string,
  options: {
    voiceStyle: SupertonicVoiceId;
    speed: number;
    totalSteps: number;
    lang: string;
  },
): Promise<Float32Array> => {
  let audio: Float32Array = new Float32Array(0);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const result = await synthesizeOnce(pipeline, text, options);
    audio = result.audio;
    if (!result.complete || audio.length === 0) {
      break;
    }
    const seconds = audio.length / SUPERTONIC_SAMPLE_RATE;
    const wrongDuration = durationLooksWrong(text, seconds);
    const stutter =
      !wrongDuration && detectStutter(audio, SUPERTONIC_SAMPLE_RATE);
    if (!wrongDuration && !stutter) {
      return audio;
    }
  }
  return audio;
};

const synthesizeSupertonic = async function* (
  pipeline: SupertonicPipeline,
  text: string,
  options: {
    voice: SupertonicVoiceId;
    speed: number;
    totalSteps: number;
    language?: string;
  },
): AsyncGenerator<LocalTtsChunk> {
  const lang = resolveSupertonicLanguage(options.language, text);
  // The number, date and abbreviation expansion is Spanish-specific; running
  // it on an English or Japanese paragraph would read it with Spanish words.
  const normalized =
    lang === 'es' ? normalizeSupertonicText(text) : text.trim();
  if (!normalized) {
    return;
  }
  const groups = splitSupertonicText(normalized);
  for (let index = 0; index < groups.length; index += 1) {
    const audio = await synthesizeChunk(pipeline, groups[index]!, {
      voiceStyle: options.voice,
      speed: options.speed,
      totalSteps: options.totalSteps,
      lang,
    });
    if (audio.length === 0) {
      continue;
    }
    // The trailing pause also separates this paragraph from the next one,
    // which is synthesized as its own file.
    yield {
      audio: concatAudio([audio, SILENCE]),
      sampleRate: SUPERTONIC_SAMPLE_RATE,
    };
  }
};

export const createSupertonicSession = (
  getLanguage?: () => string | undefined,
): TtsSessionLike =>
  createLocalTtsSession<SupertonicPipeline, SupertonicVoiceId>({
    sampleRate: SUPERTONIC_SAMPLE_RATE,
    defaultVoice: DEFAULT_SUPERTONIC_VOICE,
    isVoice: isSupertonicVoice,
    clampSpeed,
    loadPipeline: loadSupertonicPipeline,
    prebufferSeconds: 4,
    lookaheadSeconds: 16,
    cache: {
      engine: 'supertonic',
      textVersion: SUPERTONIC_TEXT_VERSION,
    },
    language: text => resolveSupertonicLanguage(getLanguage?.(), text),
    synthesize: (pipeline, text, { voice, speed, settings, language }) =>
      synthesizeSupertonic(pipeline, text, {
        voice,
        speed,
        totalSteps: resolveSteps(settings.supertonicSteps),
        language,
      }),
  });
