import {
  htmlToTextBlocks,
  parseFb2Xml,
  parseFilenameMetadata,
  parseHtmlDocument,
  parseRtf,
} from '../parseDocument';

describe('parseFb2Xml', () => {
  it('reads nested sections with direct paragraphs only', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
<description><title-info><book-title>Manual de nubes</book-title><author><first-name>Ana</first-name><last-name>Paz</last-name></author></title-info></description>
<body><section><title><p>Parte uno</p></title><p>Introducción.</p>
<section><title><p>Capítulo 1</p></title><p>Texto del capítulo.</p></section>
</section></body></FictionBook>`;

    const book = parseFb2Xml(xml);

    expect(book.title).toBe('Manual de nubes');
    expect(book.author).toBe('Ana Paz');
    expect(book.text).toContain('## Parte uno');
    expect(book.text).toContain('## Capítulo 1');
    expect(book.text).toContain('Texto del capítulo.');
    // The nested chapter paragraph must not be duplicated by its parent.
    expect(book.text.split('Texto del capítulo.')).toHaveLength(2);
  });
});

describe('parseRtf', () => {
  it('reads paragraphs, title, author, unicode and hex escapes', () => {
    const rtf =
      "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0\\fs24 {\\info{\\title Mi RTF}{\\author Luis}} \\par Primera l\\'ednea con \\u191?signo. \\par Segunda l\\'ednea.\\par}";

    const book = parseRtf(rtf);

    expect(book.title).toBe('Mi RTF');
    expect(book.author).toBe('Luis');
    expect(book.text).toContain('Primera línea');
    expect(book.text).toContain('¿signo.');
    expect(book.text).toContain('Segunda línea.');
    expect(book.text).not.toContain('Arial');
  });
});

describe('parseFilenameMetadata', () => {
  it('extracts series, title and author Calibre-style', () => {
    expect(
      parseFilenameMetadata(
        '(Saga del Valle #3) El valle perdido - M. K. Rowan.epub',
      ),
    ).toEqual({
      title: 'El valle perdido',
      author: 'M. K. Rowan',
      series: 'Saga del Valle #3',
    });
    expect(parseFilenameMetadata('Plain Title.txt')).toEqual({
      title: 'Plain Title',
      author: undefined,
      series: undefined,
    });
  });
});

describe('parseHtmlDocument', () => {
  it('reads the title tag and body blocks', () => {
    const book = parseHtmlDocument(
      '<html><head><title>Mi página</title></head><body><h1>Capítulo 1</h1><p>Texto de la página con contenido suficiente.</p></body></html>',
    );
    expect(book.title).toBe('Mi página');
    expect(book.text).toContain('## Capítulo 1');
    expect(book.text).toContain('Texto de la página');
  });
});

describe('htmlToTextBlocks', () => {
  it('flattens headings and nested blocks without duplicates', () => {
    const html = `<html><body><h1>Capítulo 1</h1><div><p>Primer <em>párrafo</em> con texto.</p><p>Segundo párrafo.</p></div><ul><li>Un ítem</li></ul></body></html>`;

    const text = htmlToTextBlocks(html);

    expect(text).toContain('## Capítulo 1');
    expect(text).toContain('Primer párrafo con texto.');
    expect(text).toContain('Segundo párrafo.');
    expect(text).toContain('Un ítem');
  });
});
