import { parseTranslationCheckpoint } from '../checkpoint';

describe('parseTranslationCheckpoint', () => {
  it('starts from the beginning without a checkpoint', () => {
    expect(parseTranslationCheckpoint(undefined, 10)).toEqual({
      nextIndex: 0,
      failures: [],
    });
  });

  it('clamps the index to the chapter count', () => {
    expect(
      parseTranslationCheckpoint(JSON.stringify({ nextIndex: 50 }), 10)
        .nextIndex,
    ).toBe(10);
    expect(
      parseTranslationCheckpoint(JSON.stringify({ nextIndex: -3 }), 10)
        .nextIndex,
    ).toBe(0);
  });

  it('ignores malformed checkpoints', () => {
    expect(parseTranslationCheckpoint('{oops', 10)).toEqual({
      nextIndex: 0,
      failures: [],
    });
    expect(
      parseTranslationCheckpoint(
        JSON.stringify({ nextIndex: 3.5, failures: ['a', 2] }),
        10,
      ),
    ).toEqual({ nextIndex: 0, failures: ['a'] });
  });

  it('restores recorded failures', () => {
    expect(
      parseTranslationCheckpoint(
        JSON.stringify({ nextIndex: 2, failures: ['Capítulo 1: error'] }),
        10,
      ),
    ).toEqual({ nextIndex: 2, failures: ['Capítulo 1: error'] });
  });
});
