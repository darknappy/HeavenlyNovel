import { deflateSync } from 'zlib';

import { extractPdfBook } from '../extract';
import { inflateZlib } from '../inflate';

const encode = (value: string) => new Uint8Array(Buffer.from(value, 'latin1'));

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

  it('returns no chapters for a PDF without readable text', () => {
    const pdf = toPdf(new Uint8Array(deflateSync(Buffer.from(''))));

    expect(extractPdfBook(pdf).chapters).toHaveLength(0);
  });
});
