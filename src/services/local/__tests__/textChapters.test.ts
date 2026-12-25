import {
  joinWrappedLines,
  splitTextChapters,
  splitTextIntoParagraphs,
} from '../textChapters';

const paragraph = (text: string) => `${text} `.repeat(20).trim();

describe('splitTextChapters', () => {
  it('cuts chapters at explicit Spanish headings', () => {
    const text = [
      'Capítulo 1: El viaje',
      paragraph('Había una vez un camino largo.'),
      '',
      'Capítulo 2: La vuelta',
      paragraph('El camino de regreso fue corto.'),
    ].join('\n');

    const chapters = splitTextChapters(text);

    expect(chapters.map(chapter => chapter.name)).toEqual([
      'Capítulo 1: El viaje',
      'Capítulo 2: La vuelta',
    ]);
    expect(chapters[0].text).toContain('camino largo');
    expect(chapters[1].text).toContain('camino de regreso');
  });

  it('cuts chapters at markdown headings emitted by document parsers', () => {
    const text = [
      '## El despertar',
      paragraph('Algo se movió en la oscuridad del bosque.'),
      '',
      '## La caída',
      paragraph('Todo se vino abajo en un instante.'),
    ].join('\n');

    const chapters = splitTextChapters(text);

    expect(chapters.map(chapter => chapter.name)).toEqual([
      'El despertar',
      'La caída',
    ]);
  });

  it('falls back to sized parts when there are no headings', () => {
    const text = Array.from({ length: 30 }, () =>
      paragraph('Una línea más del diario de viaje.'),
    ).join('\n\n');

    const chapters = splitTextChapters(text, {
      partName: count => `Parte ${count}`,
      maxCharsPerPart: 1000,
    });

    expect(chapters.length).toBeGreaterThan(1);
    expect(chapters[0].name).toBe('Parte 1');
    expect(
      chapters.map(chapter => chapter.text.length).some(len => len > 1000),
    ).toBe(false);
  });

  it('rejects a table of contents instead of shattering the book', () => {
    const toc = Array.from(
      { length: 8 },
      (_, i) => `Capítulo ${i + 1} .......... ${i + 3}`,
    ).join('\n');
    const text = `${toc}\n\n${paragraph(
      'El contenido real empieza aquí y sigue durante mucho rato.',
    )}`;

    const chapters = splitTextChapters(text, {
      partName: count => `Parte ${count}`,
    });

    expect(chapters).toHaveLength(1);
    expect(chapters[0].name).toBe('Parte 1');
    expect(chapters[0].text).toContain('contenido real');
  });

  it('treats form feeds as paragraph breaks before headings', () => {
    const text = [
      'Capítulo 1',
      paragraph('Primera parte del texto con contenido de sobra.'),
      '\f',
      'Capítulo 2',
      paragraph('Segunda parte del texto con contenido de sobra.'),
    ].join('\n');

    const chapters = splitTextChapters(text);

    expect(chapters.map(chapter => chapter.name)).toEqual([
      'Capítulo 1',
      'Capítulo 2',
    ]);
  });

  it('names long front matter separately', () => {
    const text = [
      paragraph('Página de título y notas preliminares del editor.'),
      '',
      'Capítulo 1',
      paragraph('Por fin empieza la historia que queríamos leer.'),
    ].join('\n');

    const chapters = splitTextChapters(text, {
      frontMatterName: 'Páginas iniciales',
    });

    expect(chapters[0].name).toBe('Páginas iniciales');
    expect(chapters[1].name).toBe('Capítulo 1');
  });
});

describe('joinWrappedLines / splitTextIntoParagraphs', () => {
  it('joins wrapped lines and repairs hyphenated words', () => {
    expect(joinWrappedLines('Había una pala-\nbra rota\nen dos líneas.')).toBe(
      'Había una palabra rota en dos líneas.',
    );
  });

  it('keeps blank-line paragraph separations', () => {
    expect(
      splitTextIntoParagraphs(
        'Primera línea\ncontinúa aquí.\n\nSegundo párrafo.',
      ),
    ).toEqual(['Primera línea continúa aquí.', 'Segundo párrafo.']);
  });
});
