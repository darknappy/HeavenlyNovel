/**
 * Small DEFLATE/zlib decoder used by the PDF importer.
 *
 * React Native has no bundled zlib and pulling a dependency for two functions
 * is unnecessary: PDF content streams are almost always plain zlib streams.
 * This follows the canonical `puff.c` approach (fixed + dynamic Huffman
 * blocks, stored blocks) and only decodes; it never compresses.
 */

import { getString } from '@i18n/translations';

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5,
  5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11,
  11, 12, 12, 13, 13,
];
const CODE_LENGTH_ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

class BitReader {
  private position = 0;
  private buffer = 0;
  private count = 0;

  constructor(private readonly data: Uint8Array) {}

  bits(size: number): number {
    if (size === 0) {
      return 0;
    }
    while (this.count < size) {
      if (this.position >= this.data.length) {
        throw new Error(getString('pdfImport.corruptFile'));
      }
      this.buffer |= this.data[this.position++] << this.count;
      this.count += 8;
    }
    const value = this.buffer & ((1 << size) - 1);
    this.buffer >>>= size;
    this.count -= size;
    return value;
  }

  alignToByte(): void {
    this.buffer = 0;
    this.count = 0;
  }

  /** Bytes of input consumed so far, rounding a partial byte up. */
  bytePosition(): number {
    return this.position - (this.count >> 3);
  }
}

class Huffman {
  private readonly counts = new Uint16Array(16);
  private readonly symbols: Uint16Array;

  constructor(lengths: Uint8Array) {
    for (const length of lengths) {
      this.counts[length]++;
    }
    this.counts[0] = 0;

    const offsets = new Uint16Array(16);
    for (let length = 1; length < 15; length++) {
      offsets[length + 1] = offsets[length] + this.counts[length];
    }

    this.symbols = new Uint16Array(lengths.length);
    for (let symbol = 0; symbol < lengths.length; symbol++) {
      if (lengths[symbol]) {
        this.symbols[offsets[lengths[symbol]]++] = symbol;
      }
    }
  }

  decode(reader: BitReader): number {
    let code = 0;
    let first = 0;
    let index = 0;

    for (let length = 1; length <= 15; length++) {
      code |= reader.bits(1);
      const count = this.counts[length];
      if (code - first < count) {
        return this.symbols[index + code - first];
      }
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }

    throw new Error(getString('pdfImport.corruptFile'));
  }
}

class ByteSink {
  private buffer = new Uint8Array(65536);
  length = 0;

  private ensure(extra: number): void {
    const needed = this.length + extra;
    if (needed <= this.buffer.length) {
      return;
    }
    let capacity = this.buffer.length;
    while (capacity < needed) {
      capacity *= 2;
    }
    const next = new Uint8Array(capacity);
    next.set(this.buffer.subarray(0, this.length));
    this.buffer = next;
  }

  push(byte: number): void {
    this.ensure(1);
    this.buffer[this.length++] = byte;
  }

  copy(distance: number, length: number): void {
    if (distance > this.length) {
      throw new Error(getString('pdfImport.corruptFile'));
    }
    this.ensure(length);
    for (let i = 0; i < length; i++) {
      this.buffer[this.length] = this.buffer[this.length - distance];
      this.length++;
    }
  }

  result(): Uint8Array {
    return this.buffer.subarray(0, this.length);
  }
}

let fixedLiteral: Huffman | undefined;
let fixedDistance: Huffman | undefined;

const getFixedTables = (): [Huffman, Huffman] => {
  if (!fixedLiteral || !fixedDistance) {
    const literalLengths = new Uint8Array(288);
    literalLengths.fill(8, 0, 144);
    literalLengths.fill(9, 144, 256);
    literalLengths.fill(7, 256, 280);
    literalLengths.fill(8, 280, 288);
    fixedLiteral = new Huffman(literalLengths);
    fixedDistance = new Huffman(new Uint8Array(32).fill(5));
  }
  return [fixedLiteral, fixedDistance];
};

const readDynamicTables = (reader: BitReader): [Huffman, Huffman] => {
  const literalCount = reader.bits(5) + 257;
  const distanceCount = reader.bits(5) + 1;
  const codeLengthCount = reader.bits(4) + 4;

  const codeLengths = new Uint8Array(19);
  for (let i = 0; i < codeLengthCount; i++) {
    codeLengths[CODE_LENGTH_ORDER[i]] = reader.bits(3);
  }
  const codeLengthCode = new Huffman(codeLengths);

  const lengths = new Uint8Array(literalCount + distanceCount);
  let index = 0;
  while (index < lengths.length) {
    const symbol = codeLengthCode.decode(reader);
    if (symbol < 16) {
      lengths[index++] = symbol;
    } else if (symbol === 16) {
      if (index === 0) {
        throw new Error(getString('pdfImport.corruptFile'));
      }
      const previous = lengths[index - 1];
      const repeat = 3 + reader.bits(2);
      for (let i = 0; i < repeat && index < lengths.length; i++) {
        lengths[index++] = previous;
      }
    } else if (symbol === 17) {
      index += 3 + reader.bits(3);
    } else {
      index += 11 + reader.bits(7);
    }
  }

  return [
    new Huffman(lengths.subarray(0, literalCount)),
    new Huffman(lengths.subarray(literalCount)),
  ];
};

export const inflateRawWithConsumed = (
  data: Uint8Array,
): { bytes: Uint8Array; consumed: number } => {
  const reader = new BitReader(data);
  const sink = new ByteSink();
  let final = false;

  while (!final) {
    final = reader.bits(1) === 1;
    const type = reader.bits(2);

    if (type === 0) {
      reader.alignToByte();
      const length = reader.bits(16);
      const inverse = reader.bits(16);
      if ((length ^ 0xffff) !== inverse) {
        throw new Error(getString('pdfImport.corruptFile'));
      }
      for (let i = 0; i < length; i++) {
        sink.push(reader.bits(8));
      }
      continue;
    }

    if (type === 3) {
      throw new Error(getString('pdfImport.corruptFile'));
    }

    const [literalCode, distanceCode] =
      type === 1 ? getFixedTables() : readDynamicTables(reader);

    for (;;) {
      const symbol = literalCode.decode(reader);
      if (symbol < 256) {
        sink.push(symbol);
        continue;
      }
      if (symbol === 256) {
        break;
      }

      const lengthIndex = symbol - 257;
      if (lengthIndex >= LENGTH_BASE.length) {
        throw new Error(getString('pdfImport.corruptFile'));
      }
      const length =
        LENGTH_BASE[lengthIndex] + reader.bits(LENGTH_EXTRA[lengthIndex]);
      const distanceSymbol = distanceCode.decode(reader);
      if (distanceSymbol >= DIST_BASE.length) {
        throw new Error(getString('pdfImport.corruptFile'));
      }
      const distance =
        DIST_BASE[distanceSymbol] + reader.bits(DIST_EXTRA[distanceSymbol]);
      sink.copy(distance, length);
    }
  }

  return { bytes: sink.result(), consumed: reader.bytePosition() };
};

export const inflateRaw = (data: Uint8Array): Uint8Array =>
  inflateRawWithConsumed(data).bytes;

const isZlibHeader = (data: Uint8Array): boolean =>
  data.length >= 6 &&
  (data[0] & 0x0f) === 8 &&
  ((data[0] << 8) + data[1]) % 31 === 0;

export const inflateZlib = (data: Uint8Array): Uint8Array | undefined => {
  if (isZlibHeader(data)) {
    try {
      return inflateRaw(data.subarray(2));
    } catch {
      // Some producers write a zlib header but a raw DEFLATE payload.
    }
  }
  try {
    return inflateRaw(data);
  } catch {
    return undefined;
  }
};

/** Decodes an ASCII85 stream (PDF variant: `z` shorthand, optional `<~`/`~>`). */
export const decodeAscii85 = (data: Uint8Array): Uint8Array => {
  const out: number[] = [];
  let group: number[] = [];

  const flush = (partial: boolean) => {
    if (!group.length) {
      return;
    }
    const padded = partial
      ? [...group, ...Array.from({ length: 5 - group.length }, () => 117)]
      : group;
    const value = padded.reduce((acc, byte) => acc * 85 + (byte - 33), 0);
    const bytes = [
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    ];
    out.push(...(partial ? bytes.slice(0, group.length - 1) : bytes));
    group = [];
  };

  for (let i = 0; i < data.length; i++) {
    const byte = data[i];
    if (byte === 126 && data[i + 1] === 62) {
      break;
    }
    if (byte === 122 && !group.length) {
      out.push(0, 0, 0, 0);
      continue;
    }
    if (byte === 60 && data[i + 1] === 126) {
      i++;
      continue;
    }
    if (byte <= 32) {
      continue;
    }
    group.push(byte);
    if (group.length === 5) {
      flush(false);
    }
  }
  flush(true);
  return Uint8Array.from(out);
};

/** Decodes an ASCII hex stream (`>` ends the data, odd nibble is padded). */
export const decodeAsciiHex = (data: Uint8Array): Uint8Array => {
  const out: number[] = [];
  let high = -1;
  for (const byte of data) {
    if (byte === 62) {
      break;
    }
    const nibble =
      byte >= 48 && byte <= 57
        ? byte - 48
        : byte >= 65 && byte <= 70
        ? byte - 55
        : byte >= 97 && byte <= 102
        ? byte - 87
        : -1;
    if (nibble < 0) {
      continue;
    }
    if (high < 0) {
      high = nibble;
    } else {
      out.push((high << 4) | nibble);
      high = -1;
    }
  }
  if (high >= 0) {
    out.push(high << 4);
  }
  return Uint8Array.from(out);
};

/** Decodes a PDF RunLength stream. */
export const decodeRunLength = (data: Uint8Array): Uint8Array => {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const length = data[i++];
    if (length === 128) {
      break;
    }
    if (length < 128) {
      const count = length + 1;
      out.push(...data.subarray(i, i + count));
      i += count;
    } else {
      const byte = data[i++];
      for (let repeat = 0; repeat < 257 - length; repeat++) {
        out.push(byte);
      }
    }
  }
  return Uint8Array.from(out);
};

/** Decodes PDF LZW (early-change code width growth). */
export const decodeLzw = (
  data: Uint8Array,
  earlyChange = 1,
): Uint8Array | undefined => {
  const CLEAR = 256;
  const EOD = 257;
  let table: number[][] = [];
  let codeWidth = 9;
  let nextCode = 258;
  let previous: number[] | undefined;

  const reset = () => {
    table = Array.from({ length: 256 }, (_, i) => [i]);
    table.push([], []);
    codeWidth = 9;
    nextCode = 258;
    previous = undefined;
  };
  reset();

  const out: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;
  let pos = 0;
  const readCode = (): number | null => {
    while (bitCount < codeWidth && pos < data.length) {
      bitBuffer = (bitBuffer << 8) | data[pos++];
      bitCount += 8;
    }
    if (bitCount < codeWidth) {
      return null;
    }
    bitCount -= codeWidth;
    const code = (bitBuffer >> bitCount) & ((1 << codeWidth) - 1);
    bitBuffer &= (1 << bitCount) - 1;
    return code;
  };

  for (;;) {
    const code = readCode();
    if (code === null || code === EOD) {
      break;
    }
    if (code === CLEAR) {
      reset();
      continue;
    }
    let entry: number[];
    if (table[code]) {
      entry = table[code];
    } else if (code === nextCode && previous) {
      entry = [...previous, previous[0]];
    } else {
      return undefined;
    }
    out.push(...entry);
    if (previous) {
      table[nextCode++] = [...previous, entry[0]];
      const limit = earlyChange === 1 ? (1 << codeWidth) - 1 : 1 << codeWidth;
      if (nextCode > limit && codeWidth < 12) {
        codeWidth++;
      }
    }
    previous = entry;
  }
  return Uint8Array.from(out);
};

export interface PdfPredictorOptions {
  predictor: number;
  columns?: number;
  colors?: number;
  bitsPerComponent?: number;
}

/**
 * Undoes a PDF DecodeParms predictor after Flate/LZW decoding. Predictor 2
 * is TIFF horizontal differencing; 10+ is PNG row filters (the norm for
 * xref and object streams in modern PDFs). Only 8-bit components are
 * reconstructed; other depths are returned unchanged.
 */
export const applyPdfPredictor = (
  data: Uint8Array,
  options: PdfPredictorOptions,
): Uint8Array => {
  const { predictor } = options;
  if (predictor <= 1) {
    return data;
  }
  const columns = Math.max(1, options.columns ?? 1);
  const colors = Math.max(1, options.colors ?? 1);
  const bitsPerComponent = options.bitsPerComponent ?? 8;
  if (bitsPerComponent !== 8) {
    return data;
  }
  const rowSize = colors * columns;
  const bpp = colors;

  if (predictor === 2) {
    const out = Uint8Array.from(data);
    for (let rowStart = 0; rowStart < out.length; rowStart += rowSize) {
      for (
        let i = rowStart + bpp;
        i < Math.min(rowStart + rowSize, out.length);
        i++
      ) {
        out[i] = (out[i] + out[i - bpp]) & 0xff;
      }
    }
    return out;
  }

  if (predictor >= 10) {
    const stride = rowSize + 1;
    const rows = Math.floor(data.length / stride);
    const out = new Uint8Array(rows * rowSize);
    for (let row = 0; row < rows; row++) {
      const filter = data[row * stride];
      const srcStart = row * stride + 1;
      const dstStart = row * rowSize;
      const prevStart = dstStart - rowSize;
      for (let i = 0; i < rowSize; i++) {
        const left = i >= bpp ? out[dstStart + i - bpp] : 0;
        const up = row > 0 ? out[prevStart + i] : 0;
        const upLeft = row > 0 && i >= bpp ? out[prevStart + i - bpp] : 0;
        let value = data[srcStart + i];
        switch (filter) {
          case 1:
            value += left;
            break;
          case 2:
            value += up;
            break;
          case 3:
            value += Math.floor((left + up) / 2);
            break;
          case 4: {
            const p = left + up - upLeft;
            const pa = Math.abs(p - left);
            const pb = Math.abs(p - up);
            const pc = Math.abs(p - upLeft);
            value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
            break;
          }
          default:
            break;
        }
        out[dstStart + i] = value & 0xff;
      }
    }
    return out;
  }

  return data;
};
