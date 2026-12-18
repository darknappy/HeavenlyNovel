import { gzipSync } from 'zlib';

import {
  decompressDictzip,
  extractStarDictEntry,
  normalizeDictionaryWord,
  parseIdx,
  parseIfo,
  parseTextDictionary,
  type StarDictEntryRef,
} from '../stardict';

const encoder = new TextEncoder();

describe('stardict parsing', () => {
  it('parses .ifo fields', () => {
    const info = parseIfo(
      'StarDict dict ifo file\nversion=3.0.1\nbookname=Test Dict\nwordcount=2\nidxoffsetbits=32\nsametypesequence=m\n',
    );
    expect(info.bookname).toBe('Test Dict');
    expect(info.wordcount).toBe(2);
    expect(info.idxoffsetbits).toBe(32);
    expect(info.sametypesequence).toBe('m');
  });

  it('round-trips idx + dict with sametypesequence=m', () => {
    const definitions: [string, string][] = [
      ['hello', 'hola'],
      ['world', 'mundo'],
    ];
    const dictParts: Uint8Array[] = [];
    const refs = new Map<string, StarDictEntryRef>();
    let offset = 0;
    for (const [word, definition] of definitions) {
      const bytes = encoder.encode(definition);
      refs.set(word, { offset, size: bytes.length });
      dictParts.push(bytes);
      offset += bytes.length;
    }
    const dict = new Uint8Array(offset);
    let at = 0;
    for (const part of dictParts) {
      dict.set(part, at);
      at += part.length;
    }

    const idxBytes: number[] = [];
    for (const [word] of definitions) {
      const ref = refs.get(word)!;
      idxBytes.push(...encoder.encode(word), 0);
      const offsetBuffer = new ArrayBuffer(4);
      new DataView(offsetBuffer).setUint32(0, ref.offset, false);
      idxBytes.push(...new Uint8Array(offsetBuffer));
      const sizeBuffer = new ArrayBuffer(4);
      new DataView(sizeBuffer).setUint32(0, ref.size, false);
      idxBytes.push(...new Uint8Array(sizeBuffer));
    }
    const idx = new Uint8Array(idxBytes);

    const parsed = parseIdx(idx, 32);
    expect(parsed.get('hello')).toEqual(refs.get('hello'));
    expect(extractStarDictEntry(dict, parsed.get('hello')!, 'm')).toBe('hola');
    expect(extractStarDictEntry(dict, parsed.get('world')!, 'm')).toBe('mundo');
  });

  it('extracts typed fields when sametypesequence is empty', () => {
    const payload = encoder.encode('m');
    const text = encoder.encode('una definición');
    const dict = new Uint8Array(payload.length + text.length + 1);
    dict.set(payload, 0);
    dict.set(text, 1);
    dict[dict.length - 1] = 0;
    expect(
      extractStarDictEntry(dict, { offset: 0, size: dict.length }, ''),
    ).toBe('una definición');
  });

  it('supports 64-bit idx offsets', () => {
    const word = encoder.encode('hola');
    const idx = new Uint8Array(word.length + 1 + 8 + 4);
    idx.set(word, 0);
    const view = new DataView(idx.buffer);
    view.setBigUint64(word.length + 1, 300n, false);
    view.setUint32(word.length + 1 + 8, 4, false);
    expect(parseIdx(idx, 64).get('hola')).toEqual({ offset: 300, size: 4 });
  });

  it('parses tab and dash separated text dictionaries', () => {
    const entries = parseTextDictionary(
      '# comment\nhello\thola\nworld - mundo\n\nignored line\n',
    );
    expect(entries.get('hello')).toBe('hola');
    expect(entries.get('world')).toBe('mundo');
    expect(entries.size).toBe(2);
  });

  it('normalizes words for matching', () => {
    expect(normalizeDictionaryWord('  “Hello,”  ')).toBe('hello');
    expect(normalizeDictionaryWord('Hola   mundo')).toBe('hola mundo');
  });
});

describe('decompressDictzip', () => {
  const concat = (parts: Uint8Array[]): Uint8Array => {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  };

  it('inflates a single gzip member', () => {
    const plain = encoder.encode('hello world '.repeat(50));
    const gzipped = new Uint8Array(gzipSync(Buffer.from(plain)));

    expect(decompressDictzip(gzipped)).toEqual(plain);
  });

  it('inflates concatenated dictzip chunks', () => {
    const chunkA = encoder.encode('first chunk of the dictionary '.repeat(30));
    const chunkB = encoder.encode('second chunk with more text '.repeat(30));
    const dictzip = concat([
      new Uint8Array(gzipSync(Buffer.from(chunkA))),
      new Uint8Array(gzipSync(Buffer.from(chunkB))),
    ]);

    expect(decompressDictzip(dictzip)).toEqual(concat([chunkA, chunkB]));
  });

  it('rejects non-gzip data', () => {
    expect(() => decompressDictzip(encoder.encode('not gzip'))).toThrow();
  });
});
