/**
 * Supertonic local text-to-speech.
 *
 * Multilingual on-device TTS (Supertonic 3) running on ExecuTorch. Supports
 * the F1-F5 / M1-M5 voice presets and 31 languages, including Spanish.
 */

import { getManualTtsModel, type SupertonicManualModel } from '../manualModels';

const SUPERTONIC_DEFAULT_VOICE_NAMES = [
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'M1',
  'M2',
  'M3',
  'M4',
  'M5',
] as const;

export const SUPERTONIC_MODEL_PAGE =
  'https://huggingface.co/software-mansion/react-native-executorch';
export const SUPERTONIC_MODEL_SIZE_LABEL = '≈ 200 MB';
export const SUPERTONIC_SAMPLE_RATE = 44100;

export const SUPERTONIC_VOICES = SUPERTONIC_DEFAULT_VOICE_NAMES.map(id => ({
  id,
  name: id.startsWith('F') ? `${id} (voz femenina)` : `${id} (voz masculina)`,
}));

export type SupertonicVoiceId = (typeof SUPERTONIC_DEFAULT_VOICE_NAMES)[number];

export const DEFAULT_SUPERTONIC_VOICE: SupertonicVoiceId = 'M1';

export const isSupertonicVoice = (value?: string): value is SupertonicVoiceId =>
  SUPERTONIC_DEFAULT_VOICE_NAMES.includes(value as SupertonicVoiceId);

export interface SupertonicAudioChunk {
  audio: Float32Array;
  sampleRate: number;
  /** Present in the library output; used to detect a stopped synthesis. */
  chunkIndex?: number;
  totalChunks?: number;
}

export interface SupertonicPipeline {
  synthesize(
    text: string,
    options: {
      voiceStyle: string;
      speed?: number;
      lang?: string;
      totalSteps?: number;
      maxChunkLength?: number;
    },
  ): AsyncGenerator<SupertonicAudioChunk>;
  synthesizeStop(): void;
  dispose(): void;
}

interface ExecutorchLike {
  models: { textToSpeech: { SUPERTONIC: unknown } };
  download<T>(
    source: T,
    options?: { onProgress?: (progress: number) => void },
  ): Promise<T>;
  createSupertonicTextToSpeech(config: unknown): Promise<SupertonicPipeline>;
}

let executorchModule: ExecutorchLike | null | undefined;

const getExecutorch = (): ExecutorchLike | null => {
  if (executorchModule !== undefined) {
    return executorchModule;
  }
  try {
    const mod = require('react-native-executorch') as {
      createSupertonicTextToSpeech?: ExecutorchLike['createSupertonicTextToSpeech'];
      download?: ExecutorchLike['download'];
      models?: ExecutorchLike['models'];
    };
    if (mod.createSupertonicTextToSpeech && mod.download && mod.models) {
      executorchModule = mod as unknown as ExecutorchLike;
    } else {
      executorchModule = null;
    }
  } catch {
    executorchModule = null;
  }
  return executorchModule;
};

export const isSupertonicSupported = (): boolean => getExecutorch() !== null;

export type SupertonicStatus = 'idle' | 'downloading' | 'ready' | 'unsupported';

export interface SupertonicModelState {
  status: SupertonicStatus;
  progress: number;
  error?: string;
}

let modelState: SupertonicModelState = {
  status: isSupertonicSupported() ? 'idle' : 'unsupported',
  progress: 0,
};

const listeners = new Set<(state: SupertonicModelState) => void>();

const setModelState = (next: Partial<SupertonicModelState>) => {
  modelState = { ...modelState, ...next };
  listeners.forEach(listener => listener(modelState));
};

export const getSupertonicModelState = (): SupertonicModelState => modelState;

export const subscribeSupertonicModelState = (
  listener: (state: SupertonicModelState) => void,
): { remove(): void } => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
};

let pipelinePromise: Promise<SupertonicPipeline> | null = null;

const buildManualSupertonicConfig = (manual: SupertonicManualModel) => ({
  name: 'supertonic',
  modelPaths: {
    durationPredictor: manual.durationPredictor,
    vectorEstimator: manual.vectorEstimator,
    textEncoder: manual.textEncoder,
    vocoder: manual.vocoder,
  },
  unicodeIndexerPath: manual.unicodeIndexerPath,
  voiceStyles: manual.voiceStyles,
});

export const loadSupertonicPipeline = (
  onProgress?: (progress: number) => void,
): Promise<SupertonicPipeline> => {
  if (pipelinePromise) {
    return pipelinePromise;
  }

  const executorch = getExecutorch();
  if (!executorch) {
    const error =
      'Supertonic no está disponible en esta compilación de la app. Reinstala la APK que incluye el motor local.';
    setModelState({ status: 'unsupported', error });
    return Promise.reject(new Error(error));
  }

  setModelState({ status: 'downloading', progress: 0, error: undefined });

  pipelinePromise = (async () => {
    const manualModel = getManualTtsModel('supertonic');
    const modelSource = manualModel
      ? buildManualSupertonicConfig(manualModel)
      : (executorch.models.textToSpeech.SUPERTONIC as { DEFAULT: unknown })
          .DEFAULT;

    const model = await executorch.download(modelSource, {
      onProgress: progress => {
        setModelState({ status: 'downloading', progress });
        onProgress?.(progress);
      },
    });
    const pipeline = await executorch.createSupertonicTextToSpeech(model);
    setModelState({ status: 'ready', progress: 1 });
    return pipeline;
  })().catch(error => {
    pipelinePromise = null;
    setModelState({
      status: 'idle',
      progress: 0,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  });

  return pipelinePromise;
};

export const downloadSupertonicModel = async (): Promise<void> => {
  try {
    await loadSupertonicPipeline();
  } catch {
    // State already carries the failure reason.
  }
};

export const releaseSupertonicPipeline = () => {
  const pending = pipelinePromise;
  pipelinePromise = null;
  setModelState({ status: 'idle', progress: 0 });
  void pending?.then(pipeline => pipeline.dispose()).catch(() => undefined);
};
