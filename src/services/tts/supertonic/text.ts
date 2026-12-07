/**
 * Text preparation for Supertonic.
 *
 * The model reads numbers, dates, abbreviations and decorative symbols
 * literally when they reach it as-is, and it drifts into a foreign accent when
 * the language tag is missing. This module ports the useful parts of the
 * Superaudio reference pipeline: Spanish normalization, sentence grouping and
 * language resolution.
 */

/** Bump when a change here makes previously cached audio sound different. */
export const SUPERTONIC_TEXT_VERSION = 'es1';

const SUPERTONIC_LANGUAGES = new Set([
  'ar',
  'bg',
  'cs',
  'da',
  'de',
  'el',
  'en',
  'es',
  'et',
  'fi',
  'fr',
  'hi',
  'hr',
  'hu',
  'id',
  'it',
  'ja',
  'ko',
  'lt',
  'lv',
  'nl',
  'na',
  'pl',
  'pt',
  'ro',
  'ru',
  'sk',
  'sl',
  'sv',
  'tr',
  'uk',
  'vi',
]);

const LANGUAGE_ALIASES: Record<string, string> = {
  english: 'en',
  ingles: 'en',
  'inglés': 'en',
  spanish: 'es',
  espanol: 'es',
  'español': 'es',
  castellano: 'es',
  portuguese: 'pt',
  portugues: 'pt',
  'português': 'pt',
  french: 'fr',
  frances: 'fr',
  'français': 'fr',
  german: 'de',
  aleman: 'de',
  'alemán': 'de',
  deutsch: 'de',
  italian: 'it',
  italiano: 'it',
  japanese: 'ja',
  japones: 'ja',
  'japonés': 'ja',
  '日本語': 'ja',
  korean: 'ko',
  coreano: 'ko',
  '한국어': 'ko',
  '조선말': 'ko',
  chinese: 'na',
  chino: 'na',
  '中文': 'na',
  '中文, 汉语, 漢語': 'na',
  russian: 'ru',
  ruso: 'ru',
  'русский': 'ru',
  ukrainian: 'uk',
  ucraniano: 'uk',
  'українська': 'uk',
  arabic: 'ar',
  arabe: 'ar',
  'árabe': 'ar',
  'العربية': 'ar',
  vietnamese: 'vi',
  vietnamita: 'vi',
  'tiếng việt': 'vi',
  polish: 'pl',
  polaco: 'pl',
  polski: 'pl',
  turkish: 'tr',
  turco: 'tr',
  'türkçe': 'tr',
  indonesian: 'id',
  indonesio: 'id',
  'bahasa indonesia': 'id',
  dutch: 'nl',
  neerlandes: 'nl',
  'nederlands': 'nl',
  greek: 'el',
  griego: 'el',
  'ελληνικά': 'el',
  hindi: 'hi',
  'हिन्दी': 'hi',
  multi: 'na',
  multiple: 'na',
};

/** Maps a plugin language name or ISO code to a Supertonic language code. */
export const mapSupertonicLanguage = (value?: string): string | undefined => {
  const raw = value?.trim().toLowerCase();
  if (!raw) {
    return undefined;
  }
  const alias = LANGUAGE_ALIASES[raw];
  if (alias) {
    return alias;
  }
  const code = raw.split(/[-_]/)[0];
  if (!code) {
    return 'na';
  }
  if (code === 'zh' || code === 'cmn' || code === 'yue' || code === 'th') {
    // Chinese and Thai are not supported by Supertonic 3.
    return 'na';
  }
  return SUPERTONIC_LANGUAGES.has(code) ? code : 'na';
};

/** Detects the language of a paragraph when the reader has no better answer. */
export const detectSupertonicLanguage = (text: string): string => {
  if (/[\u3040-\u30ff]/.test(text)) {
    return 'ja';
  }
  if (/[\uac00-\ud7af]/.test(text)) {
    return 'ko';
  }
  if (/[\u4e00-\u9fff]/.test(text)) {
    return 'na';
  }
  if (/[\u0400-\u04ff]/.test(text)) {
    return 'ru';
  }
  if (/[\u0600-\u06ff]/.test(text)) {
    return 'ar';
  }
  if (/[\u0900-\u097f]/.test(text)) {
    return 'hi';
  }
  if (/[\u0370-\u03ff]/.test(text)) {
    return 'el';
  }
  if (/[\u0e00-\u0e7f]/.test(text)) {
    return 'na';
  }
  if (/[đĐơƠưƯ]/.test(text)) {
    return 'vi';
  }

  const words = new Set(
    text.toLowerCase().match(/[a-záéíóúüñãõçàèìòùâêîôûäöüßœ]+/g) ?? [],
  );
  const score = (markers: string[]) =>
    markers.reduce((total, word) => total + (words.has(word) ? 1 : 0), 0);

  const scores: [string, number][] = [
    [
      'es',
      score([
        'el',
        'la',
        'los',
        'las',
        'de',
        'que',
        'y',
        'en',
        'un',
        'una',
        'del',
        'se',
        'con',
        'por',
        'para',
        'es',
        'no',
        'su',
        'al',
        'lo',
        'como',
        'más',
        'pero',
        'sus',
        'le',
        'ya',
        'o',
        'este',
        'sí',
        'porque',
        'esta',
        'entre',
        'cuando',
        'muy',
        'sin',
        'sobre',
        'también',
        'me',
        'hasta',
        'hay',
        'donde',
        'quien',
        'desde',
        'todo',
        'nos',
        'durante',
        'todos',
        'uno',
        'les',
        'ni',
        'contra',
        'otros',
        'ese',
        'eso',
        'ellos',
        'esto',
        'qué',
        'yo',
        'otro',
        'él',
        'tanto',
        'esa',
        'estos',
        'mucho',
        'quienes',
        'nada',
        'muchos',
        'cual',
        'poco',
        'ella',
        'estar',
        'estas',
        'algunas',
        'algo',
        'nosotros',
        'mis',
        'tú',
        'te',
        'ti',
        'tu',
        'tus',
        'ellas',
        'os',
        'mío',
        'mía',
        'tuyo',
        'tuya',
        'suyo',
        'suya',
        'nuestro',
        'nuestra',
      ]),
    ],
    [
      'pt',
      score([
        'não',
        'uma',
        'com',
        'para',
        'que',
        'ele',
        'ela',
        'você',
        'os',
        'as',
        'dos',
        'das',
        'um',
        'em',
        'por',
        'mais',
        'mas',
        'como',
        'seu',
        'sua',
        'isso',
        'isto',
        'ao',
        'já',
        'também',
        'foi',
        'ser',
        'tem',
        'muito',
        'quando',
        'onde',
        'ou',
      ]),
    ],
    [
      'fr',
      score([
        'le',
        'la',
        'les',
        'des',
        'une',
        'et',
        'est',
        'que',
        'qui',
        'dans',
        'pour',
        'pas',
        'sur',
        'avec',
        'son',
        'sa',
        'ses',
        'il',
        'elle',
        'ils',
        'elles',
        'au',
        'aux',
        'ce',
        'cette',
        'ces',
        'mais',
        'plus',
        'comme',
        'tout',
        'tous',
        'très',
        'être',
        'avoir',
      ]),
    ],
    [
      'de',
      score([
        'der',
        'die',
        'das',
        'und',
        'ist',
        'nicht',
        'ein',
        'eine',
        'mit',
        'von',
        'den',
        'zu',
        'sich',
        'des',
        'auf',
        'für',
        'im',
        'dem',
        'dass',
        'sie',
        'er',
        'es',
        'wir',
        'ihr',
        'auch',
        'als',
        'bei',
        'aus',
        'nach',
        'wie',
        'aber',
        'oder',
        'nur',
        'noch',
        'sehr',
      ]),
    ],
    [
      'it',
      score([
        'il',
        'lo',
        'la',
        'gli',
        'le',
        'di',
        'che',
        'e',
        'un',
        'una',
        'per',
        'con',
        'non',
        'sono',
        'da',
        'del',
        'della',
        'dei',
        'delle',
        'al',
        'alla',
        'in',
        'su',
        'come',
        'più',
        'ma',
        'anche',
        'questo',
        'questa',
      ]),
    ],
    [
      'en',
      score([
        'the',
        'and',
        'of',
        'to',
        'in',
        'is',
        'that',
        'it',
        'was',
        'he',
        'she',
        'they',
        'with',
        'for',
        'as',
        'his',
        'her',
        'on',
        'at',
        'by',
        'be',
        'this',
        'from',
        'or',
        'an',
        'but',
        'not',
        'are',
        'have',
        'had',
        'were',
        'you',
        'we',
        'their',
        'has',
        'can',
        'will',
        'would',
        'there',
        'what',
        'all',
        'when',
        'who',
      ]),
    ],
  ];

  const best = scores.reduce((winner, entry) =>
    entry[1] > winner[1] ? entry : winner,
  );
  if (best[1] >= 2) {
    return best[0];
  }

  if (/[¿¡]/.test(text) || /[ñÑ]/.test(text)) {
    return 'es';
  }
  if (/[ãõÃÕ]/.test(text)) {
    return 'pt';
  }
  if (/[ßẞ]/.test(text) || /[äöüÄÖÜ]/.test(text)) {
    return 'de';
  }
  if (/[œŒ]/.test(text) || /[àèùÀÈÙ]/.test(text)) {
    return 'fr';
  }
  if (/[çÇ]/.test(text)) {
    return 'fr';
  }
  return 'na';
};

export const resolveSupertonicLanguage = (
  explicit: string | undefined,
  text: string,
): string => mapSupertonicLanguage(explicit) ?? detectSupertonicLanguage(text);

// ---------------------------------------------------------------- numbers

const UNITS = [
  'cero',
  'uno',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'trece',
  'catorce',
  'quince',
  'dieciséis',
  'diecisiete',
  'dieciocho',
  'diecinueve',
];

const TENS = [
  '',
  'diez',
  'veinte',
  'treinta',
  'cuarenta',
  'cincuenta',
  'sesenta',
  'setenta',
  'ochenta',
  'noventa',
];

const HUNDREDS = [
  '',
  'ciento',
  'doscientos',
  'trescientos',
  'cuatrocientos',
  'quinientos',
  'seiscientos',
  'setecientos',
  'ochocientos',
  'novecientos',
];

const SPECIAL_TWENTIES: Record<number, string> = {
  22: 'veintidós',
  23: 'veintitrés',
  26: 'veintiséis',
};

const underHundred = (value: number): string => {
  if (value < 20) {
    return UNITS[value]!;
  }
  if (value < 30) {
    return SPECIAL_TWENTIES[value] ?? `veinti${UNITS[value - 20]}`;
  }
  const ten = Math.floor(value / 10);
  const unit = value % 10;
  return unit ? `${TENS[ten]} y ${UNITS[unit]}` : TENS[ten]!;
};

const underThousand = (value: number): string => {
  if (value < 100) {
    return underHundred(value);
  }
  if (value === 100) {
    return 'cien';
  }
  const hundred = Math.floor(value / 100);
  const rest = value % 100;
  const head = HUNDREDS[hundred] ?? '';
  return rest ? `${head} ${underHundred(rest)}`.trim() : head;
};

const underMillion = (value: number): string => {
  if (value < 1000) {
    return underThousand(value);
  }
  const thousands = Math.floor(value / 1000);
  const rest = value % 1000;
  const head = thousands === 1 ? 'mil' : `${underThousand(thousands)} mil`;
  return rest ? `${head} ${underThousand(rest)}` : head;
};

export const numberToSpanish = (value: number): string => {
  if (!Number.isFinite(value) || value < 0) {
    return '';
  }
  if (value < 1_000_000) {
    return underMillion(value);
  }
  const millions = Math.floor(value / 1_000_000);
  const rest = value % 1_000_000;
  const head =
    millions === 1 ? 'un millón' : `${underMillion(millions)} millones`;
  return rest ? `${head} ${underMillion(rest)}` : head;
};

const MAX_NUMBER = 999_999_999;
const NUM = '\\d+(?:[.,]\\d+)*';

/** Converts a written Spanish number to words, or returns null if unsure. */
export const writtenNumberToSpanish = (raw: string): string | null => {
  let token = raw.trim().replace(/\s+/g, '');
  let sign = '';
  if (token.startsWith('-') || token.startsWith('+')) {
    sign = token.startsWith('-') ? 'menos ' : '';
    token = token.slice(1);
  }
  if (!new RegExp(`^${NUM}$`).test(token)) {
    return null;
  }

  const lastDot = token.lastIndexOf('.');
  const lastComma = token.lastIndexOf(',');
  let decimalSeparator = '';
  if (lastDot >= 0 && lastComma >= 0) {
    decimalSeparator = lastDot > lastComma ? '.' : ',';
  } else if (lastComma >= 0) {
    decimalSeparator = ',';
  } else if (lastDot >= 0) {
    const parts = token.split('.');
    const thousands =
      parts.length > 1 &&
      parts[0]!.length <= 3 &&
      parts.slice(1).every(part => part.length === 3);
    decimalSeparator = thousands ? '' : '.';
  }

  let integerPart = token;
  let fractionPart = '';
  if (decimalSeparator) {
    const cut = token.lastIndexOf(decimalSeparator);
    integerPart = token.slice(0, cut);
    fractionPart = token.slice(cut + 1);
    integerPart = integerPart.replace(/[.,]/g, '');
  } else {
    integerPart = token.replace(/[.,]/g, '');
  }

  if (!integerPart || !/^\d+$/.test(integerPart)) {
    return null;
  }
  if (integerPart.length > 1 && integerPart.startsWith('0')) {
    const digits = integerPart
      .split('')
      .map(digit => UNITS[Number(digit)])
      .join(' ');
    return fractionPart
      ? `${sign}${digits} coma ${fractionPart}`
      : `${sign}${digits}`;
  }

  const integerValue = Number(integerPart);
  if (!Number.isSafeInteger(integerValue) || integerValue > MAX_NUMBER) {
    return null;
  }
  const words = `${sign}${numberToSpanish(integerValue)}`;
  if (!fractionPart) {
    return words;
  }
  if (/^0+$/.test(fractionPart)) {
    return words;
  }
  const fractionWords =
    fractionPart.length > 1 && fractionPart.startsWith('0')
      ? fractionPart
          .split('')
          .map(digit => UNITS[Number(digit)])
          .join(' ')
      : numberToSpanish(Number(fractionPart));
  return `${words} coma ${fractionWords}`;
};

// ---------------------------------------------------------------- reminders

const SPANISH_ABBREVIATIONS: Record<string, string> = {
  'EE. UU.': 'Estados Unidos',
  'p. ej.': 'por ejemplo',
  'a. C.': 'antes de Cristo',
  'd. C.': 'después de Cristo',
  'Srta.': 'Señorita',
  'Sra.': 'Señora',
  'Sr.': 'Señor',
  'Dr.': 'Doctor',
  'Dra.': 'Doctora',
  'Ud.': 'usted',
  'Uds.': 'ustedes',
  'etc.': 'etcétera',
  'págs.': 'páginas',
  'pág.': 'página',
  'caps.': 'capítulos',
  'cap.': 'capítulo',
  'n.º': 'número',
  'n.°': 'número',
  'N.º': 'número',
  'N.°': 'número',
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const matchCase = (original: string, replacement: string): string => {
  if (original.length > 1 && original === original.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0]?.toUpperCase()) {
    return replacement[0]!.toUpperCase() + replacement.slice(1);
  }
  return replacement;
};

const applyAbbreviations = (text: string): string => {
  let result = text;
  const entries = Object.entries(SPANISH_ABBREVIATIONS).sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [abbreviation, full] of entries) {
    const pattern = new RegExp(
      `(^|[^A-Za-zÀ-ÖØ-öø-ÿ0-9])${escapeRegExp(
        abbreviation,
      )}(?![A-Za-zÀ-ÖØ-öø-ÿ0-9])`,
      'gi',
    );
    result = result.replace(pattern, (match, prefix: string) => {
      const found = match.slice(prefix.length);
      return `${prefix}${matchCase(found, full)}`;
    });
  }
  return result;
};

// ---------------------------------------------------------------- numbers

const MONTHS = [
  '',
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const UNITS_MAP: Record<string, string> = {
  'km/h': 'kilómetros por hora',
  km: 'kilómetros',
  kg: 'kilogramos',
  cm: 'centímetros',
  mm: 'milímetros',
  ml: 'mililitros',
  mg: 'miligramos',
  gb: 'gigabytes',
  mb: 'megabytes',
  kb: 'kilobytes',
  '°c': 'grados centígrados',
  '°f': 'grados Fahrenheit',
  'm²': 'metros cuadrados',
  m2: 'metros cuadrados',
  l: 'litros',
  h: 'horas',
  min: 'minutos',
  s: 'segundos',
  m: 'metros',
};

const ORDINALS = [
  '',
  'primero',
  'segundo',
  'tercero',
  'cuarto',
  'quinto',
  'sexto',
  'séptimo',
  'octavo',
  'noveno',
  'décimo',
];

const ROMAN_VALUES: Record<string, number> = {
  I: 1,
  V: 5,
  X: 10,
  L: 50,
  C: 100,
  D: 500,
  M: 1000,
};

const romanToNumber = (value: string): number => {
  let total = 0;
  let previous = 0;
  for (let index = value.length - 1; index >= 0; index -= 1) {
    const current = ROMAN_VALUES[value[index]!.toUpperCase()] ?? 0;
    if (current < previous) {
      total -= current;
    } else {
      total += current;
      previous = current;
    }
  }
  return total;
};

const applyNumbers = (text: string): string => {
  let result = text;

  // Dates and times first: their components must not be read one by one.
  result = result.replace(
    /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/g,
    (match, dayText: string, monthText: string, yearText: string) => {
      const day = Number(dayText);
      const month = Number(monthText);
      let year = Number(yearText);
      if (day < 1 || day > 31 || month < 1 || month > 12) {
        return match;
      }
      if (year < 100) {
        year += year < 70 ? 2000 : 1900;
      }
      return `${numberToSpanish(day)} de ${MONTHS[month]} de ${numberToSpanish(
        year,
      )}`;
    },
  );

  result = result.replace(
    /\b(\d{1,2}):(\d{2})\b/g,
    (match, hourText: string, minuteText: string) => {
      const hour = Number(hourText);
      const minute = Number(minuteText);
      if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        return match;
      }
      const hourWords = hour === 1 ? 'una' : numberToSpanish(hour);
      if (minute === 0) {
        return `${hourWords} en punto`;
      }
      if (minute === 30) {
        return `${hourWords} y media`;
      }
      return `${hourWords} y ${numberToSpanish(minute)}`;
    },
  );

  result = result.replace(
    /\b(\d{1,3})\s*\.?\s*[ºª]\b/gi,
    (match, valueText: string) => {
      const value = Number(valueText);
      return ORDINALS[value] ?? numberToSpanish(value);
    },
  );

  result = result.replace(
    /\b(siglo|capítulo|capitulo|tomo|libro|parte|acto|escena)\s+([IVXLCDM]+)\b/gi,
    (match, prefix: string, roman: string) => {
      const value = romanToNumber(roman);
      return value > 0 ? `${prefix} ${numberToSpanish(value)}` : match;
    },
  );

  result = result.replace(
    new RegExp(`(${NUM})\\s*%`, 'g'),
    (match, numberText: string) => {
      const words = writtenNumberToSpanish(numberText);
      return words ? `${words} por ciento` : match;
    },
  );

  result = result.replace(
    new RegExp(`(${NUM})\\s*(€|\\$|£)`, 'g'),
    (match, numberText: string, symbol: string) => {
      const words = writtenNumberToSpanish(numberText);
      if (!words) {
        return match;
      }
      const currency =
        symbol === '€' ? 'euros' : symbol === '$' ? 'dólares' : 'libras';
      return `${words} ${currency}`;
    },
  );

  result = result.replace(
    new RegExp(`(€|\\$|£)\\s*(${NUM})`, 'g'),
    (match, symbol: string, numberText: string) => {
      const words = writtenNumberToSpanish(numberText);
      if (!words) {
        return match;
      }
      const currency =
        symbol === '€' ? 'euros' : symbol === '$' ? 'dólares' : 'libras';
      return `${words} ${currency}`;
    },
  );

  const unitEntries = Object.entries(UNITS_MAP).sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [unit, spoken] of unitEntries) {
    result = result.replace(
      new RegExp(`(${NUM})\\s*${escapeRegExp(unit)}(?![A-Za-z0-9])`, 'gi'),
      (match, numberText: string) => {
        const words = writtenNumberToSpanish(numberText);
        return words ? `${words} ${spoken}` : match;
      },
    );
  }

  // Any number left on its own, keeping the separating character intact.
  result = result.replace(
    new RegExp(
      `(^|[^A-Za-zÀ-ÖØ-öø-ÿ0-9.,])([+-]?${NUM})(?=$|[^A-Za-z0-9])`,
      'g',
    ),
    (match, prefix: string, numberText: string) => {
      const words = writtenNumberToSpanish(numberText);
      return words ? `${prefix}${words}` : match;
    },
  );

  return result;
};

// ---------------------------------------------------------------- cleaning

const CJK_PUNCTUATION: Record<string, string> = {
  '。': '.',
  '、': ',',
  '！': '!',
  '？': '?',
  '：': ':',
  '；': ';',
  '…': '...',
  '⋯': '...',
  '「': '"',
  '」': '"',
  '『': '"',
  '』': '"',
  '【': '',
  '】': '',
  '〈': '',
  '〉': '',
  '“': '"',
  '”': '"',
  '„': '"',
  '\u200b': '',
  '\ufeff': '',
};

const DECORATIVE_SYMBOLS = [
  '◆',
  '◇',
  '■',
  '□',
  '●',
  '○',
  '※',
  '★',
  '☆',
  '✦',
  '✧',
  '►',
  '▼',
  '▲',
  '▬',
  '━',
  '·',
  '•',
  '~',
];

const OPENING_QUOTES = ['"', '“', '«'];
const CLOSING_QUOTES = ['"', '”', '»'];

const openingPosition = (
  sentence: string,
  punctuationIndex: number,
): number => {
  const prefix = /^\s*(?:[—–-]+\s*)*/.exec(sentence);
  if (prefix && prefix[0].length > 0 && prefix[0].length <= punctuationIndex) {
    const remainder = sentence.slice(prefix[0].length, punctuationIndex).trim();
    if (!OPENING_QUOTES.some(quote => remainder.startsWith(quote))) {
      return prefix[0].length;
    }
  }

  for (let position = punctuationIndex - 1; position >= 0; position -= 1) {
    if (!OPENING_QUOTES.includes(sentence[position]!)) {
      continue;
    }
    const between = sentence.slice(position + 1, punctuationIndex);
    if (!CLOSING_QUOTES.some(quote => between.includes(quote))) {
      return position + 1;
    }
  }

  const dash = /^\s*[—–-]+\s*/.exec(sentence);
  if (dash && dash[0].length < sentence.length) {
    return dash[0].length;
  }
  return 0;
};

const ensureOpeningMarks = (text: string): string => {
  let result = '';
  let start = 0;
  const boundary = /[.!?]+["'”»]*(?=\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = boundary.exec(text))) {
    const end = match.index + match[0].length;
    let sentence = text.slice(start, end);
    const stripped = sentence.replace(/\s+$/, '');
    const bare = stripped.replace(/["'”»]+$/, '');
    if (bare.endsWith('?') && !sentence.includes('¿')) {
      const position = openingPosition(sentence, bare.length - 1);
      sentence = `${sentence.slice(0, position)}¿${sentence.slice(position)}`;
    } else if (bare.endsWith('!') && !sentence.includes('¡')) {
      const position = openingPosition(sentence, bare.length - 1);
      sentence = `${sentence.slice(0, position)}¡${sentence.slice(position)}`;
    }
    result += sentence;
    const whitespace = /^\s*/.exec(text.slice(end))?.[0] ?? '';
    result += whitespace;
    start = end + whitespace.length;
  }
  result += text.slice(start);
  return result;
};

const stripTags = (text: string): string =>
  text.replace(/<\/?[A-Za-z][^>]{0,40}>/g, ' ');

const stripEmoji = (text: string): string =>
  text.replace(
    /[\u{1f300}-\u{1faff}\u{1f1e6}-\u{1f1ff}\u{2600}-\u{27bf}]/gu,
    ' ',
  );

/** Normalizes a paragraph so the model reads it as Spanish prose. */
export const normalizeSupertonicText = (text: string): string => {
  let result = text.normalize('NFC');
  result = stripTags(result);
  result = stripEmoji(result);

  for (const [from, to] of Object.entries(CJK_PUNCTUATION)) {
    result = result.split(from).join(to);
  }

  result = applyAbbreviations(result);
  result = applyNumbers(result);

  for (const symbol of DECORATIVE_SYMBOLS) {
    result = result.split(symbol).join(' ');
  }

  result = result.replace(/\r/g, '\n');
  result = result.replace(/[ \t]+/g, ' ');
  result = result.replace(/\n{3,}/g, '\n\n');
  result = result.replace(/,+/g, ',');
  result = result.replace(/([!?])\1{2,}/g, '$1$1');
  // Separates a dash used as an aside without breaking hyphenated words.
  result = result.replace(/(\w)\s*–\s*(?=\w)/g, '$1-');
  result = result.replace(/[^\S\n]+/g, ' ');

  result = ensureOpeningMarks(result);
  result = result
    .split('')
    .filter(
      character => character === '\n' || character === '\t' || character >= ' ',
    )
    .join('');

  return result
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/** Splits normalized text into sentence groups the model can read in one go. */
export const splitSupertonicText = (text: string, maxChars = 220): string[] => {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  const limit = Math.max(40, maxChars);
  if (trimmed.length <= limit) {
    return [trimmed];
  }

  const sentences: string[] = [];
  let start = 0;
  for (let index = 0; index < trimmed.length; index += 1) {
    const character = trimmed[index]!;
    if (!'.!?…'.includes(character)) {
      continue;
    }
    let end = index + 1;
    while (end < trimmed.length && '.!?…'.includes(trimmed[end]!)) {
      end += 1;
    }
    while (end < trimmed.length && '"\'”»)]}'.includes(trimmed[end]!)) {
      end += 1;
    }
    if (end < trimmed.length && !/\s/.test(trimmed[end]!)) {
      index = end - 1;
      continue;
    }
    const piece = trimmed.slice(start, end).trim();
    if (piece) {
      sentences.push(piece);
    }
    start = end;
    while (start < trimmed.length && /\s/.test(trimmed[start]!)) {
      start += 1;
    }
    index = end - 1;
  }
  const tail = trimmed.slice(start).trim();
  if (tail) {
    sentences.push(tail);
  }

  const units: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= limit) {
      units.push(sentence);
      continue;
    }
    let rest = sentence;
    while (rest.length > limit) {
      const window = rest.slice(0, limit);
      let cut = -1;
      const separator = /[;:,—–-]\s+/g;
      let match: RegExpExecArray | null;
      while ((match = separator.exec(window))) {
        if (match.index + match[0].length >= limit * 0.45) {
          cut = match.index + match[0].length;
        }
      }
      if (cut < limit * 0.45) {
        cut = window.lastIndexOf(' ');
      }
      if (cut < limit * 0.45) {
        cut = limit;
      }
      const piece = rest.slice(0, cut).trim();
      if (!piece) {
        break;
      }
      units.push(piece);
      rest = rest.slice(cut).trim();
    }
    if (rest) {
      units.push(rest);
    }
  }

  const groups: string[] = [];
  let current = '';
  for (const unit of units) {
    if (!current) {
      current = unit;
    } else if (current.length + 1 + unit.length <= limit) {
      current = `${current} ${unit}`;
    } else {
      groups.push(current);
      current = unit;
    }
  }
  if (current) {
    groups.push(current);
  }
  return groups;
};
