import { estimateRemainingMinutes } from '../remainingTime';

const chapter = (id: number, timeSpent: number, progress?: number) => ({
  id,
  timeSpent,
  progress: progress ?? 100,
});

describe('estimateRemainingMinutes', () => {
  it('estimates from the median of completed chapters', () => {
    const chapters = [
      chapter(1, 10 * 60000),
      chapter(2, 12 * 60000),
      chapter(3, 11 * 60000),
      chapter(4, 0, 50),
      chapter(5, 0, 0),
    ];

    // Median 11 min; remaining = 0.5 (current) + 1 chapter.
    expect(estimateRemainingMinutes(chapters, 4)).toBe(17);
  });

  it('returns undefined without any read-time sample', () => {
    const chapters = [chapter(1, 0, 20), chapter(2, 0, 0)];
    expect(estimateRemainingMinutes(chapters, 1)).toBeUndefined();
  });

  it('returns undefined for an unknown chapter', () => {
    expect(estimateRemainingMinutes([chapter(1, 60000)], 99)).toBeUndefined();
  });
});
