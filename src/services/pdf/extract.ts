import { inflateZlib } from './inflate';

/**
 * Minimal PDF text extractor, ported from the reference Heavenly Novel app.
 *
 * It intentionally handles the common case only: text drawn with literal or
 * hex strings inside Flate/uncompressed content streams. PDFs that rely on
 * custom font maps (or scanned pages) produce little or no text, which the
 * import flow reports to the user instead of storing an empty book.
 */

export interface PdfChapter {
  name: string;
  text: string;
}

export interface PdfBook {
  title: string;
  author: string;
  pages: number;
  chapters: PdfChapter[];
}

const LATIN1_CHUNK = 0x8000;
const CHARS_PER_CHAPTER = 6000;
const MAX_PDF_BYTES = 96 * 1024 * 1024;

const latin1FromBytes = (bytes: Uint8Array): string => {
  let result = '';
  for (let i = 0; i < bytes.length; i += LATIN1_CHUNK) {
    const chunk = bytes.subarray(i, i + LATIN1_CHUNK);
    result += String.fromCharCode(...chunk);
  }
  return result;
};

const decodeBytes = (bytes: Uint8Array): string => {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let result = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      result += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return result;
  }
  return latin1FromBytes(bytes);
};

const decodeHex = (value: string): string => {
  const clean = value.replace(/[^0-9a-fA-F]/g, '');
  const bytes = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return decodeBytes(bytes);
};

const unescapeHtml = (value: string): string =>
  value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, digits: string) =>
      String.fromCodePoint(Number.parseInt(digits, hex ? 16 : 10) || 32),
    );

const decodeLiteral = (value: string): string =>
  unescapeHtml(value).replace(/\s+/g, ' ').trim();

const readLiteral = (
  source: string,
  start: number,
): { value: string; next: number } => {
  const bytes: number[] = [];
  let depth = 1;
  let index = start + 1;

  while (index < source.length && depth > 0) {
    const code = source.charCodeAt(index);

    if (code === 92) {
      const next = index + 1;
      if (next >= source.length) {
        index++;
        continue;
      }
      const escaped = source.charCodeAt(next);
      switch (escaped) {
        case 110:
          bytes.push(10);
          index += 2;
          break;
        case 114:
          bytes.push(13);
          index += 2;
          break;
        case 116:
          bytes.push(9);
          index += 2;
          break;
        case 98:
          bytes.push(8);
          index += 2;
          break;
        case 102:
          bytes.push(12);
          index += 2;
          break;
        case 40:
        case 41:
        case 92:
          bytes.push(escaped);
          index += 2;
          break;
        case 13:
          index += 2;
          if (source.charCodeAt(index) === 10) {
            index++;
          }
          break;
        case 10:
          index += 2;
          break;
        default:
          if (escaped >= 48 && escaped <= 55) {
            let octal = 0;
            let count = 0;
            while (
              count < 3 &&
              next + count < source.length &&
              source.charCodeAt(next + count) >= 48 &&
              source.charCodeAt(next + count) <= 55
            ) {
              octal = octal * 8 + (source.charCodeAt(next + count) - 48);
              count++;
            }
            bytes.push(octal & 0xff);
            index = next + count;
          } else {
            bytes.push(escaped);
            index += 2;
          }
          break;
      }
      continue;
    }

    if (code === 40) {
      depth++;
      bytes.push(40);
    } else if (code === 41) {
      depth--;
      if (depth > 0) {
        bytes.push(41);
      }
    } else {
      bytes.push(code & 0xff);
    }
    index++;
  }

  return { value: decodeBytes(new Uint8Array(bytes)), next: index };
};

const pdfString = (source: string, key: string): string => {
  const match = new RegExp(`/${key}\\s*\\(`).exec(source);
  if (!match) {
    return '';
  }
  const literal = readLiteral(source, match.index + match[0].length - 1);
  return literal.value.trim().slice(0, 300);
};

const xmpValue = (source: string, tag: string): string => {
  const match = new RegExp(
    `<dc:${tag}>[\\s\\S]*?<rdf:li[^>]*>([^<]{1,300})</rdf:li>`,
  ).exec(source);
  return match ? decodeLiteral(match[1]) : '';
};

const inflate = (bytes: Uint8Array): Uint8Array | undefined =>
  inflateZlib(bytes);

const flushLine = (lines: string[], current: string[]): void => {
  const text = current
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (text) {
    lines.push(text);
  }
  current.length = 0;
};

const tidy = (value: string): string => {
  let result = '';
  let previous = '\n';
  for (const char of value) {
    if (char === '\n') {
      if (previous !== '\n') {
        result += '\n';
      }
      previous = '\n';
    } else if (char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127) {
      if (!(char === ' ' && (previous === ' ' || previous === '\n'))) {
        result += char;
      }
      previous = char;
    }
  }
  return result.replace(/\n{3,}/g, '\n\n').trim();
};

const contentText = (content: string): string => {
  const lines: string[] = [];
  const current: string[] = [];
  let index = 0;

  while (index < content.length) {
    const char = content[index];

    if (char === '(') {
      const literal = readLiteral(content, index);
      current.push(literal.value);
      index = literal.next;
      continue;
    }

    if (char === '<' && content[index + 1] !== '<') {
      const end = content.indexOf('>', index);
      if (end < 0) {
        break;
      }
      current.push(decodeHex(content.slice(index + 1, end)));
      index = end + 1;
      continue;
    }

    if (
      content.startsWith('Td', index) ||
      content.startsWith('TD', index) ||
      content.startsWith('T*', index)
    ) {
      flushLine(lines, current);
      index += 2;
      continue;
    }

    if (char === "'" || char === '"') {
      flushLine(lines, current);
      index++;
      continue;
    }

    if (content.startsWith('TJ', index)) {
      if (current.length && current[current.length - 1] !== ' ') {
        current.push(' ');
      }
      index += 2;
      continue;
    }

    if (
      content.startsWith('Tj', index) ||
      content.startsWith('Tf', index) ||
      content.startsWith('Tc', index) ||
      content.startsWith('Tw', index)
    ) {
      index += 2;
      continue;
    }

    index++;
  }

  flushLine(lines, current);
  return tidy(lines.join('\n'));
};

export const chunkPdfText = (text: string): PdfChapter[] => {
  const trimmed = text.trim();
  const chapters: PdfChapter[] = [];
  if (trimmed.length < 50) {
    return chapters;
  }

  let part = 1;
  let start = 0;
  while (start < trimmed.length) {
    let end = Math.min(trimmed.length, start + CHARS_PER_CHAPTER);
    if (end < trimmed.length) {
      const paragraph = trimmed.lastIndexOf('\n\n', end);
      if (paragraph > start + 2000) {
        end = paragraph;
      }
    }
    const chunk = trimmed.slice(start, end).trim();
    if (chunk) {
      chapters.push({ name: `Parte ${part}`, text: chunk });
    }
    part++;
    start = end;
    while (start < trimmed.length && /\s/.test(trimmed[start])) {
      start++;
    }
  }
  return chapters;
};

export const extractPdfBook = (bytes: Uint8Array): PdfBook => {
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error('El PDF es demasiado grande para importarlo.');
  }

  const source = latin1FromBytes(bytes);
  const result: PdfBook = {
    title: pdfString(source, 'Title'),
    author: pdfString(source, 'Author'),
    pages: (source.match(/\/Type\s*\/Page\b/g) ?? []).length,
    chapters: [],
  };

  if (!result.title) {
    result.title = xmpValue(source, 'title');
  }
  if (!result.author) {
    result.author = xmpValue(source, 'creator');
  }

  const text: string[] = [];
  const streamPattern = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(source))) {
    const start = match.index + match[0].length;
    const end = source.indexOf('endstream', start);
    if (end < 0) {
      break;
    }
    const dictionary = source.slice(
      Math.max(0, match.index - 1500),
      match.index,
    );
    if (dictionary.includes('/Encrypt')) {
      continue;
    }

    let data: Uint8Array | undefined = bytes.subarray(start, end);
    if (dictionary.includes('FlateDecode')) {
      data = inflate(data);
      if (!data) {
        continue;
      }
    } else if (dictionary.includes('/Filter')) {
      continue;
    }

    const extracted = contentText(latin1FromBytes(data));
    if (extracted.trim()) {
      text.push(extracted.trim());
    }
  }

  result.chapters = chunkPdfText(text.join('\n\n'));
  return result;
};
