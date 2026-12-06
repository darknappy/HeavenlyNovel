import { Directory, File, Paths } from 'expo-file-system';

import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

/**
 * Models the reader placed in a folder by hand.
 *
 * The download flow stores the files in the ExecuTorch cache, which no longer
 * matches the assets this app needs when a release ships new model versions.
 * Importing a folder copies the selected files into app storage and points the
 * local engines at them, so a build never has to download the model again.
 */

export const MANUAL_TTS_MODELS_KEY = 'MANUAL_TTS_MODELS';

export type ManualTtsProvider = 'kokoro' | 'supertonic' | 'kitten';

export type KokoroManualPhonemizer = {
  lang: string;
  neuralModelSource: string;
  taggerSource?: string;
  lexiconSource?: string;
};

type ManualModelBase = {
  directoryUri: string;
  importedAt: number;
};

export type KokoroManualModel = ManualModelBase & {
  provider: 'kokoro';
  durationPredictor: string;
  synthesizer: string;
  phonemizer: KokoroManualPhonemizer;
  voices: Record<string, string>;
};

export type SupertonicManualModel = ManualModelBase & {
  provider: 'supertonic';
  durationPredictor: string;
  vectorEstimator: string;
  textEncoder: string;
  vocoder: string;
  unicodeIndexerPath: string;
  voiceStyles: Record<string, string>;
};

export type KittenManualModel = ManualModelBase & {
  provider: 'kitten';
  model: 'nano' | 'micro' | 'mini';
  onnxPath: string;
  voicesPath: string;
};

export type ManualTtsModel =
  | KokoroManualModel
  | SupertonicManualModel
  | KittenManualModel;

type StoredManualTtsModels = Partial<Record<ManualTtsProvider, ManualTtsModel>>;

export type ManualTtsImportResult =
  | { status: 'cancelled' }
  | { status: 'unsupported'; fileCount: number }
  | { status: 'imported'; model: ManualTtsModel };

const TTS_MODELS_DIRECTORY = 'tts-models';

export const getManualTtsModels = (): StoredManualTtsModels =>
  getMMKVObject<StoredManualTtsModels>(MANUAL_TTS_MODELS_KEY) ?? {};

export const getManualTtsModel = <T extends ManualTtsProvider>(
  provider: T,
): Extract<ManualTtsModel, { provider: T }> | undefined => {
  const model = getManualTtsModels()[provider];
  return model?.provider === provider
    ? (model as Extract<ManualTtsModel, { provider: T }>)
    : undefined;
};

export type ScannedFile = {
  file: File;
  name: string;
  lowerName: string;
};

type KokoroSelection = {
  provider: 'kokoro';
  durationPredictor: ScannedFile;
  synthesizer: ScannedFile;
  phonemizer: ScannedFile;
  language: string;
  tagger?: ScannedFile;
  lexicon?: ScannedFile;
  voices: { id: string; file: ScannedFile }[];
};

type SupertonicSelection = {
  provider: 'supertonic';
  durationPredictor: ScannedFile;
  vectorEstimator: ScannedFile;
  textEncoder: ScannedFile;
  vocoder: ScannedFile;
  unicodeIndexer: ScannedFile;
  voiceStyles: { id: string; file: ScannedFile }[];
};

type KittenSelection = {
  provider: 'kitten';
  model: KittenManualModel['model'];
  onnx: ScannedFile;
  voices: ScannedFile;
};

export type ModelSelection =
  | KokoroSelection
  | SupertonicSelection
  | KittenSelection;

const decodeName = (name: string): string => {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};

/**
 * Hugging Face's download links encode the folder separator, so a file under
 * `voice_styles/` can arrive as `voice_styles%2FF1.json`. The encoded name is
 * decoded here as well as while scanning, and matching always uses the final
 * segment so a decoded slash never hides the file name.
 */
const baseName = (name: string): string => {
  const decoded = decodeName(name);
  const separator = Math.max(
    decoded.lastIndexOf('/'),
    decoded.lastIndexOf('\\'),
  );
  return separator >= 0 ? decoded.slice(separator + 1) : decoded;
};

const scanDirectory = (directory: Directory, depth = 0): ScannedFile[] => {
  if (depth > 6) {
    return [];
  }

  let entries: (Directory | File)[];
  try {
    entries = directory.list();
  } catch {
    return [];
  }

  const files: ScannedFile[] = [];
  for (const entry of entries) {
    if (entry instanceof Directory) {
      files.push(...scanDirectory(entry, depth + 1));
    } else if (entry instanceof File) {
      const name = decodeName(entry.name);
      files.push({ file: entry, name, lowerName: name.toLowerCase() });
    }
  }
  return files;
};

const pickPreferredPte = (
  files: ScannedFile[],
  token: string,
): ScannedFile | undefined => {
  const candidates = files.filter(
    file => file.lowerName.endsWith('.pte') && file.lowerName.includes(token),
  );
  return (
    candidates.find(file => file.lowerName.includes('xnnpack')) ??
    candidates.find(file => file.lowerName.includes('vulkan')) ??
    candidates[0]
  );
};

const toNativePath = (uri: string): string => {
  const withoutScheme = uri.startsWith('file://') ? uri.slice(7) : uri;
  try {
    return decodeURIComponent(withoutScheme);
  } catch {
    return withoutScheme;
  }
};

const KOKORO_VOICE_PATTERN = /^([a-z]{2}_[a-z0-9_]+)\.bin$/i;
const SUPERTONIC_VOICE_PATTERN = /^([fm][1-5])\.json$/i;
const PHONEMIZER_PATTERN = /^phonemizer_([a-z]{2}(?:[-_][a-z]{2})?)\.pte$/i;

const detectKokoro = (files: ScannedFile[]): KokoroSelection | undefined => {
  const durationPredictor = pickPreferredPte(files, 'duration_predictor');
  const synthesizer = pickPreferredPte(files, 'synthesizer');
  if (!durationPredictor || !synthesizer) {
    return undefined;
  }

  const phonemizers = files.filter(file =>
    PHONEMIZER_PATTERN.test(baseName(file.name)),
  );
  const phonemizer =
    phonemizers.find(file =>
      /^phonemizer_es\.pte$/i.test(baseName(file.name)),
    ) ??
    phonemizers.find(file =>
      /^phonemizer_en[-_]us\.pte$/i.test(baseName(file.name)),
    ) ??
    phonemizers[0];
  if (!phonemizer) {
    return undefined;
  }

  const voices: { id: string; file: ScannedFile }[] = [];
  for (const file of files) {
    const match = baseName(file.name).match(KOKORO_VOICE_PATTERN);
    if (match) {
      voices.push({ id: match[1], file });
    }
  }
  if (!voices.length) {
    return undefined;
  }

  const langMatch = baseName(phonemizer.name).match(PHONEMIZER_PATTERN);
  const detectedLanguage = langMatch?.[1]?.toLowerCase().replace('_', '-');
  const language =
    detectedLanguage === 'en' ? 'en-us' : detectedLanguage ?? 'es';
  const needsLexicon = language === 'en-us' || language === 'en-gb';

  return {
    provider: 'kokoro',
    durationPredictor,
    synthesizer,
    phonemizer,
    language,
    tagger: needsLexicon
      ? files.find(file => file.lowerName.endsWith('tags.json'))
      : undefined,
    lexicon: needsLexicon
      ? files.find(file => file.lowerName.endsWith('lexicon.json'))
      : undefined,
    voices,
  };
};

const detectSupertonic = (
  files: ScannedFile[],
): SupertonicSelection | undefined => {
  const durationPredictor = pickPreferredPte(files, 'duration_predictor');
  const vectorEstimator = pickPreferredPte(files, 'vector_estimator');
  const textEncoder = pickPreferredPte(files, 'text_encoder');
  const vocoder = pickPreferredPte(files, 'vocoder');
  const unicodeIndexer = files.find(
    file => baseName(file.lowerName) === 'unicode_indexer.json',
  );

  const voiceStyles: { id: string; file: ScannedFile }[] = [];
  for (const file of files) {
    const match = baseName(file.name).match(SUPERTONIC_VOICE_PATTERN);
    if (match) {
      voiceStyles.push({ id: match[1].toUpperCase(), file });
    }
  }

  if (
    !durationPredictor ||
    !vectorEstimator ||
    !textEncoder ||
    !vocoder ||
    !unicodeIndexer ||
    !voiceStyles.length
  ) {
    return undefined;
  }

  return {
    provider: 'supertonic',
    durationPredictor,
    vectorEstimator,
    textEncoder,
    vocoder,
    unicodeIndexer,
    voiceStyles,
  };
};

const detectKitten = (files: ScannedFile[]): KittenSelection | undefined => {
  const onnx = files.find(file => baseName(file.lowerName).endsWith('.onnx'));
  const voices = files.find(file => baseName(file.lowerName) === 'voices.npz');
  if (!onnx || !voices) {
    return undefined;
  }

  const model: KittenManualModel['model'] = onnx.lowerName.includes('micro')
    ? 'micro'
    : onnx.lowerName.includes('mini')
    ? 'mini'
    : 'nano';

  return { provider: 'kitten', model, onnx, voices };
};

export const detectModel = (files: ScannedFile[]): ModelSelection | undefined =>
  detectKitten(files) ?? detectSupertonic(files) ?? detectKokoro(files);

const isPickerCancelled = (error: unknown): boolean =>
  error instanceof Error && /cancel/i.test(error.message);

const prepareDirectory = (provider: ManualTtsProvider): Directory => {
  const root = new Directory(Paths.document, TTS_MODELS_DIRECTORY);
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  // Copy into a fresh folder so a failed import never destroys the model that
  // is already configured.
  const destination = new Directory(root, `${provider}-${Date.now()}`);
  destination.create({ intermediates: true, idempotent: true });
  return destination;
};

const deleteDirectory = (uri: string): void => {
  try {
    const directory = new Directory(uri);
    if (directory.exists) {
      directory.delete();
    }
  } catch {
    // Stale model files are harmless; never block the import/removal flow.
  }
};

/**
 * Copies every selected file keeping its original name. Kokoro voice and style
 * files are renamed to `<voice>.<ext>` so the source folder layout (Hugging
 * Face nests voices under a `voices/` folder) does not leak into the config.
 */
const copySelection = async (
  selection: ModelSelection,
  destination: Directory,
): Promise<Map<ScannedFile, string>> => {
  const copied = new Map<ScannedFile, string>();
  const usedNames = new Set<string>();

  const copy = async (source: ScannedFile, fileName: string) => {
    if (copied.has(source)) {
      return;
    }
    let uniqueName = fileName;
    let suffix = 1;
    while (usedNames.has(uniqueName)) {
      const dot = fileName.lastIndexOf('.');
      uniqueName =
        dot > 0
          ? `${fileName.slice(0, dot)}-${suffix}${fileName.slice(dot)}`
          : `${fileName}-${suffix}`;
      suffix += 1;
    }
    usedNames.add(uniqueName);
    const target = new File(destination, uniqueName);
    await source.file.copy(target, { overwrite: true });
    copied.set(source, toNativePath(target.uri));
  };

  switch (selection.provider) {
    case 'kokoro':
      await copy(
        selection.durationPredictor,
        baseName(selection.durationPredictor.name),
      );
      await copy(selection.synthesizer, baseName(selection.synthesizer.name));
      await copy(selection.phonemizer, baseName(selection.phonemizer.name));
      if (selection.tagger) {
        await copy(selection.tagger, baseName(selection.tagger.name));
      }
      if (selection.lexicon) {
        await copy(selection.lexicon, baseName(selection.lexicon.name));
      }
      for (const voice of selection.voices) {
        await copy(voice.file, `${voice.id}.bin`);
      }
      break;
    case 'supertonic':
      await copy(
        selection.durationPredictor,
        baseName(selection.durationPredictor.name),
      );
      await copy(
        selection.vectorEstimator,
        baseName(selection.vectorEstimator.name),
      );
      await copy(selection.textEncoder, baseName(selection.textEncoder.name));
      await copy(selection.vocoder, baseName(selection.vocoder.name));
      await copy(
        selection.unicodeIndexer,
        baseName(selection.unicodeIndexer.name),
      );
      for (const style of selection.voiceStyles) {
        await copy(style.file, `${style.id}.json`);
      }
      break;
    case 'kitten':
      await copy(selection.onnx, baseName(selection.onnx.name));
      await copy(selection.voices, 'voices.npz');
      break;
  }

  return copied;
};

const buildModel = (
  selection: ModelSelection,
  copied: Map<ScannedFile, string>,
  directoryUri: string,
): ManualTtsModel => {
  const pathFor = (file: ScannedFile): string => {
    const path = copied.get(file);
    if (!path) {
      throw new Error(`No se pudo copiar ${file.name}`);
    }
    return path;
  };

  switch (selection.provider) {
    case 'kokoro': {
      const phonemizer: KokoroManualPhonemizer = {
        lang: selection.language,
        neuralModelSource: pathFor(selection.phonemizer),
      };
      if (selection.tagger && selection.lexicon) {
        phonemizer.taggerSource = pathFor(selection.tagger);
        phonemizer.lexiconSource = pathFor(selection.lexicon);
      }
      return {
        provider: 'kokoro',
        directoryUri,
        importedAt: Date.now(),
        durationPredictor: pathFor(selection.durationPredictor),
        synthesizer: pathFor(selection.synthesizer),
        phonemizer,
        voices: Object.fromEntries(
          selection.voices.map(voice => [voice.id, pathFor(voice.file)]),
        ),
      };
    }
    case 'supertonic':
      return {
        provider: 'supertonic',
        directoryUri,
        importedAt: Date.now(),
        durationPredictor: pathFor(selection.durationPredictor),
        vectorEstimator: pathFor(selection.vectorEstimator),
        textEncoder: pathFor(selection.textEncoder),
        vocoder: pathFor(selection.vocoder),
        unicodeIndexerPath: pathFor(selection.unicodeIndexer),
        voiceStyles: Object.fromEntries(
          selection.voiceStyles.map(style => [style.id, pathFor(style.file)]),
        ),
      };
    case 'kitten':
      return {
        provider: 'kitten',
        directoryUri,
        importedAt: Date.now(),
        model: selection.model,
        onnxPath: pathFor(selection.onnx),
        voicesPath: pathFor(selection.voices),
      };
  }
};

export const importManualTtsModel =
  async (): Promise<ManualTtsImportResult> => {
    let picked: Directory;
    try {
      picked = await Directory.pickDirectoryAsync();
    } catch (error) {
      if (isPickerCancelled(error)) {
        return { status: 'cancelled' };
      }
      throw error;
    }

    const files = scanDirectory(picked);
    const selection = detectModel(files);
    if (!selection) {
      return { status: 'unsupported', fileCount: files.length };
    }

    const destination = prepareDirectory(selection.provider);
    const copied = await copySelection(selection, destination);
    const model = buildModel(selection, copied, toNativePath(destination.uri));

    const stored = getManualTtsModels();
    const previous = stored[model.provider];
    stored[model.provider] = model;
    setMMKVObject(MANUAL_TTS_MODELS_KEY, stored);
    if (previous) {
      deleteDirectory(previous.directoryUri);
    }
    return { status: 'imported', model };
  };

export const removeManualTtsModel = (provider: ManualTtsProvider): void => {
  const stored = getManualTtsModels();
  const model = stored[provider];
  if (!model) {
    return;
  }

  deleteDirectory(model.directoryUri);
  delete stored[provider];
  setMMKVObject(MANUAL_TTS_MODELS_KEY, stored);
};
