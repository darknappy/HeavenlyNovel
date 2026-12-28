import NativeFile from '@modules/native-file';
import NativeZipArchive from '@modules/native-zip-archive';
import {
  insertLocalNovel,
  insertLocalRichChapter,
} from '@services/local/insert';

import { importLocalDocument } from '../importDocument';

jest.mock('@services/local/insert', () => ({
  insertLocalNovel: jest.fn().mockResolvedValue(42),
  insertLocalHtmlChapter: jest.fn().mockResolvedValue(undefined),
  insertLocalRichChapter: jest.fn().mockResolvedValue(undefined),
  textToHtml: (text: string) =>
    text
      .split(/\n{2,}/)
      .filter(Boolean)
      .map(paragraph => `<p>${paragraph}</p>`)
      .join('\n'),
}));

const relsXml = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`;

const documentXml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Capítulo 1</w:t></w:r></w:p>
<w:p><w:r><w:t>Había una vez una novela importada desde un documento de Word con texto suficiente.</w:t></w:r></w:p>
<w:p><w:r><w:drawing><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></w:drawing></w:r></w:p>
</w:body></w:document>`;

const coreXml = `<?xml version="1.0"?>
<cp:coreProperties><dc:title>Mi novela</dc:title><dc:creator>Ana</dc:creator></cp:coreProperties>`;

const setMeta = jest.fn();

describe('importLocalDocument DOCX', () => {
  beforeEach(() => {
    (insertLocalNovel as jest.Mock).mockResolvedValue(42);
    jest.mocked(NativeFile.mkdir).mockResolvedValue(undefined);
    jest.mocked(NativeFile.copyFile).mockResolvedValue(undefined);
    jest.mocked(NativeFile.unlink).mockResolvedValue(undefined);
    jest.mocked(NativeZipArchive.closeArchive).mockResolvedValue(undefined);
    jest
      .mocked(NativeZipArchive.extractArchiveFile)
      .mockResolvedValue(undefined);
    setMeta.mockReset();
  });

  it('reads the document in place without extracting the whole archive', async () => {
    jest.mocked(NativeZipArchive.openArchive).mockResolvedValue(7);
    jest
      .mocked(NativeZipArchive.readArchiveFile)
      .mockImplementation(async (_handle, path) => {
        if (path === 'word/document.xml') return documentXml;
        if (path === 'word/_rels/document.xml.rels') return relsXml;
        if (path === 'docProps/core.xml') return coreXml;
        return '';
      });
    jest.mocked(NativeZipArchive.readArchiveDir).mockResolvedValue([
      {
        name: 'image1.png',
        path: 'word/media/image1.png',
        isDirectory: false,
      },
    ]);

    await importLocalDocument(
      { uri: 'file:///books/mi-novela.docx', filename: 'mi-novela.docx' },
      setMeta,
    );

    expect(NativeZipArchive.unzip).not.toHaveBeenCalled();
    expect(NativeZipArchive.closeArchive).toHaveBeenCalledWith(7);
    expect(NativeZipArchive.extractArchiveFile).toHaveBeenCalledWith(
      7,
      'word/media/image1.png',
      expect.stringMatching(/\/media\/image1\.png$/),
    );
    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Mi novela',
      'file:///books/mi-novela.docx',
      expect.stringMatching(/\/cover\.png$/),
      'Ana',
      undefined,
      undefined,
      undefined,
    );
    expect(insertLocalRichChapter).toHaveBeenCalledWith(
      42,
      0,
      expect.stringContaining('Capítulo 1'),
      expect.stringMatching(
        /<img src="file:\/\/[^"]*\/images\/image1\.png" \/>/,
      ),
    );
  });

  it('falls back to extracting the archive when it cannot be opened in place', async () => {
    jest
      .mocked(NativeZipArchive.openArchive)
      .mockRejectedValue(new Error('Not seekable'));
    jest.mocked(NativeZipArchive.unzip).mockResolvedValue(undefined);
    jest.mocked(NativeFile.readDir).mockResolvedValue([]);
    jest
      .mocked(NativeFile.readFile)
      .mockImplementation(async (path: string) => {
        if (path.endsWith('document.xml.rels')) return relsXml;
        if (path.endsWith('word/document.xml')) return documentXml;
        if (path.endsWith('docProps/core.xml')) return coreXml;
        return '';
      });

    await importLocalDocument(
      { uri: 'file:///books/mi-novela.docx', filename: 'mi-novela.docx' },
      setMeta,
    );

    expect(NativeZipArchive.unzip).toHaveBeenCalled();
    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Mi novela',
      'file:///books/mi-novela.docx',
      undefined,
      'Ana',
      undefined,
      undefined,
      undefined,
    );
  });
});
