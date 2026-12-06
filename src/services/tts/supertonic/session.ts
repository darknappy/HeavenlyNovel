import {
  DEFAULT_SUPERTONIC_VOICE,
  SUPERTONIC_SAMPLE_RATE,
  isSupertonicVoice,
  loadSupertonicPipeline,
  type SupertonicPipeline,
  type SupertonicVoiceId,
} from './index';
import { createLocalTtsSession, type TtsSessionLike } from '../localSession';

export type { TtsSessionLike } from '../localSession';

const clampSpeed = (rate?: number): number =>
  Math.min(1.2, Math.max(0.8, rate && rate > 0 ? rate : 1));

const resolveSteps = (steps?: number): number =>
  Math.min(12, Math.max(2, Math.round(steps ?? 6)));

export const createSupertonicSession = (): TtsSessionLike =>
  createLocalTtsSession<SupertonicPipeline, SupertonicVoiceId>({
    sampleRate: SUPERTONIC_SAMPLE_RATE,
    defaultVoice: DEFAULT_SUPERTONIC_VOICE,
    isVoice: isSupertonicVoice,
    clampSpeed,
    loadPipeline: loadSupertonicPipeline,
    prebufferSeconds: 4,
    lookaheadSeconds: 16,
    synthesize: (pipeline, text, { voice, speed, settings }) =>
      pipeline.synthesize(text, {
        voiceStyle: voice,
        speed,
        totalSteps: resolveSteps(settings.supertonicSteps),
      }),
  });
