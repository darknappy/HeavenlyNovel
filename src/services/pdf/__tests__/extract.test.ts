import { deflateSync } from 'zlib';

import { extractPdfBook, removeRepeatedPageFurniture } from '../extract';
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

describe('removeRepeatedPageFurniture', () => {
  it('strips running heads and page numbers repeated across pages', () => {
    const pages = [1, 2, 3, 4, 5].map(page =>
      [
        'Traducido por Ana Pérez',
        `Texto del capítulo, página de contenido ${page}.`,
        'Segundo párrafo del capítulo con más texto aquí.',
        `Página ${page}`,
      ].join('\n'),
    );

    const cleaned = removeRepeatedPageFurniture(pages);

    for (const pageText of cleaned) {
      expect(pageText).not.toContain('Traducido por');
      expect(pageText).not.toMatch(/Página \d+$/m);
      expect(pageText).toContain('Texto del capítulo');
      expect(pageText).toContain('Segundo párrafo');
    }
  });

  it('keeps edge lines that are not repeated', () => {
    const pages = [
      'Capítulo uno\nTexto primero.',
      'Capítulo dos\nTexto segundo.',
      'Capítulo tres\nTexto tercero.',
    ];

    expect(removeRepeatedPageFurniture(pages)).toEqual(pages);
  });

  it('strips standalone page numbers even on few pages', () => {
    const pages = ['Texto uno.\n12', 'Texto dos.\n13'];
    expect(removeRepeatedPageFurniture(pages)).toEqual([
      'Texto uno.',
      'Texto dos.',
    ]);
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
    expect(book.chapters[0]?.name).toBe('Part 1');
    expect(book.chapters[0]?.text).toContain('Primera linea de la novela');
    expect(book.chapters[0]?.text).toContain('Un parrafo final');
  });

  it('inserts spaces where text fragments are positioned apart', () => {
    const content =
      'BT /F1 12 Tf 1 0 0 1 72 712 Tm (Hola) Tj ' +
      '1 0 0 1 170 712 Tm (mundo) Tj ' +
      '1 0 0 1 300 712 Tm (con texto suficiente para formar un capitulo completo) Tj ET';
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(content))));

    const book = extractPdfBook(pdf);

    expect(book.chapters[0]?.text).toContain('Hola mundo con texto');
  });

  it('keeps a paragraph break between separate text blocks', () => {
    const content =
      'BT /F1 12 Tf 72 712 Td (Primera linea de la novela) Tj ' +
      '0 -20 Td (Segunda linea con mas texto) Tj ET\n' +
      'BT /F1 12 Tf 72 650 Td (Un parrafo final para el capitulo) Tj ET';
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(content))));

    const book = extractPdfBook(pdf);

    expect(book.chapters[0]?.text).toContain(
      'Segunda linea con mas texto\n\nUn parrafo final',
    );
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

  it('marks paragraph breaks from larger vertical gaps', () => {
    const content = [
      'BT /F1 12 Tf 72 712 Td (Primera linea del parrafo que continua) Tj',
      '0 -14 Td (en la siguiente linea del mismo parrafo) Tj',
      '0 -40 Td (Segundo parrafo empieza aqui con mas texto) Tj ET',
    ].join('\n');
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(content))));

    const book = extractPdfBook(pdf);

    expect(book.chapters[0]?.text).toMatch(
      /Primera linea del parrafo que continua\s+en la siguiente linea del mismo parrafo/,
    );
    expect(book.chapters[0]?.text).toContain(
      '\n\nSegundo parrafo empieza aqui',
    );
  });

  it('detects chapters from heading lines', () => {
    const body =
      'Este es el cuerpo del capitulo con texto suficiente para leer un buen rato en el lector de la aplicacion movil.';
    const content = [
      'BT /F1 12 Tf 72 712 Td (Capítulo 1: El viaje) Tj',
      `0 -14 Td (${body}) Tj`,
      `0 -35 Td (Capítulo 2: La vuelta) Tj`,
      `0 -14 Td (${body}) Tj ET`,
    ].join('\n');
    const pdf = toPdf(
      new Uint8Array(deflateSync(Buffer.from(content, 'latin1'))),
    );

    const book = extractPdfBook(pdf);

    expect(book.chapters.map(chapter => chapter.name)).toEqual([
      'Capítulo 1: El viaje',
      'Capítulo 2: La vuelta',
    ]);
    expect(book.chapters[0].text).toContain('cuerpo del capitulo');
    expect(book.chapters[1].text).not.toContain('Capítulo 1');
  });

  it('uses the PDF outline as chapters', () => {
    const pageText = (seed: string) =>
      `BT /F1 12 Tf 72 712 Td (${seed} con texto suficiente para formar un capitulo completo y legible) Tj ET`;
    const pdf = buildPdf([
      [
        encode(
          '1 0 obj << /Type /Catalog /Pages 2 0 R /Outlines 7 0 R >> endobj\n',
        ),
      ],
      [
        encode(
          '2 0 obj << /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >> endobj\n',
        ),
      ],
      [
        encode(
          '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
            '/Resources << /Font << /F1 10 0 R >> >> /Contents 4 0 R >> endobj\n',
        ),
      ],
      streamObject(
        4,
        '/Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(pageText('Primera pagina')))),
      ),
      [
        encode(
          '5 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
            '/Resources << /Font << /F1 10 0 R >> >> /Contents 6 0 R >> endobj\n',
        ),
      ],
      streamObject(
        6,
        '/Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(pageText('Segunda pagina')))),
      ),
      [
        encode(
          '7 0 obj << /Type /Outlines /First 8 0 R /Last 9 0 R /Count 2 >> endobj\n',
        ),
      ],
      [
        encode(
          '8 0 obj << /Title (Capitulo uno) /Parent 7 0 R /Next 9 0 R ' +
            '/Dest [3 0 R /XYZ 0 792 0] >> endobj\n',
        ),
      ],
      [
        encode(
          '9 0 obj << /Title (Capitulo dos) /Parent 7 0 R /Prev 8 0 R ' +
            '/Dest [5 0 R /XYZ 0 792 0] >> endobj\n',
        ),
      ],
      [
        encode(
          '10 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
        ),
      ],
    ]);

    const book = extractPdfBook(pdf);

    expect(book.chapters.map(chapter => chapter.name)).toEqual([
      'Capitulo uno',
      'Capitulo dos',
    ]);
    expect(book.chapters[0].text).toContain('Primera pagina');
    expect(book.chapters[1].text).toContain('Segunda pagina');
  });

  it('extracts a JPEG cover image from the first page', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const content =
      'BT /F1 12 Tf 72 712 Td (Texto del libro con contenido suficiente para un capitulo) Tj ET';
    const pdf = buildPdf([
      [encode('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n')],
      [encode('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n')],
      [
        encode(
          '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
            '/Resources << /Font << /F1 10 0 R >> /XObject << /Im1 7 0 R >> >> ' +
            '/Contents 4 0 R >> endobj\n',
        ),
      ],
      streamObject(
        4,
        '/Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(content))),
      ),
      streamObject(
        7,
        '/Type /XObject /Subtype /Image /Width 800 /Height 1200 ' +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
        jpeg,
      ),
      [
        encode(
          '10 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
        ),
      ],
    ]);

    const book = extractPdfBook(pdf);

    expect(book.cover?.extension).toBe('jpg');
    expect(Array.from(book.cover?.bytes ?? [])).toEqual(Array.from(jpeg));
    expect(book.pageImages?.[0]).toHaveLength(1);
    expect(book.pageImages?.[0][0].extension).toBe('jpg');
    // Without an outline the fallback chapter still carries its page range,
    // which is what makes the importer embed the page image.
    expect(book.chapters[0]).toMatchObject({ pageStart: 0, pageEnd: 1 });
  });

  it('re-encodes a raw Flate cover image as PNG', () => {
    const width = 400;
    const height = 300;
    const raw = new Uint8Array(width * height * 3);
    for (let i = 0; i < raw.length; i++) {
      raw[i] = i % 251;
    }
    const content =
      'BT /F1 12 Tf 72 712 Td (Texto del libro con contenido suficiente para un capitulo) Tj ET';
    const pdf = buildPdf([
      [encode('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n')],
      [encode('2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n')],
      [
        encode(
          '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
            '/Resources << /Font << /F1 10 0 R >> /XObject << /Im1 7 0 R >> >> ' +
            '/Contents 4 0 R >> endobj\n',
        ),
      ],
      streamObject(
        4,
        '/Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(content))),
      ),
      streamObject(
        7,
        `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
          '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',
        new Uint8Array(deflateSync(Buffer.from(raw))),
      ),
      [
        encode(
          '10 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
        ),
      ],
    ]);

    const book = extractPdfBook(pdf);

    expect(book.cover?.extension).toBe('png');
    expect(Array.from(book.cover?.bytes.subarray(0, 4) ?? [])).toEqual([
      137, 80, 78, 71,
    ]);
  });

  it('returns no chapters for a PDF without readable text', () => {
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(''))));

    expect(extractPdfBook(pdf).chapters).toHaveLength(0);
  });
});
