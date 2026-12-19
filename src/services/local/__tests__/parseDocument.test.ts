import {
  htmlToTextBlocks,
  parseDocxXml,
  parseFb2Xml,
  parseOdtXml,
  parseRtf,
} from '../parseDocument';

describe('parseDocxXml', () => {
  it('reads paragraphs, heading styles and core metadata', () => {
    const documentXml = `<?xml version="1.0"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Capítulo 1</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Había &amp; una vez…</w:t></w:r></w:p>
<w:p><w:r><w:t>Segundo párrafo con </w:t></w:r><w:r><w:t>texto partido.</w:t></w:r></w:p>
</w:body></w:document>`;
    const coreXml = `<?xml version="1.0"?>
<cp:coreProperties><dc:title>Mi novela</dc:title><dc:creator>Ana</dc:creator></cp:coreProperties>`;

    const book = parseDocxXml(documentXml, coreXml);

    expect(book.title).toBe('Mi novela');
    expect(book.author).toBe('Ana');
    expect(book.text).toContain('## Capítulo 1');
    expect(book.text).toContain('Había & una vez…');
    expect(book.text).toContain('Segundo párrafo con texto partido.');
  });
});

describe('parseOdtXml', () => {
  it('reads headings, paragraphs and metadata', () => {
    const contentXml = `<?xml version="1.0"?>
<office:document-content xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text>
<text:h text:outline-level="1">El despertar</text:h>
<text:p>Primera <text:span>línea</text:span> del libro.</text:p>
<text:p>Segunda<text:line-break/>parte.</text:p>
</office:text></office:body></office:document-content>`;
    const metaXml = `<office:document-meta><office:meta><dc:title>Libro ODT</dc:title><meta:initial-creator>Luis</meta:initial-creator></office:meta></office:document-meta>`;

    const book = parseOdtXml(contentXml, metaXml);

    expect(book.title).toBe('Libro ODT');
    expect(book.author).toBe('Luis');
    expect(book.text).toContain('## El despertar');
    expect(book.text).toContain('Primera línea del libro.');
    expect(book.text).toContain('Segunda parte.');
  });
});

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
