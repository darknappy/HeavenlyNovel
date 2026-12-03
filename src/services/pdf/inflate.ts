/**
 * Small DEFLATE/zlib decoder used by the PDF importer.
 *
 * React Native has no bundled zlib and pulling a dependency for two functions
 * is unnecessary: PDF content streams are almost always plain zlib streams.
 * This follows the canonical `puff.c` approach (fixed + dynamic Huffman
 * blocks, stored blocks) and only decodes; it never compresses.
 */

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
        throw new Error('Fin del flujo comprimido');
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

    throw new Error('Código Huffman inválido');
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
      throw new Error('Distancia de compresión inválida');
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
        throw new Error('Repetición sin longitud previa');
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

export const inflateRaw = (data: Uint8Array): Uint8Array => {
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
        throw new Error('Bloque almacenado inválido');
      }
      for (let i = 0; i < length; i++) {
        sink.push(reader.bits(8));
      }
      continue;
    }

    if (type === 3) {
      throw new Error('Tipo de bloque reservado');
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
        throw new Error('Longitud de compresión inválida');
      }
      const length =
        LENGTH_BASE[lengthIndex] + reader.bits(LENGTH_EXTRA[lengthIndex]);
      const distanceSymbol = distanceCode.decode(reader);
      if (distanceSymbol >= DIST_BASE.length) {
        throw new Error('Distancia de compresión inválida');
      }
      const distance =
        DIST_BASE[distanceSymbol] + reader.bits(DIST_EXTRA[distanceSymbol]);
      sink.copy(distance, length);
    }
  }

  return sink.result();
};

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
