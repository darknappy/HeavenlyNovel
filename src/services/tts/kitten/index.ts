/**
 * Kitten local text-to-speech.
 *
 * On-device TTS (KittenTTS 0.8) running on ONNX Runtime. English voices only,
 * but runs fully offline once the model is cached.
 */

import {
  KittenVoice,
  ALL_VOICES,
  voiceDisplayName,
  isFemaleVoice,
  KittenModel,
  OUTPUT_SAMPLE_RATE,
} from '@kittentts/react-native';

export const KITTEN_MODEL_PAGE = 'https://github.com/KittenML/KittenTTS';
export const KITTEN_MODEL_SIZE_LABEL = '≈ 30 MB';
export const KITTEN_SAMPLE_RATE = OUTPUT_SAMPLE_RATE;

// Kitten TTS (Nano model) ships English voices only; expose the supported
// language codes so callers can fall back to another provider for other
// languages instead of producing garbled audio.
export const KITTEN_SUPPORTED_LANGUAGES = ['en'] as const;

export const isKittenLanguageSupported = (language?: string): boolean =>
  !language ||
  KITTEN_SUPPORTED_LANGUAGES.includes(
    language.toLowerCase().split('-')[0] as 'en',
  );

export const KITTEN_VOICES = ALL_VOICES.map(id => ({
  id,
  name: `${voiceDisplayName(id)} (${
    isFemaleVoice(id) ? 'voz femenina' : 'voz masculina'
  })`,
}));

export type KittenVoiceId = KittenVoice;

export const DEFAULT_KITTEN_VOICE: KittenVoiceId = KittenVoice.Bella;

export const isKittenVoice = (value?: string): value is KittenVoiceId =>
  ALL_VOICES.includes(value as KittenVoiceId);

export interface KittenAudioResult {
  samples: Float32Array;
  sampleRate: number;
}

interface KittenModuleLike {
  KittenTTS: {
    create(
      options?: Record<string, unknown>,
      onProgress?: (progress: number) => void,
    ): Promise<any>;
    isModelCached(config?: Record<string, unknown>): Promise<boolean>;
    predownload(
      config?: Record<string, unknown>,
      onProgress?: (progress: number) => void,
    ): Promise<void>;
  };
  KittenModel: typeof KittenModel;
  KittenVoice: typeof KittenVoice;
  ALL_VOICES: KittenVoice[];
  voiceDisplayName: (voice: KittenVoice) => string;
  isFemaleVoice: (voice: KittenVoice) => boolean;
  OUTPUT_SAMPLE_RATE: number;
}

let kittenModule: KittenModuleLike | null | undefined;

const getKittenModule = (): KittenModuleLike | null => {
  if (kittenModule !== undefined) {
    return kittenModule;
  }
  try {
    const mod = require('@kittentts/react-native') as KittenModuleLike;
    if (
      mod &&
      (mod as { KittenTTS?: { create?: unknown } }).KittenTTS?.create
    ) {
      kittenModule = mod;
    } else {
      kittenModule = null;
    }
  } catch {
    kittenModule = null;
  }
  return kittenModule;
};

export const isKittenSupported = (): boolean => getKittenModule() !== null;

export type KittenStatus = 'idle' | 'downloading' | 'ready' | 'unsupported';

export interface KittenModelState {
  status: KittenStatus;
  progress: number;
  error?: string;
}

let modelState: KittenModelState = {
  status: isKittenSupported() ? 'idle' : 'unsupported',
  progress: 0,
};

const listeners = new Set<(state: KittenModelState) => void>();

const setModelState = (next: Partial<KittenModelState>) => {
  modelState = { ...modelState, ...next };
  listeners.forEach(listener => listener(modelState));
};

export const getKittenModelState = (): KittenModelState => modelState;

export const subscribeKittenModelState = (
  listener: (state: KittenModelState) => void,
): { remove(): void } => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
};

let instancePromise: Promise<any> | null = null;

export const loadKittenInstance = (
  onProgress?: (progress: number) => void,
): Promise<any> => {
  if (instancePromise) {
    return instancePromise;
  }

  const mod = getKittenModule();
  if (!mod) {
    const error =
      'Kitten no está disponible en esta compilación de la app. Reinstala la APK que incluye el motor local.';
    setModelState({ status: 'unsupported', error });
    return Promise.reject(new Error(error));
  }

  setModelState({ status: 'downloading', progress: 0, error: undefined });

  instancePromise = mod.KittenTTS.create(
    { model: mod.KittenModel.Nano, defaultVoice: DEFAULT_KITTEN_VOICE },
    (progress: number) => {
      setModelState({ status: 'downloading', progress });
      onProgress?.(progress);
    },
  )
    .then(instance => {
      setModelState({ status: 'ready', progress: 1 });
      return instance;
    })
    .catch(error => {
      instancePromise = null;
      setModelState({
        status: 'idle',
        progress: 0,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    });

  return instancePromise;
};

export const downloadKittenModel = async (): Promise<void> => {
  try {
    await loadKittenInstance();
  } catch {
    // State already carries the failure reason.
  }
};

export const releaseKittenInstance = () => {
  const pending = instancePromise;
  instancePromise = null;
  setModelState({ status: 'idle', progress: 0 });
  void pending?.then(instance => instance.dispose()).catch(() => undefined);
};
