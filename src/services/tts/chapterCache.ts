/**
 * Disk cache for synthesized speech.
 *
 * Every paragraph is stored as its own mono 16-bit PCM file, named after a hash
 * of its text and placed in a folder that encodes everything that changes the
 * sound (engine, sample rate, voice, speed, quality steps). Nothing here
 * depends on chapter ids, so a repeated paragraph is reused and a chapter that
 * was already read aloud plays back instantly.
 *
 * The files live in the OS cache directory: Android may delete them when space
 * runs low, and the player simply generates them again.
 */

import RNBlobUtil from 'react-native-blob-util';

// Resolved lazily: importing the module must not touch the native module, or
// tests and builds without the blob utility would fail before TTS even starts.
let root: string | null = null;
const cacheRoot = () => (root ??= `${RNBlobUtil.fs.dirs.CacheDir}/tts-cache`);

/**
 * Upper bound for the whole cache; the oldest files go first. Speech is stored
 * as uncompressed PCM, so an hour at 44.1 kHz already takes ~300 MB.
 */
export const TTS_CACHE_MAX_BYTES = 256 * 1024 * 1024;

export interface TtsCacheScope {
  engine: string;
  sampleRate: number;
  voice: string;
  speed: number;
  steps?: number;
  /** Language conditioning changes the prosody, so it changes the audio. */
  language?: string;
  /** Bumped whenever the text normalizer changes how a paragraph is read. */
  textVersion?: string;
}

const folderPart = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_');

/** Folder name shared by all paragraphs rendered with the same settings. */
export const scopeFolder = (scope: TtsCacheScope): string => {
  const voice = folderPart(scope.voice);
  const steps = scope.steps === undefined ? '' : `_q${scope.steps}`;
  const language = scope.language ? `_l${folderPart(scope.language)}` : '';
  const version = scope.textVersion ? `_v${folderPart(scope.textVersion)}` : '';
  return `${scope.engine}-${scope.sampleRate}/${voice}_s${scope.speed.toFixed(
    2,
  )}${steps}${language}${version}`;
};

// cyrb53: 53-bit string hash. Together with the text length in the file name,
// two different paragraphs colliding is not a practical concern.
const cyrb53 = (text: string): number => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};

export const hashText = (text: string): string =>
  `${cyrb53(text).toString(16)}-${text.length.toString(36)}`;

export const paragraphCachePath = (
  scope: TtsCacheScope,
  text: string,
): string => `${cacheRoot()}/${scopeFolder(scope)}/${hashText(text)}.pcm`;

// ---------------------------------------------------------------- encoding

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_ENCODE = Uint8Array.from(B64, ch => ch.charCodeAt(0));
const B64_DECODE = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i += 1) {
    table[B64.charCodeAt(i)] = i;
  }
  return table;
})();

export const bytesToBase64 = (bytes: Uint8Array): string => {
  const length = bytes.length;
  const out = new Uint8Array(Math.ceil(length / 3) * 4);
  let o = 0;
  for (let i = 0; i < length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < length;
    const hasB2 = i + 2 < length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;
    out[o++] = B64_ENCODE[b0 >> 2]!;
    out[o++] = B64_ENCODE[((b0 & 3) << 4) | (b1 >> 4)]!;
    out[o++] = hasB1 ? B64_ENCODE[((b1 & 15) << 2) | (b2 >> 6)]! : 61;
    out[o++] = hasB2 ? B64_ENCODE[b2 & 63]! : 61;
  }
  let text = '';
  const step = 0x8000;
  for (let i = 0; i < out.length; i += step) {
    text += String.fromCharCode.apply(
      null,
      out.subarray(i, i + step) as unknown as number[],
    );
  }
  return text;
};

export const base64ToBytes = (text: string): Uint8Array => {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const value = code < 128 ? B64_DECODE[code]! : -1;
    if (value < 0) {
      continue; // '=' padding, line breaks
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
      buffer &= (1 << bits) - 1;
    }
  }
  return out.subarray(0, o);
};

export const floatToPcm16 = (audio: Float32Array): Int16Array => {
  const pcm = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, audio[i]!));
    pcm[i] = Math.round(sample < 0 ? sample * 32768 : sample * 32767);
  }
  return pcm;
};

export const pcm16ToFloat = (pcm: Int16Array): Float32Array => {
  const audio = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = pcm[i]!;
    audio[i] = sample < 0 ? sample / 32768 : sample / 32767;
  }
  return audio;
};

export const concatPcm16 = (parts: Int16Array[]): Int16Array => {
  let total = 0;
  parts.forEach(part => {
    total += part.length;
  });
  const out = new Int16Array(total);
  let offset = 0;
  parts.forEach(part => {
    out.set(part, offset);
    offset += part.length;
  });
  return out;
};

// ---------------------------------------------------------------- file I/O

const ensuredFolders = new Set<string>();

const ensureFolder = async (folder: string) => {
  if (ensuredFolders.has(folder)) {
    return;
  }
  if (!(await RNBlobUtil.fs.exists(folder))) {
    await RNBlobUtil.fs.mkdir(folder).catch(() => undefined);
  }
  ensuredFolders.add(folder);
};

const parentFolder = (path: string) => path.slice(0, path.lastIndexOf('/'));

/** Seconds of audio stored at `path`, or null when it is not cached. */
export const cachedParagraphSeconds = async (
  path: string,
  sampleRate: number,
): Promise<number | null> => {
  try {
    if (!(await RNBlobUtil.fs.exists(path))) {
      return null;
    }
    const stat = await RNBlobUtil.fs.stat(path);
    const bytes = Number(stat.size);
    return bytes >= 2 ? bytes / 2 / sampleRate : null;
  } catch {
    return null;
  }
};

/** Writes atomically (temp file + rename). Returns false if it could not. */
export const writeParagraph = async (
  path: string,
  pcm: Int16Array,
): Promise<boolean> => {
  try {
    await ensureFolder(parentFolder(path));
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const temp = `${path}.tmp`;
    await RNBlobUtil.fs.writeFile(temp, bytesToBase64(bytes), 'base64');
    await RNBlobUtil.fs.mv(temp, path);
    return true;
  } catch {
    return false;
  }
};

export const readParagraph = async (
  path: string,
): Promise<Int16Array | null> => {
  try {
    const data = await RNBlobUtil.fs.readFile(path, 'base64');
    const bytes = base64ToBytes(data);
    const samples = Math.floor(bytes.length / 2);
    if (samples === 0) {
      return null;
    }
    // `bytes` owns its buffer from offset 0, so the Int16 view is aligned.
    return new Int16Array(bytes.buffer, bytes.byteOffset, samples);
  } catch {
    return null;
  }
};

/** Deletes the oldest files until the cache is below 80% of `maxBytes`. */
export const pruneTtsCache = async (
  maxBytes: number = TTS_CACHE_MAX_BYTES,
): Promise<void> => {
  const cachePath = cacheRoot();
  try {
    if (!(await RNBlobUtil.fs.exists(cachePath))) {
      return;
    }
    const files: { path: string; size: number; modified: number }[] = [];
    for (const engine of await RNBlobUtil.fs.ls(cachePath)) {
      const engineFolder = `${cachePath}/${engine}`;
      for (const scope of await RNBlobUtil.fs.ls(engineFolder)) {
        const entries = await RNBlobUtil.fs.lstat(`${engineFolder}/${scope}`);
        entries.forEach(entry =>
          files.push({
            path: entry.path,
            size: Number(entry.size),
            modified: Number(entry.lastModified),
          }),
        );
      }
    }
    let total = files.reduce((sum, file) => sum + file.size, 0);
    if (total <= maxBytes) {
      return;
    }
    files.sort((a, b) => a.modified - b.modified);
    for (const file of files) {
      if (total <= maxBytes * 0.8) {
        break;
      }
      await RNBlobUtil.fs.unlink(file.path).catch(() => undefined);
      total -= file.size;
    }
  } catch {
    // Pruning is housekeeping; failing must never affect playback.
  }
};
