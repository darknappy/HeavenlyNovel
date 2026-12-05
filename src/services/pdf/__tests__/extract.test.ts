import { deflateSync } from 'zlib';

import { extractPdfBook } from '../extract';
import { inflateZlib } from '../inflate';

const encode = (value: string) => new Uint8Array(Buffer.from(value, 'latin1'));

const concatBytes = (parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};

const streamObject = (
  number: number,
  dictionary: string,
  data: Uint8Array,
): Uint8Array[] => [
  encode(
    `${number} 0 obj << ${dictionary} /Length ${data.length} >>\nstream\n`,
  ),
  data,
  encode('\nendstream\nendobj\n'),
];

const buildPdf = (parts: Uint8Array[][]): Uint8Array =>
  concatBytes([encode('%PDF-1.4\n'), ...parts.flat(), encode('%%EOF')]);

const toPdf = (stream: Uint8Array, title = 'Mi Novela') => {
  const head = encode(
    `%PDF-1.4\n1 0 obj << /Title (${title}) /Author (Autora) >> endobj\n` +
      `2 0 obj << /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`,
  );
  const tail = encode('\nendstream\nendobj\n%%EOF');
  const pdf = new Uint8Array(head.length + stream.length + tail.length);
  pdf.set(head, 0);
  pdf.set(stream, head.length);
  pdf.set(tail, head.length + stream.length);
  return pdf;
};

describe('inflateZlib', () => {
  it('decodes a zlib stream', () => {
    const text = 'Heavenly Novel cultivates Qi while reading. '.repeat(40);
    const compressed = new Uint8Array(deflateSync(Buffer.from(text)));

    const result = inflateZlib(compressed);

    expect(result).toBeDefined();
    expect(Buffer.from(result!).toString('utf8')).toBe(text);
  });

  it('returns undefined for invalid data', () => {
    expect(inflateZlib(new Uint8Array([1, 2, 3, 4]))).toBeUndefined();
  });
});

describe('extractPdfBook', () => {
  it('reads metadata and text from a compressed PDF stream', () => {
    const content =
      'BT /F1 12 Tf 72 712 Td (Primera linea de la novela) Tj ' +
      '0 -20 Td (Segunda linea con mas texto) Tj ET\n' +
      'BT /F1 12 Tf 72 650 Td (Un parrafo final para el capitulo) Tj ET';
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(content))));

    const book = extractPdfBook(pdf);

    expect(book.title).toBe('Mi Novela');
    expect(book.author).toBe('Autora');
    expect(book.chapters[0]?.name).toBe('Parte 1');
    expect(book.chapters[0]?.text).toContain('Primera linea de la novela');
    expect(book.chapters[0]?.text).toContain('Un parrafo final');
  });

  it('reads text from a page tree with indirect content streams', () => {
    const content = [
      'BT /F1 12 Tf 72 712 Td (Primera linea de la novela) Tj',
      '0 -20 Td (Segunda linea con texto suficiente para el capitulo) Tj ET',
    ].join('\n');
    const pdf = buildPdf([
      [encode('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n')],
      [encode('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n')],
      [
        encode(
          '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
            '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj\n',
        ),
      ],
      streamObject(
        4,
        '/Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(content))),
      ),
      [
        encode(
          '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
        ),
      ],
    ]);

    const book = extractPdfBook(pdf);

    expect(book.pages).toBe(1);
    expect(book.chapters[0]?.text).toContain('Primera linea de la novela');
    expect(book.chapters[0]?.text).toContain('Segunda linea con texto');
  });

  it('decodes hex strings through the font ToUnicode map', () => {
    const glyphs: Record<string, string> = {
      H: '0010',
      o: '0011',
      l: '0012',
      a: '0013',
      ' ': '0014',
      m: '0015',
      u: '0016',
      n: '0017',
      d: '0018',
    };
    const cmap = [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CMapName /Test-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange',
      '9 beginbfchar',
      '<0010> <0048>',
      '<0011> <006F>',
      '<0012> <006C>',
      '<0013> <0061>',
      '<0014> <0020>',
      '<0015> <006D>',
      '<0016> <0075>',
      '<0017> <006E>',
      '<0018> <0064>',
      'endbfchar',
      'endcmap',
      'CMapName currentdict /CMap defineresource pop',
      'end',
      'end',
    ].join('\n');
    const phrase = 'Hola mundo '.repeat(8).trim();
    const hex = [...phrase].map(char => glyphs[char]).join('');
    const content = `BT /F1 12 Tf 72 712 Td <${hex}> Tj ET`;
    const pdf = buildPdf([
      [encode('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n')],
      [encode('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n')],
      [
        encode(
          '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
            '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj\n',
        ),
      ],
      streamObject(
        4,
        '/Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(content))),
      ),
      [
        encode(
          '5 0 obj << /Type /Font /Subtype /Type0 /BaseFont /TestFont ' +
            '/Encoding /Identity-H /ToUnicode 6 0 R >> endobj\n',
        ),
      ],
      streamObject(6, '', encode(cmap)),
    ]);

    const book = extractPdfBook(pdf);

    expect(book.chapters[0]?.text).toContain('Hola mundo Hola mundo');
  });

  it('returns no chapters for a PDF without readable text', () => {
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(''))));

    expect(extractPdfBook(pdf).chapters).toHaveLength(0);
  });
});
