import {
  htmlToTextBlocks,
  parseDocxXml,
  parseDocxXmlAsync,
  parseFb2Xml,
  parseFilenameMetadata,
  parseHtmlDocument,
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

    const book = parseDocxXml(documentXml, coreXml, {
      rId5: 'media/image1.png',
    });

    expect(book.title).toBe('Mi novela');
    expect(book.author).toBe('Ana');
    expect(book.text).toContain('## Capítulo 1');
    expect(book.text).toContain('Había & una vez…');
    expect(book.text).toContain('Segundo párrafo con texto partido.');
  });

  it('emits an image marker for drawing blips', () => {
    const documentXml = `<w:document><w:body><w:p><w:r><w:t>Antes</w:t></w:r></w:p><w:p><w:r><w:drawing><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></w:drawing></w:r></w:p><w:p><w:r><w:t>Después</w:t></w:r></w:p></w:body></w:document>`;

    const book = parseDocxXml(documentXml, undefined, {
      rId5: 'media/image1.png',
    });

    expect(book.text).toContain('[[IMAGE:media/image1.png]]');
    expect(book.text).toContain('Antes');
    expect(book.text).toContain('Después');
  });

  it('async variant yields the same book as the sync parser', async () => {
    const paragraphs = Array.from(
      { length: 1200 },
      (_, index) =>
        `<w:p><w:r><w:t>Párrafo ${index} con texto.</w:t></w:r></w:p>`,
    ).join('');
    const documentXml = `<w:document><w:body>${paragraphs}</w:body></w:document>`;

    await expect(parseDocxXmlAsync(documentXml)).resolves.toEqual(
      parseDocxXml(documentXml),
    );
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

  it('emits an image marker for picture paragraphs', () => {
    const contentXml = `<office:document-content xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"><office:body><office:text><text:p>Antes</text:p><text:p><draw:frame><draw:image xlink:href="Pictures/img1.png"/></draw:frame></text:p><text:p>Después</text:p></office:text></office:body></office:document-content>`;

    const book = parseOdtXml(contentXml);

    expect(book.text).toContain('[[IMAGE:Pictures/img1.png]]');
    expect(book.text).toContain('Antes');
    expect(book.text).toContain('Después');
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
