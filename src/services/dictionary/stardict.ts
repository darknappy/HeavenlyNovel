/**
 * Minimal StarDict (.ifo/.idx/.dict) and plain-text dictionary parsing.
 *
 * Supports uncompressed `.dict` files and dictzip `.dict.dz` files (the
 * common KOReader dictionaries), decompressed whole at load time.
 */

import { inflateRawWithConsumed } from '../pdf/inflate';

export interface StarDictInfo {
  bookname?: string;
  wordcount?: number;
  idxoffsetbits: 32 | 64;
  sametypesequence: string;
}

export interface StarDictEntryRef {
  offset: number;
  size: number;
}

const textDecoder = new TextDecoder('utf-8');

const skipZeroTerminated = (data: Uint8Array, offset: number): number => {
  while (offset < data.length && data[offset] !== 0) {
    offset++;
  }
  return offset + 1;
};

/**
 * Decompresses a dictzip (.dz) payload: a concatenation of independent gzip
 * members (one per chunk), each followed by a CRC32+ISIZE trailer. The whole
 * dictionary is inflated into memory, matching how plain `.dict` files are
 * already held by the loader.
 */
export const decompressDictzip = (data: Uint8Array): Uint8Array => {
  const parts: Uint8Array[] = [];
  let offset = 0;

  while (offset < data.length) {
    if (
      data[offset] !== 0x1f ||
      data[offset + 1] !== 0x8b ||
      data[offset + 2] !== 8
    ) {
      throw new Error('Not a dictzip/gzip stream');
    }
    const flags = data[offset + 3];
    offset += 10;
    if (flags & 0x04) {
      const extraLength = data[offset] | (data[offset + 1] << 8);
      offset += 2 + extraLength;
    }
    if (flags & 0x08) {
      offset = skipZeroTerminated(data, offset);
    }
    if (flags & 0x10) {
      offset = skipZeroTerminated(data, offset);
    }
    if (flags & 0x02) {
      offset += 2;
    }

    const { bytes, consumed } = inflateRawWithConsumed(data.subarray(offset));
    parts.push(bytes);
    offset += consumed + 8;
  }

  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(totalLength);
  let position = 0;
  for (const part of parts) {
    result.set(part, position);
    position += part.length;
  }
  return result;
};

export const parseIfo = (text: string): StarDictInfo => {
  const fields = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq > 0) {
      fields.set(
        line.slice(0, eq).trim().toLowerCase(),
        line.slice(eq + 1).trim(),
      );
    }
  }
  const bits = fields.get('idxoffsetbits');
  return {
    bookname: fields.get('bookname') || undefined,
    wordcount: fields.has('wordcount')
      ? Number(fields.get('wordcount')) || undefined
      : undefined,
    idxoffsetbits: bits === '64' ? 64 : 32,
    // StarDict writes an empty value when every entry carries its own type
    // markers; keep the raw sequence (possibly empty) either way.
    sametypesequence: fields.get('sametypesequence') ?? '',
  };
};

export const parseIdx = (
  bytes: Uint8Array,
  idxOffsetBits: 32 | 64,
): Map<string, StarDictEntryRef> => {
  const entries = new Map<string, StarDictEntryRef>();
  const offsetBytes = idxOffsetBits / 8;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  while (pos < bytes.length) {
    let end = pos;
    while (end < bytes.length && bytes[end] !== 0) {
      end += 1;
    }
    if (end >= bytes.length) {
      break;
    }
    const word = textDecoder.decode(bytes.subarray(pos, end));
    const offsetPos = end + 1;
    if (offsetPos + offsetBytes + 4 > bytes.length) {
      break;
    }
    const offset =
      idxOffsetBits === 64
        ? Number(view.getBigUint64(offsetPos, false))
        : view.getUint32(offsetPos, false);
    const size = view.getUint32(offsetPos + offsetBytes, false);
    if (word) {
      entries.set(normalizeDictionaryWord(word), { offset, size });
    }
    pos = offsetPos + offsetBytes + 4;
  }
  return entries;
};

const TEXT_TYPES = new Set(['m', 'x', 'h', 't', 'g']);

const stripHtml = (html: string): string =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();

const decodeTextEntry = (type: string, raw: string): string =>
  type === 'h' ? stripHtml(raw) : raw.trim();

/**
 * Extracts the human-readable definition for one entry.
 * With a non-empty sametypesequence the whole slice is one text field;
 * without it, fields are (type char, payload) pairs where text types are
 * NUL-terminated and binary types carry a 4-byte size prefix.
 */
export const extractStarDictEntry = (
  dictBytes: Uint8Array,
  ref: StarDictEntryRef,
  sametypesequence: string,
): string => {
  const slice = dictBytes.subarray(ref.offset, ref.offset + ref.size);

  if (sametypesequence) {
    const raw = textDecoder.decode(slice).replace(/\0.*$/s, '');
    // Only the first field is recoverable without per-type sizes for binary
    // types; text sequences ('m', 'x', 'h', 't') use the whole slice.
    const type = sametypesequence[0];
    return TEXT_TYPES.has(type) ? decodeTextEntry(type, raw) : raw.trim();
  }

  const parts: string[] = [];
  let pos = 0;
  while (pos < slice.length) {
    const type = String.fromCharCode(slice[pos]);
    pos += 1;
    if (TEXT_TYPES.has(type)) {
      let end = pos;
      while (end < slice.length && slice[end] !== 0) {
        end += 1;
      }
      const raw = textDecoder.decode(slice.subarray(pos, end));
      const decoded = decodeTextEntry(type, raw);
      if (decoded) {
        parts.push(decoded);
      }
      pos = end + 1;
    } else {
      if (pos + 4 > slice.length) {
        break;
      }
      const size = new DataView(
        slice.buffer,
        slice.byteOffset + pos,
        4,
      ).getUint32(0, false);
      pos += 4 + size;
    }
  }
  return parts.join('\n');
};

/**
 * Parses a plain-text dictionary: one `word<TAB>definition` (or
 * `word - definition`) per line, `#` lines are comments.
 */
export const parseTextDictionary = (text: string): Map<string, string> => {
  const entries = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const tab = line.indexOf('\t');
    const dash = tab < 0 ? line.indexOf(' - ') : -1;
    const separator = tab >= 0 ? tab : dash;
    if (separator <= 0) {
      continue;
    }
    const word = line.slice(0, separator).trim();
    const definition = line.slice(separator + (tab >= 0 ? 1 : 3)).trim();
    if (word && definition) {
      entries.set(normalizeDictionaryWord(word), definition);
    }
  }
  return entries;
};

/** Lowercases and trims surrounding punctuation/quotes for matching. */
export const normalizeDictionaryWord = (word: string): string =>
  word
    .trim()
    .toLowerCase()
    .replace(/^[¿¡"'“”‘’()[\]{}«».,;:!?]+/, '')
    .replace(/[¿¡"'“”‘’()[\]{}«».,;:!?]+$/, '')
    .replace(/\s+/g, ' ');
