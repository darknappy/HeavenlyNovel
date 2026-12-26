import { decompressPalmDoc, parseMobiBook } from '../mobi';

const encode = (value: string) => new Uint8Array(Buffer.from(value, 'utf8'));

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

const u16 = (value: number) =>
  new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
const u32 = (value: number) =>
  new Uint8Array([
    (value >>> 24) & 0xff,
    (value >> 16) & 0xff,
    (value >> 8) & 0xff,
    value & 0xff,
  ]);

const buildMobi = (html: string, encryption = 0) => {
  const record0 = new Uint8Array(256);
  record0.set(u16(1), 0); // compression: none
  record0.set(u32(Buffer.byteLength(html)), 4);
  record0.set(u16(1), 8); // one content record
  record0.set(u16(encryption), 12);
  record0.set(encode('MOBI'), 16);
  record0.set(u32(232), 20); // MOBI header length
  record0.set(u32(65001), 28); // UTF-8
  record0.set(u32(240), 84); // title offset
  record0.set(u32(8), 88); // title length ("Mi libro")
  record0.set(u32(0xffffffff), 108); // no first image
  record0.set(u32(240), 196); // full name offset
  record0.set(u32(8), 200);
  record0.set(encode('Mi libro'), 240);

  const header = new Uint8Array(78 + 16);
  header.set(encode('test-book'), 0);
  header.set(encode('BOOK'), 60);
  header.set(encode('MOBI'), 64);
  header.set(u16(2), 76);
  const record0Start = header.length;
  const record1Start = record0Start + record0.length;
  header.set(u32(record0Start), 78);
  header.set(u32(record1Start), 78 + 8);

  return concat([header, record0, encode(html)]);
};

describe('decompressPalmDoc', () => {
  it('decodes literal runs, literal bytes and space-prefixed bytes', () => {
    // 5 literal bytes, 'A', then 0xC1 = space + 'A'
    const compressed = new Uint8Array([5, ...encode('hello'), 0x41, 0xc1]);
    expect(Buffer.from(decompressPalmDoc(compressed)).toString()).toBe(
      'helloA A',
    );
  });

  it('decodes a back-reference copy', () => {
    // After "abc", copy distance 3 length 3 => encoded value ((3-1)<<2)|(3-3)=8
    const compressed = new Uint8Array([3, ...encode('abc'), 0x80, 0x08]);
    expect(Buffer.from(decompressPalmDoc(compressed)).toString()).toBe(
      'abcabc',
    );
  });
});

describe('parseMobiBook', () => {
  it('reads an uncompressed MOBI with title and HTML text', () => {
    const html = `<html><body><h1>Capítulo 1</h1><p>${'Había una vez un libro. '.repeat(
      4,
    )}</p></body></html>`;
    const book = parseMobiBook(buildMobi(html));

    expect(book.title).toBe('Mi libro');
    expect(book.text).toContain('## Capítulo 1');
    expect(book.text).toContain('Había una vez un libro.');
  });

  it('rejects encrypted books', () => {
    expect(() => parseMobiBook(buildMobi('<p>x</p>', 1))).toThrow(
      /protected|protegido/i,
    );
  });

  it('rejects non-MOBI files', () => {
    expect(() =>
      parseMobiBook(encode('not a book at all'.repeat(10))),
    ).toThrow();
  });
});
