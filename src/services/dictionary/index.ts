import { Directory, File, Paths } from 'expo-file-system';

import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';
import { localization } from '@i18n/translations';
import { readTranslationSettings } from '@services/translation/cache';
import { translateTexts } from '@services/translation/providers';
import { fetchWithTimeout } from '@services/translation/utils';

import {
  decompressDictzip,
  extractStarDictEntry,
  normalizeDictionaryWord,
  parseIdx,
  parseIfo,
  parseTextDictionary,
  type StarDictEntryRef,
} from './stardict';

const DICTIONARIES_KEY = 'LOCAL_DICTIONARIES';
const ONLINE_CACHE_KEY = 'DICTIONARY_ONLINE_CACHE';
const DICTIONARIES_DIR = 'dictionaries';
const ONLINE_CACHE_LIMIT = 300;

export interface LocalDictionary {
  id: string;
  name: string;
  format: 'stardict' | 'text';
  directoryUri: string;
  ifoUri?: string;
  idxUri?: string;
  dictUri?: string;
  textUri?: string;
  wordCount?: number;
}

export type DictionaryImportResult =
  | { status: 'cancelled' }
  | { status: 'unsupported'; reason: 'dz' | 'missing-files' | 'empty' }
  | { status: 'imported'; dictionary: LocalDictionary };

export interface LocalLookupResult {
  dictionaryName: string;
  matchedWord: string;
  definition: string;
}

type LoadedDictionary =
  | {
      kind: 'stardict';
      refs: Map<string, StarDictEntryRef>;
      dictBytes: Uint8Array;
      sametypesequence: string;
    }
  | { kind: 'text'; entries: Map<string, string> };

const loadedCache = new Map<string, LoadedDictionary>();

export const getLocalDictionaries = (): LocalDictionary[] =>
  getMMKVObject<LocalDictionary[]>(DICTIONARIES_KEY) ?? [];

const saveDictionaries = (dictionaries: LocalDictionary[]) =>
  setMMKVObject(DICTIONARIES_KEY, dictionaries);

const decodeName = (name: string): string => {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};

const baseName = (name: string): string => {
  const decoded = decodeName(name);
  const separator = Math.max(
    decoded.lastIndexOf('/'),
    decoded.lastIndexOf('\\'),
  );
  return separator >= 0 ? decoded.slice(separator + 1) : decoded;
};

const scanDirectory = (directory: Directory, depth = 0): File[] => {
  if (depth > 6) {
    return [];
  }
  let entries: (Directory | File)[];
  try {
    entries = directory.list();
  } catch {
    return [];
  }
  const files: File[] = [];
  for (const entry of entries) {
    if (entry instanceof Directory) {
      files.push(...scanDirectory(entry, depth + 1));
    } else if (entry instanceof File) {
      files.push(entry);
    }
  }
  return files;
};

const isPickerCancelled = (error: unknown): boolean =>
  error instanceof Error && /cancel/i.test(error.message);

const readTextFile = async (uri: string): Promise<string> =>
  new TextDecoder('utf-8').decode(
    new Uint8Array(await new File(uri).arrayBuffer()),
  );

const copyToDictionaryDir = async (
  source: File,
  destination: Directory,
): Promise<string> => {
  const target = new File(destination, baseName(source.name));
  await source.copy(target, { overwrite: true });
  return target.uri;
};

/**
 * Imports a StarDict dictionary (.ifo/.idx/.dict or .dict.dz dictzip) or a
 * plain-text dictionary (.tsv/.txt, `word<TAB>definition`) from a folder the
 * user picks. Files are copied into app storage so the source folder can move
 * afterwards. Picking a parent folder (e.g. KOReader's dictionaries folder)
 * imports every dictionary found in its subfolders.
 */
export const importLocalDictionary =
  async (): Promise<DictionaryImportResult> => {
    let picked: Directory;
    try {
      picked = await Directory.pickDirectoryAsync();
    } catch (error) {
      if (isPickerCancelled(error)) {
        return { status: 'cancelled' };
      }
      throw error;
    }
    return importLocalDictionaryFromDirectory(picked);
  };

/**
 * Registers every dictionary found in a directory (picked by the user or
 * freshly downloaded/unzipped). The scan is recursive, so picking a parent
 * folder with one subfolder per dictionary (e.g. KOReader's dictionaries
 * folder) imports all of them. Files are copied into app storage.
 */
export const importLocalDictionaryFromDirectory = async (
  picked: Directory,
): Promise<DictionaryImportResult> => {
  const files = scanDirectory(picked);
  if (!files.length) {
    return { status: 'unsupported', reason: 'empty' };
  }
  const byLowerName = (name: string) =>
    files.find(file => baseName(file.name).toLowerCase() === name);
  const lowerName = (file: File) => baseName(file.name).toLowerCase();

  const root = new Directory(Paths.document, DICTIONARIES_DIR);
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  let counter = 0;
  const createDestination = () => {
    const id = `dict-${Date.now()}-${counter++}`;
    const destination = new Directory(root, id);
    destination.create({ intermediates: true, idempotent: true });
    return { id, destination };
  };

  const imported: LocalDictionary[] = [];
  const ifos = files.filter(file => lowerName(file).endsWith('.ifo'));
  for (const ifo of ifos) {
    const stem = lowerName(ifo).replace(/\.ifo$/i, '');
    const idx = byLowerName(`${stem}.idx`);
    const dictFile =
      byLowerName(`${stem}.dict`) ?? byLowerName(`${stem}.dict.dz`);
    if (!idx || !dictFile) {
      continue;
    }
    const { id, destination } = createDestination();
    const info = parseIfo(await readTextFile(ifo.uri));
    imported.push({
      id,
      name: info.bookname || baseName(ifo.name).replace(/\.ifo$/i, ''),
      format: 'stardict',
      directoryUri: destination.uri,
      ifoUri: await copyToDictionaryDir(ifo, destination),
      idxUri: await copyToDictionaryDir(idx, destination),
      dictUri: await copyToDictionaryDir(dictFile, destination),
      wordCount: info.wordcount,
    });
  }

  if (!imported.length && !ifos.length) {
    const textFiles = files.filter(
      file =>
        lowerName(file).endsWith('.tsv') || lowerName(file).endsWith('.txt'),
    );
    for (const textFile of textFiles) {
      const { id, destination } = createDestination();
      imported.push({
        id,
        name: baseName(textFile.name).replace(/\.(tsv|txt)$/i, ''),
        format: 'text',
        directoryUri: destination.uri,
        textUri: await copyToDictionaryDir(textFile, destination),
      });
    }
  }

  if (!imported.length) {
    const hasDz = files.some(file => lowerName(file).endsWith('.dz'));
    return {
      status: 'unsupported',
      reason: hasDz ? 'dz' : 'missing-files',
    };
  }

  saveDictionaries([...getLocalDictionaries(), ...imported]);
  return { status: 'imported', dictionary: imported[0] };
};

export const removeLocalDictionary = (id: string): void => {
  const dictionaries = getLocalDictionaries();
  const removed = dictionaries.find(dict => dict.id === id);
  saveDictionaries(dictionaries.filter(dict => dict.id !== id));
  loadedCache.delete(id);
  if (removed) {
    try {
      const directory = new Directory(removed.directoryUri);
      if (directory.exists) {
        directory.delete();
      }
    } catch {
      // Stale dictionary files are harmless; never block removal.
    }
  }
};

const loadDictionary = async (
  dictionary: LocalDictionary,
): Promise<LoadedDictionary | null> => {
  const cached = loadedCache.get(dictionary.id);
  if (cached) {
    return cached;
  }
  let loaded: LoadedDictionary | null = null;
  if (
    dictionary.format === 'stardict' &&
    dictionary.idxUri &&
    dictionary.dictUri
  ) {
    const [ifoText, idxBytes, dictBytes] = await Promise.all([
      dictionary.ifoUri ? readTextFile(dictionary.ifoUri) : Promise.resolve(''),
      new File(dictionary.idxUri).arrayBuffer(),
      new File(dictionary.dictUri).arrayBuffer(),
    ]);
    const info = parseIfo(ifoText);
    const rawDictBytes = new Uint8Array(dictBytes);
    const dictUint8 = dictionary.dictUri.toLowerCase().endsWith('.dz')
      ? decompressDictzip(rawDictBytes)
      : rawDictBytes;
    loaded = {
      kind: 'stardict',
      refs: parseIdx(new Uint8Array(idxBytes), info.idxoffsetbits),
      dictBytes: dictUint8,
      sametypesequence: info.sametypesequence,
    };
  } else if (dictionary.format === 'text' && dictionary.textUri) {
    loaded = {
      kind: 'text',
      entries: parseTextDictionary(await readTextFile(dictionary.textUri)),
    };
  }
  if (loaded) {
    loadedCache.set(dictionary.id, loaded);
  }
  return loaded;
};

/**
 * Looks a word or short phrase up in every imported local dictionary.
 * The full selection is tried first, then its individual words.
 */
export const lookupLocal = async (
  text: string,
): Promise<LocalLookupResult[]> => {
  const normalized = normalizeDictionaryWord(text);
  if (!normalized) {
    return [];
  }
  const variants = [
    normalized,
    ...normalized.split(/[\s-]+/).filter(token => token.length >= 2),
  ].filter((value, index, all) => all.indexOf(value) === index);

  const results: LocalLookupResult[] = [];
  for (const dictionary of getLocalDictionaries()) {
    let loaded: LoadedDictionary | null = null;
    try {
      loaded = await loadDictionary(dictionary);
    } catch {
      loaded = null;
    }
    if (!loaded) {
      continue;
    }
    for (const variant of variants) {
      const definition =
        loaded.kind === 'text'
          ? loaded.entries.get(variant)
          : (() => {
              const ref = loaded.refs.get(variant);
              return ref
                ? extractStarDictEntry(
                    loaded.dictBytes,
                    ref,
                    loaded.sametypesequence,
                  )
                : undefined;
            })();
      if (definition?.trim()) {
        results.push({
          dictionaryName: dictionary.name,
          matchedWord: variant,
          definition: definition.trim(),
        });
        break;
      }
    }
  }
  return results;
};

const getOnlineCache = (): Record<string, string> =>
  getMMKVObject<Record<string, string>>(ONLINE_CACHE_KEY) ?? {};

const setOnlineCache = (cache: Record<string, string>) => {
  const keys = Object.keys(cache);
  if (keys.length > ONLINE_CACHE_LIMIT) {
    for (const key of keys.slice(0, keys.length - ONLINE_CACHE_LIMIT)) {
      delete cache[key];
    }
  }
  setMMKVObject(ONLINE_CACHE_KEY, cache);
};

/**
 * Online definition (dictionaryapi.dev). Only called when the user taps the
 * online button, and cached afterwards. Returns null when not found.
 */
export const lookupOnlineDefinition = async (
  text: string,
): Promise<string | null> => {
  const word = normalizeDictionaryWord(text).split(/\s+/)[0];
  if (!word) {
    return null;
  }
  const targetLanguage = localization.toLowerCase().startsWith('es')
    ? 'es'
    : 'en';
  const cacheKey = `def:${targetLanguage}:${word}`;
  const cache = getOnlineCache();
  if (cache[cacheKey] !== undefined) {
    return cache[cacheKey] || null;
  }

  const response = await fetchWithTimeout(
    `https://api.dictionaryapi.dev/v2/entries/${targetLanguage}/${encodeURIComponent(
      word,
    )}`,
    { headers: { Accept: 'application/json' } },
    15000,
  );
  if (!response.ok) {
    cache[cacheKey] = '';
    setOnlineCache(cache);
    return null;
  }
  const payload = (await response.json()) as {
    meanings?: {
      partOfSpeech?: string;
      definitions?: { definition?: string }[];
    }[];
  }[];
  const lines: string[] = [];
  for (const entry of payload) {
    for (const meaning of entry.meanings ?? []) {
      const definition = meaning.definitions?.[0]?.definition;
      if (definition) {
        lines.push(
          meaning.partOfSpeech
            ? `${meaning.partOfSpeech}: ${definition}`
            : definition,
        );
      }
      if (lines.length >= 5) {
        break;
      }
    }
    if (lines.length >= 5) {
      break;
    }
  }
  const result = lines.length ? lines.join('\n') : null;
  cache[cacheKey] = result ?? '';
  setOnlineCache(cache);
  return result;
};

/**
 * Online translation of the selection with the app's configured provider
 * (keyless Google by default). Only called on an explicit tap and cached.
 */
export const lookupTranslation = async (text: string): Promise<string> => {
  const trimmed = text.trim();
  const settings = readTranslationSettings();
  const targetLanguage = localization.toLowerCase().startsWith('es')
    ? 'es'
    : localization.toLowerCase().startsWith('en')
    ? 'en'
    : settings.targetLanguage;
  const cacheKey = `tr:${
    settings.provider
  }:${targetLanguage}:${trimmed.toLowerCase()}`;
  const cache = getOnlineCache();
  if (cache[cacheKey]) {
    return cache[cacheKey];
  }
  let translated = '';
  try {
    [translated] = await translateTexts([trimmed], {
      ...settings,
      targetLanguage,
    });
  } catch {
    if (settings.provider !== 'google') {
      [translated] = await translateTexts([trimmed], {
        ...settings,
        provider: 'google',
        targetLanguage,
      });
    } else {
      throw new Error('translation failed');
    }
  }
  if (translated) {
    cache[cacheKey] = translated;
    setOnlineCache(cache);
  }
  return translated;
};
