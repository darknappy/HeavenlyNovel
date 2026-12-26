import {
  applyPdfPredictor,
  decodeAscii85,
  decodeAsciiHex,
  decodeLzw,
  decodeRunLength,
} from '../inflate';

const bytes = (values: number[]) => Uint8Array.from(values);
const text = (values: Uint8Array) => new TextDecoder().decode(values);

describe('pdf stream filters', () => {
  it('decodes ASCII85 with z shorthand and partial groups', () => {
    expect(text(decodeAscii85(new TextEncoder().encode('z')))).toBe(
      '\x00\x00\x00\x00',
    );
    // "Man " is the classic ASCII85 example (9jqo^).
    expect(text(decodeAscii85(new TextEncoder().encode('9jqo^')))).toBe('Man ');
    expect(text(decodeAscii85(new TextEncoder().encode('<~9j~>')))).toBe('M');
  });

  it('decodes ASCII hex', () => {
    expect(text(decodeAsciiHex(new TextEncoder().encode('48656c6c6f>')))).toBe(
      'Hello',
    );
    expect(decodeAsciiHex(new TextEncoder().encode('486'))).toEqual(
      bytes([0x48, 0x60]),
    );
  });

  it('decodes run length', () => {
    expect(decodeRunLength(bytes([2, 65, 66, 67, 254, 68, 128]))).toEqual(
      bytes([65, 66, 67, 68, 68, 68]),
    );
  });

  it('decodes a small LZW stream', () => {
    // Codes (9-bit): CLEAR, 'A', 'B', AB, EOD -> "ABAB"
    const bits: number[] = [];
    const push = (code: number, width: number) => {
      for (let i = width - 1; i >= 0; i--) {
        bits.push((code >> i) & 1);
      }
    };
    push(256, 9);
    push(65, 9);
    push(66, 9);
    push(258, 9);
    push(257, 9);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) {
        byte = (byte << 1) | (bits[i + j] ?? 0);
      }
      data.push(byte);
    }
    expect(text(decodeLzw(Uint8Array.from(data)) ?? new Uint8Array())).toBe(
      'ABAB',
    );
  });

  it('reverses PNG Up predictor rows', () => {
    // Two rows of 3 columns, predictor 12 (PNG Up): row1 stored raw diffs.
    const data = bytes([
      2,
      10,
      20,
      30, // row 0: filter Up with implicit zero row above
      2,
      1,
      1,
      1, // row 1: previous + 1 each
    ]);
    expect(applyPdfPredictor(data, { predictor: 12, columns: 3 })).toEqual(
      bytes([10, 20, 30, 11, 21, 31]),
    );
  });

  it('reverses PNG Sub predictor with bpp = colors', () => {
    const data = bytes([1, 10, 20, 30]); // one row, Sub filter, colors=1
    expect(applyPdfPredictor(data, { predictor: 11, columns: 3 })).toEqual(
      bytes([10, 30, 60]),
    );
  });

  it('reverses TIFF predictor 2 for 8-bit components', () => {
    expect(
      applyPdfPredictor(bytes([10, 20, 30]), {
        predictor: 2,
        columns: 3,
      }),
    ).toEqual(bytes([10, 30, 60]));
  });

  it('leaves predictor 1 data unchanged', () => {
    const data = bytes([1, 2, 3]);
    expect(applyPdfPredictor(data, { predictor: 1, columns: 3 })).toEqual(data);
  });
});
