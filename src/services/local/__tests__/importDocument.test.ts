import NativeFile from '@modules/native-file';
import {
  insertLocalHtmlChapter,
  insertLocalNovel,
} from '@services/local/insert';

import { importLocalDocument } from '../importDocument';

jest.mock('@services/local/insert', () => ({
  insertLocalNovel: jest.fn().mockResolvedValue(42),
  insertLocalHtmlChapter: jest.fn().mockResolvedValue(undefined),
}));

const text = `Capítulo 1

Había una vez una novela importada desde un archivo de texto plano con
contenido suficiente para formar un capítulo legible.

Segundo párrafo del capítulo con más texto aquí.`;

const setMeta = jest.fn();

describe('importLocalDocument TXT', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (insertLocalNovel as jest.Mock).mockResolvedValue(42);
    Object.assign(NativeFile, {
      readFileBase64: jest
        .fn()
        .mockResolvedValue(Buffer.from(text, 'utf8').toString('base64')),
      copyFile: jest.fn().mockResolvedValue(undefined),
      mkdir: jest.fn().mockResolvedValue(undefined),
      unlink: jest.fn().mockResolvedValue(undefined),
    });
    setMeta.mockReset();
  });

  it('imports a text document into the library by default', async () => {
    await importLocalDocument(
      { uri: 'file:///books/Mi novela.txt', filename: 'Mi novela.txt' },
      setMeta,
    );

    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Mi novela',
      'file:///books/Mi novela.txt',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    );
    expect(insertLocalHtmlChapter).toHaveBeenCalledWith(
      42,
      0,
      'Capítulo 1',
      expect.stringContaining('Había una vez una novela'),
    );
  });

  it('keeps an ephemeral document out of the library', async () => {
    await importLocalDocument(
      { uri: 'file:///books/Mi novela.txt', filename: 'Mi novela.txt' },
      setMeta,
      { ephemeral: true },
    );

    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Mi novela',
      'file:///books/Mi novela.txt',
      undefined,
      undefined,
      undefined,
      undefined,
      { inLibrary: false },
    );
  });

  it('rejects DOCX and ODT documents as unsupported', async () => {
    await expect(
      importLocalDocument(
        { uri: 'file:///books/mi-novela.docx', filename: 'mi-novela.docx' },
        setMeta,
      ),
    ).rejects.toThrow();
    await expect(
      importLocalDocument(
        { uri: 'file:///books/mi-novela.odt', filename: 'mi-novela.odt' },
        setMeta,
      ),
    ).rejects.toThrow();
    expect(insertLocalNovel).not.toHaveBeenCalled();
  });
});
