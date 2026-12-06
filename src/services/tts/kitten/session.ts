import {
  DEFAULT_KITTEN_VOICE,
  KITTEN_SAMPLE_RATE,
  isKittenVoice,
  loadKittenInstance,
  type KittenVoiceId,
} from './index';
import { createLocalTtsSession, type TtsSessionLike } from '../localSession';

export type { TtsSessionLike } from '../localSession';

const clampSpeed = (rate?: number): number =>
  Math.min(2, Math.max(0.5, rate && rate > 0 ? rate : 1));

export const createKittenSession = (): TtsSessionLike =>
  createLocalTtsSession<any, KittenVoiceId>({
    sampleRate: KITTEN_SAMPLE_RATE,
    defaultVoice: DEFAULT_KITTEN_VOICE,
    isVoice: isKittenVoice,
    clampSpeed,
    loadPipeline: loadKittenInstance,
    prebufferSeconds: 2,
    lookaheadSeconds: 8,
    synthesize: async function* (runner, text, { voice, speed }) {
      const result = await runner.generate(text, voice, speed);
      const samples = result.samples as Float32Array;
      if (samples.length > 0) {
        yield {
          audio: samples,
          sampleRate: (result.sampleRate || KITTEN_SAMPLE_RATE) as number,
        };
      }
    },
  });
