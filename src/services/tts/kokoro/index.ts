/**
 * Kokoro local text-to-speech.
 *
 * The speech is synthesized on the device by the Kokoro 82M model running on
 * ExecuTorch, so reading aloud keeps working without a network connection and
 * without the system voice. The model files are downloaded once into the app's
 * own cache; the notice in the TTS settings explains the size and lets the
 * reader start that download before the first chapter.
 */

import { getManualTtsModel, type KokoroManualModel } from '../manualModels';

/** Which engine reads chapters aloud. */
export type TtsProvider = 'system' | 'kokoro' | 'supertonic' | 'kitten';

export const KOKORO_MODEL_PAGE =
  'https://huggingface.co/hexgrad/Kokoro-82M/tree/main';
export const KOKORO_MODEL_SIZE_LABEL = '≈ 325 MB';
export const KOKORO_SAMPLE_RATE = 24000;

export const KOKORO_VOICES = [
  { id: 'ef_dora', name: 'Dora (voz femenina)' },
  { id: 'em_alex', name: 'Alex (voz masculina)' },
] as const;

export type KokoroVoiceId = (typeof KOKORO_VOICES)[number]['id'];

export const DEFAULT_KOKORO_VOICE: KokoroVoiceId = 'ef_dora';

export const isKokoroVoice = (value?: string): value is KokoroVoiceId =>
  KOKORO_VOICES.some(voice => voice.id === value);

/** One synthesized piece of audio handed over by the pipeline. */
export interface KokoroAudioChunk {
  audio: Float32Array;
  sampleRate: number;
}

/** The slice of the ExecuTorch Kokoro pipeline this app drives. */
export interface KokoroPipeline {
  synthesize(
    text: string,
    options: { voice: string; speed?: number },
  ): AsyncGenerator<KokoroAudioChunk>;
  synthesizeStop(): void;
  dispose(): void;
}

/**
 * The part of `react-native-executorch` used here, declared structurally so a
 * build without the native library still type-checks and reports a clear
 * message instead of crashing at import time.
 */
interface ExecutorchLike {
  models: {
    textToSpeech: { KOKORO: { ES: { DEFAULT: unknown } } };
  };
  download<T>(
    source: T,
    options?: { onProgress?: (progress: number) => void },
  ): Promise<T>;
  createKokoroTextToSpeech(config: unknown): Promise<KokoroPipeline>;
}

let executorchModule: ExecutorchLike | null | undefined;

/**
 * Kokoro is only usable in a build that linked ExecuTorch. Resolving it lazily
 * keeps the rest of the app working (system TTS included) when it is missing.
 */
const getExecutorch = (): ExecutorchLike | null => {
  if (executorchModule !== undefined) {
    return executorchModule;
  }
  try {
    executorchModule = require('react-native-executorch') as ExecutorchLike;
  } catch {
    executorchModule = null;
  }
  return executorchModule;
};

export const isKokoroSupported = (): boolean => getExecutorch() !== null;

export type KokoroStatus = 'idle' | 'downloading' | 'ready' | 'unsupported';

export interface KokoroModelState {
  status: KokoroStatus;
  /** Download progress in the 0..1 range while `status` is `downloading`. */
  progress: number;
  /** Human-readable detail of the last failure. */
  error?: string;
}

let modelState: KokoroModelState = {
  status: isKokoroSupported() ? 'idle' : 'unsupported',
  progress: 0,
};

const listeners = new Set<(state: KokoroModelState) => void>();

const setModelState = (next: Partial<KokoroModelState>) => {
  modelState = { ...modelState, ...next };
  listeners.forEach(listener => listener(modelState));
};

export const getKokoroModelState = (): KokoroModelState => modelState;

export const subscribeKokoroModelState = (
  listener: (state: KokoroModelState) => void,
): { remove(): void } => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
};

let pipelinePromise: Promise<KokoroPipeline> | null = null;

const buildManualKokoroConfig = (manual: KokoroManualModel) => ({
  name: 'kokoro',
  modelPaths: {
    durationPredictor: manual.durationPredictor,
    synthesizer: manual.synthesizer,
  },
  phonemizer: {
    lang: manual.phonemizer.lang,
    neuralModelSource: manual.phonemizer.neuralModelSource,
    ...(manual.phonemizer.taggerSource && manual.phonemizer.lexiconSource
      ? {
          taggerSource: manual.phonemizer.taggerSource,
          lexiconSource: manual.phonemizer.lexiconSource,
        }
      : {}),
  },
  voices: manual.voices,
});

/**
 * Downloads the model assets (once) and loads them into memory. Concurrent
 * callers share the same pipeline, so starting playback twice never downloads
 * or allocates the model twice.
 */
export const loadKokoroPipeline = (
  onProgress?: (progress: number) => void,
): Promise<KokoroPipeline> => {
  if (pipelinePromise) {
    return pipelinePromise;
  }

  const executorch = getExecutorch();
  if (!executorch) {
    const error =
      'Kokoro no está disponible en esta compilación de la app. Reinstala la APK que incluye el motor local.';
    setModelState({ status: 'unsupported', error });
    return Promise.reject(new Error(error));
  }

  setModelState({ status: 'downloading', progress: 0, error: undefined });

  pipelinePromise = (async () => {
    const manualModel = getManualTtsModel('kokoro');
    const modelSource = manualModel
      ? buildManualKokoroConfig(manualModel)
      : executorch.models.textToSpeech.KOKORO.ES.DEFAULT;

    const model = await executorch.download(modelSource, {
      onProgress: progress => {
        setModelState({ status: 'downloading', progress });
        onProgress?.(progress);
      },
    });
    const pipeline = await executorch.createKokoroTextToSpeech(model);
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

/**
 * Downloads the model ahead of the first chapter. Errors are surfaced through
 * the model state, so the settings notice can explain what went wrong.
 */
export const downloadKokoroModel = async (): Promise<void> => {
  try {
    await loadKokoroPipeline();
  } catch {
    // The state already carries the failure reason.
  }
};

/** Releases the model when the reader is done with it. */
export const releaseKokoroPipeline = () => {
  const pending = pipelinePromise;
  pipelinePromise = null;
  setModelState({ status: 'idle', progress: 0 });
  void pending?.then(pipeline => pipeline.dispose()).catch(() => undefined);
};
