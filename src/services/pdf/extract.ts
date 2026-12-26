import { getString } from '@i18n/translations';
import {
  EXPLICIT_HEADING,
  splitTextChapters,
  type LocalTextChapter,
} from '@services/local/textChapters';

import {
  applyPdfPredictor,
  decodeAscii85,
  decodeAsciiHex,
  decodeLzw,
  decodeRunLength,
  inflateZlib,
} from './inflate';

/**
 * Small PDF text extractor for the import flow.
 *
 * It is not a full PDF implementation: it reads the object table, walks the
 * page tree and decodes text-showing operators. Fonts are decoded through
 * their `/ToUnicode` CMap when present, which is what most modern generators
 * (browsers, Word, LaTeX) use instead of plain Latin-1 strings. Simple fonts
 * fall back to WinAnsi/Latin-1 plus `/Differences`.
 */

export type PdfChapter = LocalTextChapter & {
  /** Page range [start, end) this chapter was cut from, when known. */
  pageStart?: number;
  pageEnd?: number;
};

export interface PdfCoverImage {
  bytes: Uint8Array;
  extension: 'jpg' | 'png';
}

interface DecodedPdfImage extends PdfCoverImage {
  area: number;
  width: number;
  height: number;
}

export interface PdfBook {
  title: string;
  author: string;
  pages: number;
  chapters: PdfChapter[];
  cover?: PdfCoverImage;
  /** Text per page (after furniture removal), aligned with pageImages. */
  pageTexts?: string[];
  /** Decoded images per page, aligned with pageTexts. */
  pageImages?: PdfCoverImage[][];
}

/**
 * Removes repeated running heads/feet from extracted pages: lines that
 * appear at the top or bottom of most pages (translator name, running
 * title, page numbers with varying digits) are stripping artefacts that
 * pollute the imported text.
 */
export const removeRepeatedPageFurniture = (pages: string[]): string[] => {
  const normalize = (line: string): string =>
    line.trim().toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');

  const isPageNumberLine = (line: string): boolean =>
    /^[-–—\s]*(\d{1,4}|página\s*\d+|page\s*\d+|pag\.?\s*\d+)[-–—\s]*$/i.test(
      line.trim(),
    );

  const counts = new Map<string, number>();
  for (const page of pages) {
    const lines = page.split('\n');
    const nonEmpty = lines.filter(line => line.trim() !== '');
    const candidates = new Set<string>();
    if (nonEmpty.length) {
      candidates.add(normalize(nonEmpty[0]));
      candidates.add(normalize(nonEmpty[nonEmpty.length - 1]));
    }
    for (const candidate of candidates) {
      counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
    }
  }

  const threshold =
    pages.length >= 3 ? Math.max(2, Math.ceil(pages.length * 0.6)) : Infinity;
  const furniture = new Set(
    [...counts.entries()]
      .filter(([, count]) => count >= threshold)
      .map(([candidate]) => candidate),
  );

  const isFurniture = (line: string): boolean =>
    isPageNumberLine(line) || furniture.has(normalize(line));

  return pages.map(page => {
    const lines = page.split('\n');
    for (let i = 0; i < 2; i++) {
      const first = lines.findIndex(line => line.trim() !== '');
      if (first < 0 || !isFurniture(lines[first])) {
        break;
      }
      lines.splice(first, 1);
    }
    for (let i = 0; i < 2; i++) {
      let last = -1;
      for (let j = lines.length - 1; j >= 0; j--) {
        if (lines[j].trim() !== '') {
          last = j;
          break;
        }
      }
      if (last < 0 || !isFurniture(lines[last])) {
        break;
      }
      lines.splice(last, 1);
    }
    return lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  });
};

const LATIN1_CHUNK = 0x8000;
export const MAX_PDF_BYTES = 96 * 1024 * 1024;
const MAX_RANGE_CODES = 65_536;

const yieldToEventLoop = (): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, 0);
  });

const latin1FromBytes = (bytes: Uint8Array): string => {
  let result = '';
  for (let i = 0; i < bytes.length; i += LATIN1_CHUNK) {
    const chunk = bytes.subarray(i, i + LATIN1_CHUNK);
    result += String.fromCharCode(...chunk);
  }
  return result;
};

const utf8FromBytes = (bytes: Uint8Array): string => {
  let result = '';
  let index = 0;
  while (index < bytes.length) {
    const first = bytes[index++];
    if (first < 0x80) {
      result += String.fromCharCode(first);
      continue;
    }
    let needed = 0;
    let code = 0;
    if ((first & 0xe0) === 0xc0) {
      needed = 1;
      code = first & 0x1f;
    } else if ((first & 0xf0) === 0xe0) {
      needed = 2;
      code = first & 0x0f;
    } else if ((first & 0xf8) === 0xf0) {
      needed = 3;
      code = first & 0x07;
    } else {
      result += '\uFFFD';
      continue;
    }
    if (index + needed > bytes.length) {
      result += '\uFFFD';
      break;
    }
    let valid = true;
    for (let i = 0; i < needed; i++) {
      const next = bytes[index++];
      if ((next & 0xc0) !== 0x80) {
        valid = false;
        break;
      }
      code = (code << 6) | (next & 0x3f);
    }
    result += valid ? String.fromCodePoint(code) : '\uFFFD';
  }
  return result;
};

const decodeUtf16Be = (bytes: Uint8Array): string => {
  let result = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const unit = (bytes[i] << 8) | bytes[i + 1];
    if (unit >= 0xd800 && unit <= 0xdbff && i + 3 < bytes.length) {
      const low = (bytes[i + 2] << 8) | bytes[i + 3];
      if (low >= 0xdc00 && low <= 0xdfff) {
        result += String.fromCodePoint(
          0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00),
        );
        i += 2;
        continue;
      }
    }
    result += String.fromCharCode(unit);
  }
  return result;
};

const decodePdfText = (bytes: Uint8Array): string => {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16Be(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    let result = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      result += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
    }
    return result;
  }
  const utf8 = utf8FromBytes(bytes);
  return utf8.includes('\uFFFD') ? latin1FromBytes(bytes) : utf8;
};

const hexBytes = (value: string): Uint8Array => {
  const clean = value.replace(/[^0-9a-fA-F]/g, '');
  const bytes = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
};

type PdfName = { type: 'name'; value: string };
type PdfRef = { type: 'ref'; object: number };
type PdfString = { type: 'string'; bytes: Uint8Array };
type PdfDict = { type: 'dict'; entries: Map<string, PdfValue> };
type PdfValue =
  | number
  | boolean
  | null
  | PdfName
  | PdfRef
  | PdfString
  | PdfDict
  | PdfValue[];

type PdfToken =
  | { type: 'string'; bytes: Uint8Array }
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'keyword'; value: string }
  | { type: 'arrayStart' }
  | { type: 'arrayEnd' }
  | { type: 'dictStart' }
  | { type: 'dictEnd' };

const isWhitespace = (code: number): boolean =>
  code === 0 ||
  code === 9 ||
  code === 10 ||
  code === 12 ||
  code === 13 ||
  code === 32;

const isDelimiter = (code: number): boolean =>
  code === 40 ||
  code === 41 ||
  code === 60 ||
  code === 62 ||
  code === 91 ||
  code === 93 ||
  code === 123 ||
  code === 125 ||
  code === 47 ||
  code === 37;

class PdfLexer {
  index = 0;

  constructor(private readonly source: string) {}

  next(): PdfToken | undefined {
    const source = this.source;
    while (this.index < source.length) {
      const code = source.charCodeAt(this.index);
      if (isWhitespace(code)) {
        this.index++;
        continue;
      }
      if (code === 37) {
        const end = source.indexOf('\n', this.index);
        this.index = end < 0 ? source.length : end + 1;
        continue;
      }
      break;
    }

    if (this.index >= source.length) {
      return undefined;
    }

    const code = source.charCodeAt(this.index);
    if (code === 40) {
      return this.readLiteral();
    }
    if (code === 60) {
      if (source.charCodeAt(this.index + 1) === 60) {
        this.index += 2;
        return { type: 'dictStart' };
      }
      return this.readHex();
    }
    if (code === 62) {
      if (source.charCodeAt(this.index + 1) === 62) {
        this.index += 2;
        return { type: 'dictEnd' };
      }
      this.index++;
      return this.next();
    }
    if (code === 91) {
      this.index++;
      return { type: 'arrayStart' };
    }
    if (code === 93) {
      this.index++;
      return { type: 'arrayEnd' };
    }
    if (code === 47) {
      return this.readName();
    }
    if (
      (code >= 48 && code <= 57) ||
      code === 43 ||
      code === 45 ||
      code === 46
    ) {
      const start = this.index;
      this.index++;
      while (this.index < source.length) {
        const next = source.charCodeAt(this.index);
        if (isWhitespace(next) || isDelimiter(next)) {
          break;
        }
        this.index++;
      }
      const raw = source.slice(start, this.index);
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)) {
        return { type: 'number', value: Number(raw) };
      }
      return { type: 'keyword', value: raw };
    }

    const start = this.index;
    this.index++;
    while (this.index < source.length) {
      const next = source.charCodeAt(this.index);
      if (isWhitespace(next) || isDelimiter(next)) {
        break;
      }
      this.index++;
    }
    return { type: 'keyword', value: source.slice(start, this.index) };
  }

  private readLiteral(): PdfToken {
    const source = this.source;
    const bytes: number[] = [];
    let depth = 1;
    let index = this.index + 1;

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
      } else if (code === 13) {
        if (source.charCodeAt(index + 1) === 10) {
          index++;
        }
        bytes.push(10);
      } else if (code === 10) {
        bytes.push(10);
      } else {
        bytes.push(code & 0xff);
      }
      index++;
    }

    this.index = index;
    return { type: 'string', bytes: new Uint8Array(bytes) };
  }

  private readHex(): PdfToken {
    const end = this.source.indexOf('>', this.index + 1);
    const raw =
      end < 0
        ? this.source.slice(this.index + 1)
        : this.source.slice(this.index + 1, end);
    this.index = end < 0 ? this.source.length : end + 1;
    return { type: 'string', bytes: hexBytes(raw) };
  }

  private readName(): PdfToken {
    const source = this.source;
    const start = this.index + 1;
    this.index = start;
    while (this.index < source.length) {
      const code = source.charCodeAt(this.index);
      if (isWhitespace(code) || isDelimiter(code)) {
        break;
      }
      this.index++;
    }
    const raw = source.slice(start, this.index);
    const value = raw.replace(/#([0-9a-fA-F]{2})/g, (_, digits: string) =>
      String.fromCharCode(Number.parseInt(digits, 16)),
    );
    return { type: 'name', value };
  }
}

const parseTokenValue = (token: PdfToken, lexer: PdfLexer): PdfValue => {
  switch (token.type) {
    case 'string':
      return { type: 'string', bytes: token.bytes };
    case 'name':
      return { type: 'name', value: token.value };
    case 'number': {
      const after = lexer.index;
      const second = lexer.next();
      if (
        second?.type === 'number' &&
        Number.isInteger(token.value) &&
        Number.isInteger(second.value)
      ) {
        const third = lexer.next();
        if (third?.type === 'keyword' && third.value === 'R') {
          return { type: 'ref', object: token.value };
        }
      }
      lexer.index = after;
      return token.value;
    }
    case 'arrayStart': {
      const items: PdfValue[] = [];
      while (true) {
        const next = lexer.next();
        if (!next || next.type === 'arrayEnd') {
          break;
        }
        items.push(parseTokenValue(next, lexer));
      }
      return items;
    }
    case 'dictStart': {
      const entries = new Map<string, PdfValue>();
      while (true) {
        const next = lexer.next();
        if (!next || next.type === 'dictEnd') {
          break;
        }
        if (next.type !== 'name') {
          continue;
        }
        entries.set(next.value, parseValue(lexer));
      }
      return { type: 'dict', entries };
    }
    case 'keyword':
      if (token.value === 'true') {
        return true;
      }
      if (token.value === 'false') {
        return false;
      }
      return null;
    default:
      return null;
  }
};

const parseValue = (lexer: PdfLexer): PdfValue => {
  const token = lexer.next();
  return token ? parseTokenValue(token, lexer) : null;
};

const parseDictSource = (source: string): PdfDict | undefined => {
  const lexer = new PdfLexer(source);
  const value = parseValue(lexer);
  return value &&
    !Array.isArray(value) &&
    typeof value === 'object' &&
    value.type === 'dict'
    ? value
    : undefined;
};

interface PdfObject {
  dictionary: string;
  stream?: Uint8Array;
}

const streamFilters = (dictionary: PdfDict): string[] => {
  const value = dictionary.entries.get('Filter');
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value
      .map(item =>
        !Array.isArray(item) &&
        item &&
        typeof item === 'object' &&
        item.type === 'name'
          ? item.value
          : '',
      )
      .filter(Boolean);
  }
  if (typeof value === 'object' && value.type === 'name') {
    return [value.value];
  }
  return [];
};

const decodePdfString = (value: PdfValue | undefined): string => {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    return '';
  }
  if (value.type !== 'string') {
    return '';
  }
  return decodePdfText(value.bytes);
};

const CP1252: Record<number, string> = {
  0x80: '€',
  0x82: '‚',
  0x83: 'ƒ',
  0x84: '„',
  0x85: '…',
  0x86: '†',
  0x87: '‡',
  0x88: 'ˆ',
  0x89: '‰',
  0x8a: 'Š',
  0x8b: '‹',
  0x8c: 'Œ',
  0x8e: 'Ž',
  0x91: '‘',
  0x92: '’',
  0x93: '“',
  0x94: '”',
  0x95: '•',
  0x96: '–',
  0x97: '—',
  0x98: '˜',
  0x99: '™',
  0x9a: 'š',
  0x9b: '›',
  0x9c: 'œ',
  0x9e: 'ž',
  0x9f: 'Ÿ',
};

const simpleByte = (byte: number): string => {
  if (byte < 32 || byte === 127) {
    return '';
  }
  return CP1252[byte] ?? String.fromCharCode(byte);
};

const GLYPH_NAMES: Record<string, string> = {
  space: ' ',
  exclam: '!',
  quotedbl: '"',
  numbersign: '#',
  dollar: '$',
  percent: '%',
  ampersand: '&',
  quotesingle: "'",
  parenleft: '(',
  parenright: ')',
  asterisk: '*',
  plus: '+',
  comma: ',',
  hyphen: '-',
  period: '.',
  slash: '/',
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  colon: ':',
  semicolon: ';',
  less: '<',
  equal: '=',
  greater: '>',
  question: '?',
  at: '@',
  bracketleft: '[',
  backslash: '\\',
  bracketright: ']',
  asciicircum: '^',
  underscore: '_',
  grave: '`',
  braceleft: '{',
  bar: '|',
  braceright: '}',
  asciitilde: '~',
  quoteleft: '‘',
  quoteright: '’',
  quotedblleft: '“',
  quotedblright: '”',
  quotesinglbase: '‚',
  quotedblbase: '„',
  endash: '–',
  emdash: '—',
  bullet: '•',
  ellipsis: '…',
  dagger: '†',
  daggerdbl: '‡',
  perthousand: '‰',
  guillemotleft: '«',
  guillemotright: '»',
  guilsinglleft: '‹',
  guilsinglright: '›',
  exclamdown: '¡',
  questiondown: '¿',
  cent: '¢',
  sterling: '£',
  yen: '¥',
  florin: 'ƒ',
  fraction: '⁄',
  currency: '¤',
  brokenbar: '¦',
  section: '§',
  dieresis: '¨',
  copyright: '©',
  ordfeminine: 'ª',
  logicalnot: '¬',
  registered: '®',
  macron: '¯',
  degree: '°',
  plusminus: '±',
  twosuperior: '²',
  threesuperior: '³',
  acute: '´',
  mu: 'µ',
  paragraph: '¶',
  periodcentered: '·',
  cedilla: '¸',
  onesuperior: '¹',
  ordmasculine: 'º',
  onequarter: '¼',
  onehalf: '½',
  threequarters: '¾',
  multiply: '×',
  divide: '÷',
  Euro: '€',
  trademark: '™',
  AE: 'Æ',
  ae: 'æ',
  OE: 'Œ',
  oe: 'œ',
  Oslash: 'Ø',
  oslash: 'ø',
  Lslash: 'Ł',
  lslash: 'ł',
  germandbls: 'ß',
  dotlessi: 'ı',
  Agrave: 'À',
  Aacute: 'Á',
  Acircumflex: 'Â',
  Atilde: 'Ã',
  Adieresis: 'Ä',
  Aring: 'Å',
  Ccedilla: 'Ç',
  Egrave: 'È',
  Eacute: 'É',
  Ecircumflex: 'Ê',
  Edieresis: 'Ë',
  Igrave: 'Ì',
  Iacute: 'Í',
  Icircumflex: 'Î',
  Idieresis: 'Ï',
  Eth: 'Ð',
  Ntilde: 'Ñ',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocircumflex: 'Ô',
  Otilde: 'Õ',
  Odieresis: 'Ö',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Ucircumflex: 'Û',
  Udieresis: 'Ü',
  Yacute: 'Ý',
  Thorn: 'Þ',
  agrave: 'à',
  aacute: 'á',
  acircumflex: 'â',
  atilde: 'ã',
  adieresis: 'ä',
  aring: 'å',
  ccedilla: 'ç',
  egrave: 'è',
  eacute: 'é',
  ecircumflex: 'ê',
  edieresis: 'ë',
  igrave: 'ì',
  iacute: 'í',
  icircumflex: 'î',
  idieresis: 'ï',
  eth: 'ð',
  ntilde: 'ñ',
  ograve: 'ò',
  oacute: 'ó',
  ocircumflex: 'ô',
  otilde: 'õ',
  odieresis: 'ö',
  ugrave: 'ù',
  uacute: 'ú',
  ucircumflex: 'û',
  udieresis: 'ü',
  yacute: 'ý',
  thorn: 'þ',
  ydieresis: 'ÿ',
  Ydieresis: 'Ÿ',
  Scaron: 'Š',
  scaron: 'š',
  Zcaron: 'Ž',
  zcaron: 'ž',
  circumflex: 'ˆ',
  tilde: '˜',
  fi: 'ﬁ',
  fl: 'ﬂ',
  ff: 'ﬀ',
  ffi: 'ﬃ',
  ffl: 'ﬄ',
};

const glyphName = (name: string): string => {
  const direct = GLYPH_NAMES[name];
  if (direct) {
    return direct;
  }
  const uni = /^uni([0-9a-fA-F]{4,6})$/.exec(name);
  if (uni) {
    return String.fromCodePoint(Number.parseInt(uni[1], 16));
  }
  const u = /^u([0-9a-fA-F]{4,6})$/.exec(name);
  if (u) {
    return String.fromCodePoint(Number.parseInt(u[1], 16));
  }
  if (name.length === 1) {
    return name;
  }
  return '';
};

const baseEncoding = (): Map<number, string> => {
  const map = new Map<number, string>();
  for (let byte = 32; byte <= 255; byte++) {
    map.set(byte, simpleByte(byte));
  }
  return map;
};

const encodingFromDifferences = (
  base: Map<number, string>,
  differences: PdfValue[],
): Map<number, string> => {
  let code = 0;
  for (const item of differences) {
    if (typeof item === 'number') {
      code = item;
      continue;
    }
    if (
      !Array.isArray(item) &&
      item &&
      typeof item === 'object' &&
      item.type === 'name'
    ) {
      base.set(code, glyphName(item.value));
      code++;
    }
  }
  return base;
};

interface ToUnicodeMap {
  map: Map<number, string>;
  codeLengths: number[];
}

const parseToUnicode = (bytes: Uint8Array): ToUnicodeMap => {
  const source = latin1FromBytes(bytes);
  const map = new Map<number, string>();
  const codeLengths = new Set<number>();

  const spaceBlock = /begincodespacerange([\s\S]*?)endcodespacerange/g;
  let block: RegExpExecArray | null;
  while ((block = spaceBlock.exec(source))) {
    const pair = /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]+)>/g;
    let match: RegExpExecArray | null;
    while ((match = pair.exec(block[1]))) {
      const startLength = Math.floor(match[1].replace(/\s/g, '').length / 2);
      const endLength = Math.floor(match[2].replace(/\s/g, '').length / 2);
      if (startLength > 0) {
        codeLengths.add(startLength);
      }
      if (endLength > 0) {
        codeLengths.add(endLength);
      }
    }
  }

  const charBlock = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((block = charBlock.exec(source))) {
    const pair =
      /<([0-9a-fA-F\s]+)>\s*(?:<([0-9a-fA-F\s]+)>|\/([A-Za-z0-9_.-]+))/g;
    let match: RegExpExecArray | null;
    while ((match = pair.exec(block[1]))) {
      const sourceBytes = hexBytes(match[1]);
      if (!sourceBytes.length) {
        continue;
      }
      const code = sourceBytes.reduce((acc, byte) => acc * 256 + byte, 0);
      codeLengths.add(sourceBytes.length);
      const destination = match[2]
        ? decodeUtf16Be(hexBytes(match[2]))
        : glyphName(match[3]);
      if (destination) {
        map.set(code, destination);
      }
    }
  }

  const rangeBlock = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((block = rangeBlock.exec(source))) {
    const range =
      /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]+)>\s*(?:<([0-9a-fA-F\s]+)>|\[([\s\S]*?)\])/g;
    let match: RegExpExecArray | null;
    while ((match = range.exec(block[1]))) {
      const startBytes = hexBytes(match[1]);
      const endBytes = hexBytes(match[2]);
      if (!startBytes.length || !endBytes.length) {
        continue;
      }
      const start = startBytes.reduce((acc, byte) => acc * 256 + byte, 0);
      const end = endBytes.reduce((acc, byte) => acc * 256 + byte, 0);
      const count = Math.min(Math.max(0, end - start + 1), MAX_RANGE_CODES);
      codeLengths.add(startBytes.length);
      codeLengths.add(endBytes.length);

      if (match[3]) {
        const destination = hexBytes(match[3]);
        for (let offset = 0; offset < count; offset++) {
          map.set(
            start + offset,
            decodeUtf16Be(incrementBytes(destination, offset)),
          );
        }
        continue;
      }

      const destinations: Uint8Array[] = [];
      const destinationPattern = /<([0-9a-fA-F\s]+)>/g;
      let destination: RegExpExecArray | null;
      while ((destination = destinationPattern.exec(match[4]))) {
        destinations.push(hexBytes(destination[1]));
      }
      for (
        let offset = 0;
        offset < count && offset < destinations.length;
        offset++
      ) {
        map.set(start + offset, decodeUtf16Be(destinations[offset]));
      }
    }
  }

  return {
    map,
    codeLengths: codeLengths.size
      ? [...codeLengths].sort((a, b) => b - a)
      : [1],
  };
};

const incrementBytes = (bytes: Uint8Array, delta: number): Uint8Array => {
  let value = 0;
  for (const byte of bytes) {
    value = value * 256 + byte;
  }
  value += delta;
  const result: number[] = [];
  while (value > 0) {
    result.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  while (result.length < bytes.length) {
    result.unshift(0);
  }
  return new Uint8Array(result.length ? result : [0]);
};

interface PdfFont {
  map?: ToUnicodeMap;
  encoding?: Map<number, string>;
  codeLengths: number[];
}

const decodeCmap = (bytes: Uint8Array, map: ToUnicodeMap): string => {
  let result = '';
  let index = 0;
  const lengths = map.codeLengths.length ? map.codeLengths : [1];
  const fallback = lengths[lengths.length - 1] ?? 1;
  while (index < bytes.length) {
    let decoded: string | undefined;
    let used = 0;
    for (const length of lengths) {
      if (index + length > bytes.length) {
        continue;
      }
      let code = 0;
      for (let i = 0; i < length; i++) {
        code = code * 256 + bytes[index + i];
      }
      const value = map.map.get(code);
      if (value !== undefined) {
        decoded = value;
        used = length;
        break;
      }
    }
    if (decoded !== undefined) {
      result += decoded;
      index += used;
    } else {
      index += fallback;
    }
  }
  return result;
};

const decodeSimple = (
  bytes: Uint8Array,
  encoding: Map<number, string>,
): string => {
  let result = '';
  for (const byte of bytes) {
    result += encoding.get(byte) ?? simpleByte(byte);
  }
  return result;
};

const decodeWithFont = (
  bytes: Uint8Array,
  font: PdfFont | undefined,
): string => {
  if (font?.map) {
    return decodeCmap(bytes, font.map);
  }
  if (font?.encoding) {
    return decodeSimple(bytes, font.encoding);
  }
  return decodeSimple(bytes, baseEncoding());
};

const tidy = (value: string): string => {
  let result = '';
  let previous = '\n';
  let newlineRun = 0;
  for (const char of value) {
    if (char === '\n') {
      // Keep one blank line (two consecutive newlines) so paragraph
      // separations survive; collapse longer runs via the cap below.
      newlineRun++;
      if (newlineRun <= 2) {
        result += '\n';
      }
      previous = '\n';
    } else if (char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127) {
      newlineRun = 0;
      if (!(char === ' ' && (previous === ' ' || previous === '\n'))) {
        result += char;
      }
      previous = char;
    } else {
      newlineRun = 0;
    }
  }
  return result.replace(/\n{3,}/g, '\n\n').trim();
};

const flushLine = (
  lines: string[],
  current: string[],
  paragraphBreak = false,
): void => {
  const text = tidy(current.join(''));
  if (text) {
    lines.push(text);
    // A noticeably larger vertical gap than the line leading is how PDFs
    // mark a new paragraph; preserve it as a blank line after this line.
    if (paragraphBreak && lines[lines.length - 1] !== '') {
      lines.push('');
    }
  }
  current.length = 0;
};

const parseContentArray = (lexer: PdfLexer): PdfValue[] => {
  const items: PdfValue[] = [];
  while (true) {
    const token = lexer.next();
    if (!token || token.type === 'arrayEnd') {
      break;
    }
    if (token.type === 'arrayStart') {
      items.push(parseContentArray(lexer));
    } else if (token.type === 'string') {
      items.push({ type: 'string', bytes: token.bytes });
    } else if (token.type === 'number') {
      items.push(token.value);
    } else if (token.type === 'name') {
      items.push({ type: 'name', value: token.value });
    }
  }
  return items;
};

const skipInlineImage = (content: string, lexer: PdfLexer): void => {
  let search = lexer.index;
  while (search < content.length) {
    const index = content.indexOf('EI', search);
    if (index < 0) {
      lexer.index = content.length;
      return;
    }
    const before = content.charCodeAt(index - 1);
    const after = content.charCodeAt(index + 2);
    if (
      (index === 0 || isWhitespace(before)) &&
      (index + 2 >= content.length || isWhitespace(after))
    ) {
      lexer.index = index + 2;
      return;
    }
    search = index + 2;
  }
  lexer.index = content.length;
};

const contentText = (content: string, fonts: Map<string, PdfFont>): string => {
  const lines: string[] = [];
  const current: string[] = [];
  const lexer = new PdfLexer(content);
  let font: PdfFont | undefined;
  let operands: PdfValue[] = [];
  let lastY: number | undefined;
  let fontSize = 12;
  let lastX: number | undefined;
  let lineStartX = 0;
  let lineStartY = 0;
  let shownChars = 0;
  let shownSpaces = 0;
  let charSpacing = 0;
  let wordSpacing = 0;

  const show = (value: PdfValue | undefined): void => {
    if (!value || Array.isArray(value) || typeof value !== 'object') {
      return;
    }
    if (value.type !== 'string') {
      return;
    }
    const text = decodeWithFont(value.bytes, font);
    current.push(text);
    shownChars += text.length;
    shownSpaces += text.match(/ /g)?.length ?? 0;
  };

  const flush = (paragraphBreak = false): void => {
    flushLine(lines, current, paragraphBreak);
    shownChars = 0;
    shownSpaces = 0;
    lastX = undefined;
  };

  const insertSpaceIfNeeded = (): void => {
    const last = current[current.length - 1];
    if (last && !last.endsWith(' ') && !last.endsWith('\n')) {
      current.push(' ');
    }
  };

  const estimatedEndX = (): number | undefined =>
    lastX === undefined
      ? undefined
      : lastX +
        shownChars * (fontSize * 0.5 + charSpacing) +
        shownSpaces * wordSpacing;

  const flushForVerticalGap = (gap: number): void => {
    if (gap > fontSize * 1.9) {
      if (current.length) {
        flush(true);
      } else if (lines.length && lines[lines.length - 1] !== '') {
        lines.push('');
      }
    } else if (current.length) {
      flush(false);
    }
  };

  while (true) {
    const token = lexer.next();
    if (!token) {
      break;
    }

    if (token.type === 'arrayStart') {
      operands.push(parseContentArray(lexer));
      continue;
    }

    if (token.type !== 'keyword') {
      if (token.type === 'string') {
        operands.push({ type: 'string', bytes: token.bytes });
      } else if (token.type === 'number') {
        operands.push(token.value);
      } else if (token.type === 'name') {
        operands.push({ type: 'name', value: token.value });
      }
      continue;
    }

    const operator = token.value;
    switch (operator) {
      case 'Tf': {
        const name = operands[operands.length - 2];
        const size = operands[operands.length - 1];
        if (typeof size === 'number' && size > 0) {
          fontSize = size;
        }
        if (
          name &&
          !Array.isArray(name) &&
          typeof name === 'object' &&
          name.type === 'name'
        ) {
          font = fonts.get(name.value) ?? font;
        }
        break;
      }
      case 'Tj':
        show(operands[operands.length - 1]);
        break;
      case "'":
        flush();
        show(operands[operands.length - 1]);
        break;
      case '"':
        flush();
        show(operands[operands.length - 1]);
        break;
      case 'TJ': {
        const array = operands[operands.length - 1];
        if (Array.isArray(array)) {
          for (const item of array) {
            if (typeof item === 'number') {
              if (
                item < -120 &&
                current.length &&
                current[current.length - 1] !== ' '
              ) {
                current.push(' ');
                shownChars++;
                shownSpaces++;
              }
            } else {
              show(item);
            }
          }
        }
        break;
      }
      case 'BT':
        lineStartX = 0;
        lineStartY = 0;
        break;
      case 'Tc': {
        const value = operands[operands.length - 1];
        if (typeof value === 'number') {
          charSpacing = value;
        }
        break;
      }
      case 'Tw': {
        const value = operands[operands.length - 1];
        if (typeof value === 'number') {
          wordSpacing = value;
        }
        break;
      }
      case 'Td':
      case 'TD': {
        const tx = operands[operands.length - 2];
        const ty = operands[operands.length - 1];
        const newX = lineStartX + (typeof tx === 'number' ? tx : 0);
        const newY = lineStartY + (typeof ty === 'number' ? ty : 0);
        const gapY = lastY === undefined ? 0 : Math.abs(newY - lastY);
        if (gapY > 0.01) {
          flushForVerticalGap(gapY);
        } else if (current.length) {
          const end = estimatedEndX();
          if (end !== undefined && newX > end + fontSize * 0.35) {
            insertSpaceIfNeeded();
          }
        }
        lineStartX = newX;
        lineStartY = newY;
        lastX = newX;
        lastY = newY;
        shownChars = 0;
        shownSpaces = 0;
        break;
      }
      case 'T*':
        flush();
        break;
      case 'Tm': {
        const x = operands[4];
        const y = operands[5];
        if (typeof y === 'number' && lastY !== undefined) {
          const gap = Math.abs(y - lastY);
          if (gap > 0.01) {
            flushForVerticalGap(gap);
          } else if (current.length) {
            const end = estimatedEndX();
            if (
              typeof x === 'number' &&
              end !== undefined &&
              x > end + fontSize * 0.35
            ) {
              insertSpaceIfNeeded();
            }
          }
        }
        if (typeof x === 'number') {
          lineStartX = x;
          lastX = x;
        }
        if (typeof y === 'number') {
          lineStartY = y;
          lastY = y;
        }
        shownChars = 0;
        shownSpaces = 0;
        break;
      }
      case 'ET':
        flush();
        break;
      case 'BI':
        skipInlineImage(content, lexer);
        break;
      default:
        break;
    }
    operands = [];
  }

  flush();
  return tidy(lines.join('\n'));
};

const pdfImageToRgb = (
  decoded: Uint8Array,
  width: number,
  height: number,
  components: number,
): Uint8Array | undefined => {
  const rowBytes = width * components;
  const expected = rowBytes * height;
  let samples = decoded;
  if (samples.length !== expected) {
    // Some encoders leave the per-row filter byte in place.
    if (samples.length < height * (rowBytes + 1)) {
      return undefined;
    }
    const stripped = new Uint8Array(expected);
    for (let row = 0; row < height; row++) {
      stripped.set(
        samples.subarray(
          row * (rowBytes + 1) + 1,
          row * (rowBytes + 1) + 1 + rowBytes,
        ),
        row * rowBytes,
      );
    }
    samples = stripped;
  }

  const rgb = new Uint8Array(width * height * 3);
  for (let pixel = 0; pixel < width * height; pixel++) {
    const offset = pixel * components;
    const target = pixel * 3;
    if (components === 3) {
      rgb[target] = samples[offset];
      rgb[target + 1] = samples[offset + 1];
      rgb[target + 2] = samples[offset + 2];
    } else if (components === 1) {
      const gray = samples[offset];
      rgb[target] = gray;
      rgb[target + 1] = gray;
      rgb[target + 2] = gray;
    } else if (components === 4) {
      const k = samples[offset + 3];
      rgb[target] = 255 - Math.min(255, samples[offset] + k);
      rgb[target + 1] = 255 - Math.min(255, samples[offset + 1] + k);
      rgb[target + 2] = 255 - Math.min(255, samples[offset + 2] + k);
    } else {
      return undefined;
    }
  }
  return rgb;
};

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const pngChunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

/** Minimal PNG encoder (stored zlib blocks) for extracted raw PDF images. */
const encodePng = (
  width: number,
  height: number,
  rgb: Uint8Array,
): Uint8Array => {
  const rowBytes = width * 3;
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let row = 0; row < height; row++) {
    const target = row * (rowBytes + 1);
    raw[target] = 0;
    raw.set(rgb.subarray(row * rowBytes, (row + 1) * rowBytes), target + 1);
  }

  const blockCount = Math.max(1, Math.ceil(raw.length / 65535));
  const zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let offset = 2;
  let source = 0;
  while (source < raw.length || blockCount === 1) {
    const length = Math.min(65535, raw.length - source);
    const isLast = source + length >= raw.length;
    zlib[offset++] = isLast ? 1 : 0;
    zlib[offset++] = length & 0xff;
    zlib[offset++] = (length >> 8) & 0xff;
    const complement = length ^ 0xffff;
    zlib[offset++] = complement & 0xff;
    zlib[offset++] = (complement >> 8) & 0xff;
    zlib.set(raw.subarray(source, source + length), offset);
    offset += length;
    source += length;
    if (isLast) {
      break;
    }
  }
  let a = 1;
  let b = 0;
  for (const byte of raw) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;
  zlib[offset++] = (adler >> 24) & 0xff;
  zlib[offset++] = (adler >> 16) & 0xff;
  zlib[offset++] = (adler >> 8) & 0xff;
  zlib[offset++] = adler & 0xff;

  const header = new Uint8Array([
    width >> 24,
    width >> 16,
    width >> 8,
    width,
    height >> 24,
    height >> 16,
    height >> 8,
    height,
    8,
    2,
    0,
    0,
    0,
  ]);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.subarray(0, offset)),
    pngChunk('IEND', new Uint8Array()),
  ];
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const png = new Uint8Array(total);
  let target = 0;
  for (const chunk of chunks) {
    png.set(chunk, target);
    target += chunk.length;
  }
  return png;
};

class PdfFile {
  readonly source: string;
  private readonly bytes: Uint8Array;
  private readonly objects = new Map<number, PdfObject>();
  private readonly dictionaries = new Map<number, PdfDict | undefined>();
  private readonly fonts = new Map<number, PdfFont>();
  private readonly pages: {
    dictionary: PdfDict;
    resources?: PdfDict;
    ref?: number;
  }[] = [];

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.source = latin1FromBytes(bytes);
    this.scanObjects();
    this.expandObjectStreams();
    this.readPages();
  }

  get pageCount(): number {
    return this.pages.length;
  }

  get title(): string {
    const info = this.infoDictionary();
    const title = decodePdfString(info?.entries.get('Title'));
    if (title) {
      return title.trim().slice(0, 300);
    }
    for (const object of this.objects.values()) {
      const dictionary = parseDictSource(object.dictionary);
      const value = decodePdfString(dictionary?.entries.get('Title'));
      if (value) {
        return value.trim().slice(0, 300);
      }
    }
    return '';
  }

  get author(): string {
    const info = this.infoDictionary();
    const author = decodePdfString(info?.entries.get('Author'));
    if (author) {
      return author.trim().slice(0, 300);
    }
    for (const object of this.objects.values()) {
      const dictionary = parseDictSource(object.dictionary);
      const value = decodePdfString(dictionary?.entries.get('Author'));
      if (value) {
        return value.trim().slice(0, 300);
      }
    }
    return '';
  }

  text(): string {
    const parts = this.pagesText().filter(pageText => pageText.length > 0);
    if (parts.length) {
      return parts.join('\n\n');
    }
    if (this.pages.length) {
      return '';
    }

    // PDFs such as the tiny test fixtures can have no page tree at all. Walk
    // the streams as a last resort, skipping font data and CMaps.
    for (const [number, object] of this.objects) {
      if (!object.stream) {
        continue;
      }
      const dictionary = this.dictionary(number);
      if (
        dictionary?.entries.has('Length1') ||
        dictionary?.entries.has('ToUnicode') ||
        this.name(dictionary?.entries.get('Type')) === 'ObjStm' ||
        this.name(dictionary?.entries.get('Type')) === 'XRef'
      ) {
        continue;
      }
      const data = this.streamData(number);
      if (!data) {
        continue;
      }
      const extracted = contentText(latin1FromBytes(data), new Map());
      if (extracted.trim()) {
        parts.push(extracted.trim());
      }
    }
    return parts.join('\n\n');
  }

  async textAsync(): Promise<string> {
    if (this.pages.length) {
      return '';
    }
    const parts: string[] = [];
    let streamCount = 0;
    for (const [number, object] of this.objects) {
      if (!object.stream) {
        continue;
      }
      const dictionary = this.dictionary(number);
      if (
        dictionary?.entries.has('Length1') ||
        dictionary?.entries.has('ToUnicode') ||
        this.name(dictionary?.entries.get('Type')) === 'ObjStm' ||
        this.name(dictionary?.entries.get('Type')) === 'XRef'
      ) {
        continue;
      }
      const data = this.streamData(number);
      if (!data) {
        continue;
      }
      const extracted = contentText(latin1FromBytes(data), new Map());
      if (extracted.trim()) {
        parts.push(extracted.trim());
      }
      streamCount++;
      if (streamCount % 4 === 0) {
        await yieldToEventLoop();
      }
    }
    return parts.join('\n\n');
  }

  pagesText(): string[] {
    return this.pages.map(page =>
      this.extractPage(page.dictionary, page.resources).trim(),
    );
  }

  async pagesTextAsync(
    onPage?: (done: number, total: number) => void,
  ): Promise<string[]> {
    const texts: string[] = [];
    for (let index = 0; index < this.pages.length; index++) {
      const page = this.pages[index];
      texts.push(this.extractPage(page.dictionary, page.resources).trim());
      onPage?.(index + 1, this.pages.length);
      if (index % 4 === 3) {
        await yieldToEventLoop();
      }
    }
    return texts;
  }

  async pageImagesAsync(
    onPage?: (done: number, total: number) => void,
  ): Promise<PdfCoverImage[][]> {
    const images: PdfCoverImage[][] = [];
    for (let index = 0; index < this.pages.length; index++) {
      images.push(
        this.pageImageCandidates(this.pages[index])
          .filter(
            candidate => candidate.width >= 200 || candidate.height >= 200,
          )
          .map(candidate => ({
            bytes: candidate.bytes,
            extension: candidate.extension,
          })),
      );
      onPage?.(index + 1, this.pages.length);
      if (index % 4 === 3) {
        await yieldToEventLoop();
      }
    }
    return images;
  }

  /** Bookmarks from the PDF outline, mapped to page indexes. */
  outline(): { title: string; pageIndex: number }[] {
    const catalog = [...this.objects.values()]
      .map(object => parseDictSource(object.dictionary))
      .find(
        dictionary =>
          dictionary && this.name(dictionary.entries.get('Type')) === 'Catalog',
      );
    const outlines = this.dict(catalog?.entries.get('Outlines'));
    if (!outlines) {
      return [];
    }

    const results: { title: string; pageIndex: number }[] = [];
    const seen = new Set<number>();

    const visitChain = (
      firstValue: PdfValue | undefined,
      depth: number,
    ): void => {
      if (depth > 32) {
        return;
      }
      let current = firstValue;
      let guard = 0;
      while (current && guard++ < 1000) {
        const item = this.dict(current);
        if (!item) {
          return;
        }
        const refNumber =
          !Array.isArray(current) &&
          typeof current === 'object' &&
          current.type === 'ref'
            ? current.object
            : undefined;
        if (refNumber !== undefined) {
          if (seen.has(refNumber)) {
            return;
          }
          seen.add(refNumber);
        }
        const title = decodePdfString(item.entries.get('Title'))
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 160);
        const dest =
          item.entries.get('Dest') ??
          this.dict(item.entries.get('A'))?.entries.get('D');
        const pageIndex = this.destPageIndex(dest);
        if (title && pageIndex !== undefined) {
          results.push({ title, pageIndex });
        }
        const first = item.entries.get('First');
        if (first) {
          visitChain(first, depth + 1);
        }
        current = item.entries.get('Next');
      }
    };

    visitChain(outlines.entries.get('First'), 0);
    results.sort((a, b) => a.pageIndex - b.pageIndex);
    return results.filter(
      (entry, index) =>
        index === 0 || entry.pageIndex !== results[index - 1].pageIndex,
    );
  }

  private destPageIndex(value: PdfValue | undefined): number | undefined {
    if (typeof value === 'number') {
      return Number.isInteger(value) && value >= 0 ? value : undefined;
    }
    const target = Array.isArray(value) ? value[0] : value;
    if (typeof target === 'number') {
      return Number.isInteger(target) && target >= 0 ? target : undefined;
    }
    if (
      target &&
      !Array.isArray(target) &&
      typeof target === 'object' &&
      target.type === 'ref'
    ) {
      const index = this.pages.findIndex(page => page.ref === target.object);
      return index >= 0 ? index : undefined;
    }
    return undefined;
  }

  private colorComponents(dictionary: PdfDict): number | undefined {
    const byName = (name: string | undefined): number | undefined => {
      switch (name) {
        case 'DeviceRGB':
        case 'RGB':
          return 3;
        case 'DeviceGray':
        case 'Gray':
        case 'G':
          return 1;
        case 'DeviceCMYK':
        case 'CMYK':
          return 4;
        default:
          return undefined;
      }
    };
    const value = dictionary.entries.get('ColorSpace');
    if (!value) {
      return undefined;
    }
    if (Array.isArray(value)) {
      const first = value[0];
      const firstName =
        first &&
        !Array.isArray(first) &&
        typeof first === 'object' &&
        first.type === 'name'
          ? first.value
          : undefined;
      if (firstName === 'ICCBased') {
        const profile = this.dict(value[1]);
        const components = profile?.entries.get('N');
        return typeof components === 'number' ? components : undefined;
      }
      return byName(firstName);
    }
    if (typeof value === 'object' && value.type === 'name') {
      return byName(value.value);
    }
    if (typeof value === 'object' && value.type === 'ref') {
      const target = this.resolve(value);
      return Array.isArray(target)
        ? this.colorComponents({
            type: 'dict',
            entries: new Map([['ColorSpace', target]]),
          })
        : undefined;
    }
    return undefined;
  }

  /**
   * The first cover-like image of the first pages (the usual place a
   * generated PDF puts its cover). JPEG images are stored as-is; raw/Flate
   * images are re-encoded as PNG.
   */
  private decodeImageXObject(
    dictionary: PdfDict,
    refNumber: number,
  ): DecodedPdfImage | undefined {
    const supportedFilters = new Set([
      'FlateDecode',
      'Fl',
      'ASCII85Decode',
      'A85',
      'ASCIIHexDecode',
      'AHx',
      'RunLengthDecode',
      'RL',
    ]);
    const width = dictionary.entries.get('Width');
    const height = dictionary.entries.get('Height');
    const bits = dictionary.entries.get('BitsPerComponent') ?? 8;
    if (
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      width <= 0 ||
      height <= 0 ||
      bits !== 8
    ) {
      return undefined;
    }
    const area = width * height;
    const filters = streamFilters(dictionary);
    if (filters.some(filter => filter === 'DCTDecode' || filter === 'DCT')) {
      const raw = this.objects.get(refNumber)?.stream;
      if (raw && raw.length > 4 && raw[0] === 0xff && raw[1] === 0xd8) {
        return { bytes: raw, extension: 'jpg', area, width, height };
      }
      return undefined;
    }
    if (!filters.every(filter => supportedFilters.has(filter))) {
      return undefined;
    }
    const components = this.colorComponents(dictionary);
    const decoded = components ? this.streamData(refNumber) : undefined;
    if (!components || !decoded) {
      return undefined;
    }
    const rgb = pdfImageToRgb(decoded, width, height, components);
    return rgb
      ? {
          bytes: encodePng(width, height, rgb),
          extension: 'png',
          area,
          width,
          height,
        }
      : undefined;
  }

  private pageImageCandidates(page: {
    dictionary: PdfDict;
    resources?: PdfDict;
  }): DecodedPdfImage[] {
    const resources =
      this.dict(page.dictionary.entries.get('Resources')) ?? page.resources;
    const xobjects = this.dict(resources?.entries.get('XObject'));
    if (!xobjects) {
      return [];
    }
    const seen = new Set<number>();
    const candidates: DecodedPdfImage[] = [];
    for (const value of xobjects.entries.values()) {
      const refNumber =
        value &&
        !Array.isArray(value) &&
        typeof value === 'object' &&
        value.type === 'ref'
          ? value.object
          : undefined;
      if (refNumber === undefined || seen.has(refNumber)) {
        continue;
      }
      seen.add(refNumber);
      const dictionary = this.dictionary(refNumber);
      if (
        !dictionary ||
        this.name(dictionary.entries.get('Subtype')) !== 'Image'
      ) {
        continue;
      }
      const decoded = this.decodeImageXObject(dictionary, refNumber);
      if (decoded) {
        candidates.push(decoded);
      }
    }
    return candidates;
  }

  /**
   * The first cover-like image of the first pages (the usual place a
   * generated PDF puts its cover). JPEG images are stored as-is; raw/Flate
   * images are re-encoded as PNG.
   */
  coverImage(): PdfCoverImage | undefined {
    const candidates: (DecodedPdfImage & { pageIndex: number })[] = [];
    this.pages.slice(0, 3).forEach((page, pageIndex) => {
      for (const candidate of this.pageImageCandidates(page)) {
        candidates.push({ ...candidate, pageIndex });
      }
    });

    for (let pageIndex = 0; pageIndex < 3; pageIndex++) {
      const large = candidates
        .filter(
          candidate =>
            candidate.pageIndex === pageIndex &&
            candidate.width >= 400 &&
            candidate.height >= 400,
        )
        .sort((a, b) => b.area - a.area)[0];
      if (large) {
        return large;
      }
    }
    return candidates
      .filter(candidate => candidate.width >= 200)
      .sort((a, b) => a.pageIndex - b.pageIndex || b.area - a.area)[0];
  }

  /** Illustrations per page (cover-sized or larger), aligned with pages. */
  pageImages(): PdfCoverImage[][] {
    return this.pages.map(page =>
      this.pageImageCandidates(page)
        .filter(candidate => candidate.width >= 200 || candidate.height >= 200)
        .map(candidate => ({
          bytes: candidate.bytes,
          extension: candidate.extension,
        })),
    );
  }

  private scanObjects(): void {
    const header = /(\d+)\s+(\d+)\s+obj\b/g;
    let match: RegExpExecArray | null;

    while ((match = header.exec(this.source))) {
      const number = Number(match[1]);
      const start = match.index + match[0].length;
      const streamIndex = this.source.indexOf('stream', start);
      const endObjectIndex = this.source.indexOf('endobj', start);

      if (
        streamIndex >= 0 &&
        (endObjectIndex < 0 || streamIndex < endObjectIndex)
      ) {
        const dictionary = this.source.slice(start, streamIndex);
        let dataStart = streamIndex + 'stream'.length;
        if (this.source[dataStart] === '\r') {
          dataStart++;
        }
        if (this.source[dataStart] === '\n') {
          dataStart++;
        }
        const lengthMatch = /\/Length\s+(\d+)\b/.exec(dictionary);
        let dataEnd = lengthMatch
          ? dataStart + Number(lengthMatch[1])
          : this.source.indexOf('endstream', dataStart);
        // Streams are usually followed by a newline before `endstream`;
        // that newline is framing, not part of the stream data.
        let endMarker = dataEnd;
        if (this.source[endMarker] === '\r') {
          endMarker++;
        }
        if (this.source[endMarker] === '\n') {
          endMarker++;
        }
        if (
          dataEnd < dataStart ||
          dataEnd > this.source.length ||
          !this.source.startsWith('endstream', endMarker)
        ) {
          dataEnd = this.source.indexOf('endstream', dataStart);
        }
        if (dataEnd < 0) {
          break;
        }
        this.objects.set(number, {
          dictionary,
          stream: this.bytes.subarray(dataStart, dataEnd),
        });
        const endStreamIndex = this.source.indexOf('endstream', dataEnd);
        header.lastIndex =
          endStreamIndex < 0 ? dataEnd : endStreamIndex + 'endstream'.length;
        continue;
      }

      if (endObjectIndex < 0) {
        break;
      }
      this.objects.set(number, {
        dictionary: this.source.slice(start, endObjectIndex),
      });
      header.lastIndex = endObjectIndex + 'endobj'.length;
    }
  }

  private expandObjectStreams(): void {
    for (const number of [...this.objects.keys()]) {
      const dictionary = this.dictionary(number);
      if (this.name(dictionary?.entries.get('Type')) !== 'ObjStm') {
        continue;
      }
      const data = this.streamData(number);
      const count = Number(dictionary?.entries.get('N') ?? 0);
      const first = Number(dictionary?.entries.get('First') ?? 0);
      if (!data || !count || !first) {
        continue;
      }
      const header = latin1FromBytes(data.subarray(0, first))
        .trim()
        .split(/\s+/);
      for (
        let index = 0;
        index + 1 < header.length && index / 2 < count;
        index += 2
      ) {
        const containedNumber = Number(header[index]);
        const offset = Number(header[index + 1]);
        const nextOffset = Number(header[index + 3] ?? data.length - first);
        if (!Number.isFinite(containedNumber) || !Number.isFinite(offset)) {
          continue;
        }
        if (!this.objects.has(containedNumber)) {
          const end = Number.isFinite(nextOffset)
            ? nextOffset
            : data.length - first;
          this.objects.set(containedNumber, {
            dictionary: latin1FromBytes(
              data.subarray(first + offset, first + end),
            ),
          });
        }
      }
    }
  }

  private readPages(): void {
    const catalog = [...this.objects.entries()].find(([, object]) => {
      const dictionary = parseDictSource(object.dictionary);
      return this.name(dictionary?.entries.get('Type')) === 'Catalog';
    });
    const root = catalog
      ? parseDictSource(catalog[1].dictionary)?.entries.get('Pages')
      : undefined;
    const seen = new Set<number>();

    const walk = (
      value: PdfValue | undefined,
      inheritedResources: PdfDict | undefined,
      depth: number,
    ): void => {
      if (!value || depth > 64) {
        return;
      }
      if (
        !Array.isArray(value) &&
        typeof value === 'object' &&
        value.type === 'ref'
      ) {
        if (seen.has(value.object)) {
          return;
        }
        seen.add(value.object);
      }
      const dictionary = this.dict(value);
      if (!dictionary) {
        return;
      }
      const ownRef =
        value &&
        !Array.isArray(value) &&
        typeof value === 'object' &&
        value.type === 'ref'
          ? value.object
          : undefined;
      const type = this.name(dictionary.entries.get('Type'));
      const resources =
        this.dict(dictionary.entries.get('Resources')) ?? inheritedResources;
      if (type === 'Pages' || (!type && dictionary.entries.has('Kids'))) {
        const kids = this.resolve(dictionary.entries.get('Kids'));
        if (Array.isArray(kids)) {
          for (const kid of kids) {
            walk(kid, resources, depth + 1);
          }
        }
        return;
      }
      if (
        type === 'Page' ||
        dictionary.entries.has('Contents') ||
        dictionary.entries.has('MediaBox')
      ) {
        this.pages.push({ dictionary, resources, ref: ownRef });
      }
    };

    if (root) {
      walk(root, undefined, 0);
    }
    if (!this.pages.length) {
      for (const [number, object] of this.objects.entries()) {
        const dictionary = parseDictSource(object.dictionary);
        if (
          dictionary &&
          this.name(dictionary.entries.get('Type')) === 'Page'
        ) {
          this.pages.push({
            dictionary,
            resources: this.dict(dictionary.entries.get('Resources')),
            ref: number,
          });
        }
      }
    }
  }

  private infoDictionary(): PdfDict | undefined {
    const trailer = this.source.lastIndexOf('trailer');
    if (trailer >= 0) {
      const dictionary = parseDictSource(
        this.source.slice(trailer + 7, trailer + 2500),
      );
      const info = dictionary?.entries.get('Info');
      return this.dict(info);
    }
    return undefined;
  }

  private extractPage(
    page: PdfDict,
    inheritedResources: PdfDict | undefined,
  ): string {
    const resources =
      this.dict(page.entries.get('Resources')) ?? inheritedResources;
    const fonts = this.pageFonts(resources);
    const contents = page.entries.get('Contents');
    const parts: string[] = [];
    const addContent = (value: PdfValue | undefined): void => {
      if (!value || Array.isArray(value) || typeof value !== 'object') {
        return;
      }
      if (value.type !== 'ref') {
        return;
      }
      const data = this.streamData(value.object);
      if (data) {
        parts.push(latin1FromBytes(data));
      }
    };
    if (Array.isArray(contents)) {
      for (const item of contents) {
        addContent(item);
      }
    } else {
      addContent(contents);
    }
    return parts.length ? contentText(parts.join('\n'), fonts) : '';
  }

  private pageFonts(resources: PdfDict | undefined): Map<string, PdfFont> {
    const fonts = new Map<string, PdfFont>();
    const fontDictionary = this.dict(resources?.entries.get('Font'));
    if (!fontDictionary) {
      return fonts;
    }
    for (const [name, value] of fontDictionary.entries) {
      const font = this.loadFont(value);
      if (font) {
        fonts.set(name, font);
      }
    }
    return fonts;
  }

  private loadFont(value: PdfValue): PdfFont | undefined {
    const reference =
      value &&
      !Array.isArray(value) &&
      typeof value === 'object' &&
      value.type === 'ref'
        ? value.object
        : undefined;
    if (reference !== undefined) {
      const cached = this.fonts.get(reference);
      if (cached) {
        return cached;
      }
    }
    const dictionary = this.dict(value);
    if (!dictionary) {
      return undefined;
    }

    const subtype = this.name(dictionary.entries.get('Subtype'));
    const toUnicodeData = this.streamValue(dictionary.entries.get('ToUnicode'));
    const map = toUnicodeData ? parseToUnicode(toUnicodeData) : undefined;

    let font: PdfFont;
    if (subtype === 'Type0') {
      font = {
        map,
        codeLengths: map?.codeLengths.length ? map.codeLengths : [2],
      };
    } else {
      const encodingValue = this.dict(dictionary.entries.get('Encoding'));
      const base = baseEncoding();
      const differences = this.resolve(
        encodingValue?.entries.get('Differences'),
      );
      font = {
        map,
        encoding: Array.isArray(differences)
          ? encodingFromDifferences(base, differences)
          : base,
        codeLengths: map?.codeLengths.length ? map.codeLengths : [1],
      };
    }

    if (reference !== undefined) {
      this.fonts.set(reference, font);
    }
    return font;
  }

  private streamValue(value: PdfValue | undefined): Uint8Array | undefined {
    if (!value || Array.isArray(value) || typeof value !== 'object') {
      return undefined;
    }
    if (value.type !== 'ref') {
      return undefined;
    }
    return this.streamData(value.object);
  }

  private decodeParmsList(
    dictionary: PdfDict | undefined,
    filterCount: number,
  ): (PdfDict | undefined)[] {
    if (!dictionary) {
      return Array.from({ length: filterCount }, () => undefined);
    }
    const value =
      dictionary.entries.get('DecodeParms') ?? dictionary.entries.get('DP');
    if (!value) {
      return Array.from({ length: filterCount }, () => undefined);
    }
    if (Array.isArray(value)) {
      return value.map(item => this.dict(item));
    }
    const single = this.dict(value);
    return Array.from({ length: filterCount }, (_, index) =>
      index === 0 ? single : undefined,
    );
  }

  private parmsNumber(
    parms: PdfDict | undefined,
    key: string,
    fallback: number,
  ): number {
    const value = parms?.entries.get(key);
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : fallback;
  }

  private streamData(number: number): Uint8Array | undefined {
    const object = this.objects.get(number);
    if (!object?.stream) {
      return undefined;
    }
    const dictionary = this.dictionary(number);
    let data = object.stream;
    const filters = streamFilters(
      dictionary ?? { type: 'dict', entries: new Map() },
    );
    const parmsList = this.decodeParmsList(dictionary, filters.length);

    for (let index = 0; index < filters.length; index++) {
      const filter = filters[index];
      const parms = parmsList[index];
      const predictorOptions = {
        predictor: this.parmsNumber(parms, 'Predictor', 1),
        columns: this.parmsNumber(parms, 'Columns', 1),
        colors: this.parmsNumber(parms, 'Colors', 1),
        bitsPerComponent: this.parmsNumber(parms, 'BitsPerComponent', 8),
      };
      switch (filter) {
        case 'FlateDecode':
        case 'Fl': {
          const inflated = inflateZlib(data);
          if (!inflated) {
            return undefined;
          }
          data = applyPdfPredictor(inflated, predictorOptions);
          break;
        }
        case 'LZWDecode':
        case 'LZW': {
          const decoded = decodeLzw(
            data,
            this.parmsNumber(parms, 'EarlyChange', 1),
          );
          if (!decoded) {
            return undefined;
          }
          data = applyPdfPredictor(decoded, predictorOptions);
          break;
        }
        case 'ASCII85Decode':
        case 'A85':
          data = decodeAscii85(data);
          break;
        case 'ASCIIHexDecode':
        case 'AHx':
          data = decodeAsciiHex(data);
          break;
        case 'RunLengthDecode':
        case 'RL':
          data = decodeRunLength(data);
          break;
        default:
          return undefined;
      }
    }
    return data;
  }

  private dictionary(number: number): PdfDict | undefined {
    if (this.dictionaries.has(number)) {
      return this.dictionaries.get(number);
    }
    const object = this.objects.get(number);
    const parsed = object ? parseDictSource(object.dictionary) : undefined;
    this.dictionaries.set(number, parsed);
    return parsed;
  }

  private resolve(value: PdfValue | undefined): PdfValue | undefined {
    if (!value || Array.isArray(value) || typeof value !== 'object') {
      return value;
    }
    return value.type === 'ref' ? this.dictionary(value.object) : value;
  }

  private dict(value: PdfValue | undefined): PdfDict | undefined {
    const resolved = this.resolve(value);
    return resolved &&
      !Array.isArray(resolved) &&
      typeof resolved === 'object' &&
      resolved.type === 'dict'
      ? resolved
      : undefined;
  }

  private name(value: PdfValue | undefined): string | undefined {
    return value &&
      !Array.isArray(value) &&
      typeof value === 'object' &&
      value.type === 'name'
      ? value.value
      : undefined;
  }
}

export const chunkPdfText = (text: string): PdfChapter[] =>
  splitTextChapters(text, {
    partName: count => getString('pdfImport.partName', { count }),
  });

const startsWithHeadingLine = (text: string): boolean => {
  const line =
    text
      .split('\n')
      .find(part => part.trim())
      ?.trim() ?? '';
  return /^#{1,3}\s+/.test(line) || EXPLICIT_HEADING.test(line);
};

/**
 * Groups whole pages into ~6000-char parts with page ranges, so the
 * importer can interleave each page's images. Used when the PDF has no
 * usable outline; heading-like first lines start a new part and lend it
 * their name through the shared splitter.
 */
const groupPagesIntoChapters = (
  pageTexts: string[],
): PdfChapter[] | undefined => {
  if (!pageTexts.some(text => text.trim())) {
    return undefined;
  }
  const chapters: PdfChapter[] = [];
  let currentText = '';
  let groupStart: number | undefined;
  let part = 1;
  const flush = (endPage: number) => {
    const text = currentText.trim();
    if (text && groupStart !== undefined) {
      let name = getString('pdfImport.partName', { count: part });
      const split = splitTextChapters(text, {
        partName: count => getString('pdfImport.partName', { count }),
      });
      if (
        split.length === 1 &&
        split[0].name !== getString('pdfImport.partName', { count: 1 })
      ) {
        name = split[0].name;
      }
      chapters.push({ name, text, pageStart: groupStart, pageEnd: endPage });
      part++;
    }
    currentText = '';
    groupStart = undefined;
  };

  pageTexts.forEach((raw, pageIndex) => {
    if (groupStart === undefined) {
      groupStart = pageIndex;
    }
    const text = raw.trim();
    if (!text) {
      return;
    }
    if (
      currentText &&
      (startsWithHeadingLine(text) || currentText.length + text.length > 6000)
    ) {
      flush(pageIndex);
      groupStart = pageIndex;
    }
    currentText = currentText ? `${currentText}\n\n${text}` : text;
  });
  if (groupStart !== undefined) {
    flush(pageTexts.length);
  }
  return chapters.length ? chapters : undefined;
};

const finishPdfBook = (
  book: PdfBook,
  file: PdfFile,
  pageTexts: string[],
  streamFallback?: string,
): PdfBook => {
  const outline = file.outline();
  if (outline.length >= 2) {
    // Real bookmarks delimit the chapters; keep their titles.
    const outlineChapters: PdfChapter[] = [];
    const firstEntry = outline[0];
    if (firstEntry.pageIndex > 0) {
      const front = pageTexts
        .slice(0, firstEntry.pageIndex)
        .join('\n\n')
        .trim();
      if (front.length >= 50) {
        outlineChapters.push({
          name: getString('pdfImport.frontMatter'),
          text: front,
          pageStart: 0,
          pageEnd: firstEntry.pageIndex,
        });
      }
    }
    outline.forEach((entry, entryIndex) => {
      const end = outline[entryIndex + 1]?.pageIndex ?? pageTexts.length;
      const body = pageTexts.slice(entry.pageIndex, end).join('\n\n').trim();
      if (body.length >= 50) {
        outlineChapters.push({
          name: entry.title,
          text: body,
          pageStart: entry.pageIndex,
          pageEnd: end,
        });
      }
    });
    if (outlineChapters.length >= 2) {
      book.chapters = outlineChapters;
      return book;
    }
  }

  const grouped = groupPagesIntoChapters(pageTexts);
  if (grouped) {
    book.chapters = grouped;
    return book;
  }

  const fallbackText = pageTexts.some(Boolean)
    ? pageTexts.filter(Boolean).join('\n\n')
    : streamFallback ?? file.text();
  book.chapters = splitTextChapters(fallbackText, {
    partName: count => getString('pdfImport.partName', { count }),
    frontMatterName: getString('pdfImport.frontMatter'),
  });
  return book;
};

const openPdfFile = (bytes: Uint8Array): PdfFile => {
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error(getString('pdfImport.tooLarge'));
  }

  const header = latin1FromBytes(bytes.subarray(0, 2048));
  if (!header.includes('%PDF-')) {
    throw new Error(getString('pdfImport.invalidPdf'));
  }
  const trailer = latin1FromBytes(
    bytes.subarray(Math.max(0, bytes.length - 4096)),
  );
  if (trailer.includes('/Encrypt')) {
    throw new Error(getString('pdfImport.protectedPdf'));
  }
  return new PdfFile(bytes);
};

const baseBook = (file: PdfFile): PdfBook => {
  const book: PdfBook = {
    title: file.title,
    author: file.author,
    pages: file.pageCount,
    chapters: [],
  };
  try {
    book.cover = file.coverImage();
  } catch {
    // A broken image must never block importing the text.
  }
  return book;
};

export const extractPdfBook = (bytes: Uint8Array): PdfBook => {
  const file = openPdfFile(bytes);
  const book = baseBook(file);
  const pageTexts = removeRepeatedPageFurniture(file.pagesText());
  book.pageTexts = pageTexts;
  try {
    book.pageImages = file.pageImages();
  } catch {
    // Images are optional; text import must go on without them.
  }
  return finishPdfBook(book, file, pageTexts);
};

/**
 * Same book as extractPdfBook, but page extraction yields to the event
 * loop every few pages so importing a large PDF does not freeze the UI.
 * `onProgress` receives overall extraction progress from 0 to 1.
 */
export const extractPdfBookAsync = async (
  bytes: Uint8Array,
  onProgress?: (fraction: number) => void,
): Promise<PdfBook> => {
  const file = openPdfFile(bytes);
  const book = baseBook(file);
  const rawTexts = await file.pagesTextAsync((done, total) => {
    if (total > 0) {
      onProgress?.((done / total) * 0.5);
    }
  });
  const pageTexts = removeRepeatedPageFurniture(rawTexts);
  book.pageTexts = pageTexts;
  try {
    book.pageImages = await file.pageImagesAsync((done, total) => {
      if (total > 0) {
        onProgress?.(0.5 + (done / total) * 0.5);
      }
    });
  } catch {
    // Images are optional; text import must go on without them.
  }
  onProgress?.(1);
  const streamFallback = pageTexts.some(Boolean)
    ? undefined
    : await file.textAsync();
  return finishPdfBook(book, file, pageTexts, streamFallback);
};
