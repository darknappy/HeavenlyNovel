import {
  detectSupertonicLanguage,
  mapSupertonicLanguage,
  normalizeSupertonicText,
  numberToSpanish,
  resolveSupertonicLanguage,
  splitSupertonicText,
  writtenNumberToSpanish,
} from '../supertonic/text';

describe('Supertonic language resolution', () => {
  it('maps plugin language names to ISO codes', () => {
    expect(mapSupertonicLanguage('Español')).toBe('es');
    expect(mapSupertonicLanguage('English')).toBe('en');
    expect(mapSupertonicLanguage('日本語')).toBe('ja');
    expect(mapSupertonicLanguage('Português')).toBe('pt');
    expect(mapSupertonicLanguage('de-DE')).toBe('de');
  });

  it('sends unsupported languages to the neutral voice', () => {
    expect(mapSupertonicLanguage('zh')).toBe('na');
    expect(mapSupertonicLanguage('中文')).toBe('na');
    expect(mapSupertonicLanguage('klingon')).toBe('na');
    expect(mapSupertonicLanguage(undefined)).toBeUndefined();
  });

  it('detects the language when the reader does not know it', () => {
    expect(detectSupertonicLanguage('¿Qué haces aquí?')).toBe('es');
    expect(detectSupertonicLanguage('This is a simple English sentence.')).toBe(
      'en',
    );
    expect(detectSupertonicLanguage('Привет, как дела?')).toBe('ru');
    expect(detectSupertonicLanguage('これはテストです')).toBe('ja');
    expect(detectSupertonicLanguage('12345')).toBe('na');
  });

  it('prefers the explicit language over detection', () => {
    expect(resolveSupertonicLanguage('Español', 'Hello there')).toBe('es');
    expect(resolveSupertonicLanguage(undefined, 'Hola, ¿qué tal?')).toBe('es');
  });
});

describe('Spanish number reading', () => {
  it('covers the irregular forms', () => {
    expect(numberToSpanish(0)).toBe('cero');
    expect(numberToSpanish(21)).toBe('veintiuno');
    expect(numberToSpanish(22)).toBe('veintidós');
    expect(numberToSpanish(100)).toBe('cien');
    expect(numberToSpanish(101)).toBe('ciento uno');
    expect(numberToSpanish(1000)).toBe('mil');
    expect(numberToSpanish(1234)).toBe('mil doscientos treinta y cuatro');
    expect(numberToSpanish(1_000_000)).toBe('un millón');
  });

  it('reads thousands separators and decimals', () => {
    expect(writtenNumberToSpanish('1.234')).toBe(
      'mil doscientos treinta y cuatro',
    );
    expect(writtenNumberToSpanish('3,5')).toBe('tres coma cinco');
    expect(writtenNumberToSpanish('doce')).toBeNull();
  });
});

describe('normalizeSupertonicText', () => {
  it('expands abbreviations, dates, times and units', () => {
    expect(
      normalizeSupertonicText(
        'El Sr. García llegó el 12/03/2024 a las 10:30 con un 25 % menos.',
      ),
    ).toBe(
      'El Señor García llegó el doce de marzo de dos mil veinticuatro a las diez y media con un veinticinco por ciento menos.',
    );
  });

  it('adds the missing Spanish opening marks', () => {
    expect(normalizeSupertonicText('Qué haces?')).toBe('¿Qué haces?');
    expect(normalizeSupertonicText('Cuidado!')).toBe('¡Cuidado!');
    expect(normalizeSupertonicText('—Ya voy?')).toBe('—¿Ya voy?');
  });

  it('cleans decorative symbols and CJK punctuation', () => {
    expect(normalizeSupertonicText('◆ Hola。 ★')).toBe('Hola.');
  });

  it('keeps a single pass of repeated punctuation', () => {
    expect(normalizeSupertonicText('Espera!!!')).toBe('¡Espera!!');
  });
});

describe('splitSupertonicText', () => {
  it('groups short sentences up to the limit', () => {
    const text =
      'Uno. Dos. Tres. Cuatro. Cinco. Seis. Siete. Ocho. Nueve. Diez. Once. Doce.';
    const groups = splitSupertonicText(text, 50);

    expect(groups.length).toBeGreaterThan(1);
    expect(groups.every(group => group.length <= 50)).toBe(true);
    expect(groups.join(' ')).toBe(text);
  });

  it('splits a long sentence without losing its words', () => {
    const text =
      'Primera parte de la frase con muchas palabras, segunda parte de la frase con muchas palabras y un final.';
    const groups = splitSupertonicText(text, 60);

    expect(groups.length).toBeGreaterThan(1);
    expect(groups.every(group => group.length <= 60)).toBe(true);
    expect(groups.join(' ')).toBe(text);
  });

  it('returns nothing for blank text', () => {
    expect(splitSupertonicText('   ')).toEqual([]);
  });
});
