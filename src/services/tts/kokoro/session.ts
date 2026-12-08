import {
  DEFAULT_KOKORO_VOICE,
  KOKORO_SAMPLE_RATE,
  isKokoroVoice,
  loadKokoroPipeline,
  type KokoroPipeline,
  type KokoroVoiceId,
} from './index';
import { createLocalTtsSession, type TtsSessionLike } from '../localSession';

export type { TtsSessionLike } from '../localSession';

const clampSpeed = (rate?: number): number =>
  Math.min(2, Math.max(0.5, rate && rate > 0 ? rate : 1));

export const createKokoroSession = (): TtsSessionLike =>
  createLocalTtsSession<KokoroPipeline, KokoroVoiceId>({
    sampleRate: KOKORO_SAMPLE_RATE,
    defaultVoice: DEFAULT_KOKORO_VOICE,
    isVoice: isKokoroVoice,
    clampSpeed,
    loadPipeline: loadKokoroPipeline,
    prebufferSeconds: 3,
    lookaheadSeconds: 12,
    cache: {
      engine: 'kokoro',
      enabled: settings => settings.kokoroPrecache === true,
    },
    synthesize: (pipeline, text, { voice, speed }) =>
      pipeline.synthesize(text, { voice, speed }),
  });
