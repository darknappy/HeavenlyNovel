import { getString } from '@i18n/translations';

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
export const MAX_PDF_BYTES = 96 * 1024 * 1024;
const MAX_RANGE_CODES = 65_536;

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

const flushLine = (lines: string[], current: string[]): void => {
  const text = tidy(current.join(''));
  if (text) {
    lines.push(text);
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

  const show = (value: PdfValue | undefined): void => {
    if (!value || Array.isArray(value) || typeof value !== 'object') {
      return;
    }
    if (value.type !== 'string') {
      return;
    }
    current.push(decodeWithFont(value.bytes, font));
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
        flushLine(lines, current);
        show(operands[operands.length - 1]);
        break;
      case '"':
        flushLine(lines, current);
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
              }
            } else {
              show(item);
            }
          }
        }
        break;
      }
      case 'Td':
      case 'TD': {
        const y = operands[operands.length - 1];
        if (typeof y === 'number' && Math.abs(y) > 0.01) {
          flushLine(lines, current);
        }
        break;
      }
      case 'T*':
        flushLine(lines, current);
        break;
      case 'Tm': {
        const y = operands[5];
        if (
          typeof y === 'number' &&
          lastY !== undefined &&
          Math.abs(y - lastY) > 0.01
        ) {
          flushLine(lines, current);
        }
        if (typeof y === 'number') {
          lastY = y;
        }
        break;
      }
      case 'ET':
        flushLine(lines, current);
        break;
      case 'BI':
        skipInlineImage(content, lexer);
        break;
      default:
        break;
    }
    operands = [];
  }

  flushLine(lines, current);
  return tidy(lines.join('\n'));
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
    const parts: string[] = [];
    for (const page of this.pages) {
      const extracted = this.extractPage(page.dictionary, page.resources);
      if (extracted.trim()) {
        parts.push(extracted.trim());
      }
    }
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
        if (
          dataEnd < dataStart ||
          dataEnd > this.source.length ||
          !this.source.startsWith('endstream', dataEnd)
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
        this.pages.push({ dictionary, resources });
      }
    };

    if (root) {
      walk(root, undefined, 0);
    }
    if (!this.pages.length) {
      for (const object of this.objects.values()) {
        const dictionary = parseDictSource(object.dictionary);
        if (
          dictionary &&
          this.name(dictionary.entries.get('Type')) === 'Page'
        ) {
          this.pages.push({
            dictionary,
            resources: this.dict(dictionary.entries.get('Resources')),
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
      chapters.push({
        name: getString('pdfImport.partName', { count: part }),
        text: chunk,
      });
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

  const file = new PdfFile(bytes);
  const book: PdfBook = {
    title: file.title,
    author: file.author,
    pages: file.pageCount,
    chapters: [],
  };

  book.chapters = chunkPdfText(file.text());
  return book;
};
