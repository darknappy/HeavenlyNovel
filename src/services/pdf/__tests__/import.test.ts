import { deflateSync } from 'zlib';

import NativeFile from '@modules/native-file';
import {
  insertLocalHtmlChapter,
  insertLocalNovel,
} from '@services/local/insert';

import { bytesToBase64, decodeBase64ToBytes, importPdf } from '../import';

const mockReadFileBase64 = jest.fn();
const mockExtractPdfText = jest.fn();
const mockFileSize = jest.fn();

jest.mock('@modules/native-file', () => ({
  __esModule: true,
  default: {
    ExternalCachesDirectoryPath: '/cache',
    copyFile: jest.fn().mockResolvedValue(undefined),
    readFileBase64: (...args: unknown[]) => mockReadFileBase64(...args),
    fileSize: (...args: unknown[]) => mockFileSize(...args),
    extractPdfText: (...args: unknown[]) => mockExtractPdfText(...args),
    exists: jest.fn().mockResolvedValue(true),
    unlink: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@services/local/insert', () => ({
  insertLocalNovel: jest.fn().mockResolvedValue(42),
  insertLocalHtmlChapter: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));

jest.mock('@i18n/translations', () => ({
  getString: (key: string) => key,
}));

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

const textPdf = () => {
  const content =
    'BT /F1 12 Tf 72 712 Td (Primera linea de la novela con texto) Tj ' +
    '0 -20 Td (Segunda linea con mas texto del capitulo) Tj ET';
  return toPdf(new Uint8Array(deflateSync(Buffer.from(content))));
};

const setMeta = jest.fn();

describe('decodeBase64ToBytes', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    'round-trips %i bytes including padding cases',
    length => {
      const bytes = new Uint8Array(
        Array.from({ length }, (_, i) => (i * 37 + length * 11) % 256),
      );
      const base64 = Buffer.from(bytes).toString('base64');

      expect(decodeBase64ToBytes(base64)).toEqual(bytes);
    },
  );

  it('round-trips every byte value', () => {
    const bytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) bytes[i] = i;

    expect(decodeBase64ToBytes(Buffer.from(bytes).toString('base64'))).toEqual(
      bytes,
    );
  });

  it('encodes more than one chunk without mid-stream padding', () => {
    const bytes = new Uint8Array(100_000);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = (i * 37 + 11) % 256;
    }

    const encoded = bytesToBase64(bytes);

    // Android's Base64 decoder rejects padding anywhere but the very end.
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(new Uint8Array(Buffer.from(encoded, 'base64'))).toEqual(bytes);
  });
});

describe('importPdf', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (NativeFile.copyFile as jest.Mock).mockResolvedValue(undefined);
    (NativeFile.exists as jest.Mock).mockResolvedValue(true);
    (NativeFile.unlink as jest.Mock).mockResolvedValue(undefined);
    mockExtractPdfText.mockRejectedValue(new Error('native unavailable'));
    mockFileSize.mockResolvedValue(1024);
    (insertLocalNovel as jest.Mock).mockResolvedValue(42);
    (insertLocalHtmlChapter as jest.Mock).mockResolvedValue(undefined);
    setMeta.mockReset();
  });

  it('imports the copied cache file read through readFileBase64', async () => {
    mockReadFileBase64.mockResolvedValue(
      Buffer.from(textPdf()).toString('base64'),
    );

    await importPdf(
      { uri: 'file:///books/mi-novela.pdf', filename: 'mi-novela.pdf' },
      setMeta,
    );

    expect(NativeFile.copyFile).toHaveBeenCalledWith(
      'file:///books/mi-novela.pdf',
      expect.stringMatching(/^\/cache\/import-\d+\.pdf$/),
    );
    expect(mockReadFileBase64).toHaveBeenCalledWith(
      expect.stringMatching(/^\/cache\/import-\d+\.pdf$/),
    );
    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Mi Novela',
      'file:///books/mi-novela.pdf',
      undefined,
      'Autora',
      undefined,
      undefined,
      undefined,
    );
    expect(insertLocalHtmlChapter).toHaveBeenCalledWith(
      42,
      0,
      'pdfImport.partName',
      expect.stringContaining('Primera linea de la novela'),
    );
    expect(NativeFile.unlink).toHaveBeenCalled();
  });

  it('falls back to the native extractor when the JS one finds no text', async () => {
    const emptyPdf = toPdf(new Uint8Array(deflateSync(Buffer.from(''))));
    mockReadFileBase64.mockResolvedValue(
      Buffer.from(emptyPdf).toString('base64'),
    );
    mockExtractPdfText.mockResolvedValue({
      title: 'Nativa',
      author: 'Autor nativo',
      pages: 3,
      chapters: [{ name: 'Capítulo 1', text: 'Texto nativo del capítulo' }],
    });

    await importPdf(
      { uri: 'file:///books/nativa.pdf', filename: 'nativa.pdf' },
      setMeta,
    );

    expect(mockExtractPdfText).toHaveBeenCalledWith(
      expect.stringMatching(/^\/cache\/import-\d+\.pdf$/),
    );
    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Nativa',
      'file:///books/nativa.pdf',
      undefined,
      'Autor nativo',
      undefined,
      undefined,
      undefined,
    );
    expect(insertLocalHtmlChapter).toHaveBeenCalledWith(
      42,
      0,
      'Capítulo 1',
      'Texto nativo del capítulo',
    );
  });

  it('uses the native extractor without reading the file into JS for large PDFs', async () => {
    mockFileSize.mockResolvedValue(64 * 1024 * 1024);
    mockExtractPdfText.mockResolvedValue({
      title: 'Grande',
      author: 'Autor nativo',
      pages: 900,
      chapters: [{ name: 'Capítulo 1', text: 'Texto nativo del capítulo' }],
    });

    await importPdf(
      { uri: 'file:///books/grande.pdf', filename: 'grande.pdf' },
      setMeta,
    );

    expect(mockReadFileBase64).not.toHaveBeenCalled();
    expect(insertLocalNovel).toHaveBeenCalledWith(
      'Grande',
      'file:///books/grande.pdf',
      undefined,
      'Autor nativo',
      undefined,
      undefined,
      undefined,
    );
    expect(insertLocalHtmlChapter).toHaveBeenCalledWith(
      42,
      0,
      'Capítulo 1',
      'Texto nativo del capítulo',
    );
  });

  it('cleans up the cache file when reading fails', async () => {
    mockReadFileBase64.mockRejectedValue(new Error('read failed'));

    await expect(
      importPdf(
        { uri: 'file:///books/roto.pdf', filename: 'roto.pdf' },
        setMeta,
      ),
    ).rejects.toThrow('read failed');

    expect(insertLocalNovel).not.toHaveBeenCalled();
    expect(NativeFile.unlink).toHaveBeenCalled();
  });
});
