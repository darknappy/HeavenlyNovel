interface EstimableChapter {
  id: number;
  timeSpent?: number | null;
  progress?: number | null;
}

/**
 * Estimates the reading time left in the novel from the time actually spent
 * on already-read chapters (`timeSpent`, ms). Returns whole minutes, or
 * undefined when there is no usable sample yet.
 */
export const estimateRemainingMinutes = (
  chapters: readonly EstimableChapter[],
  currentChapterId: number,
): number | undefined => {
  const currentIndex = chapters.findIndex(
    chapter => chapter.id === currentChapterId,
  );
  if (currentIndex < 0) {
    return undefined;
  }

  const samples = chapters
    .slice(0, currentIndex)
    .map(chapter => chapter.timeSpent ?? 0)
    .filter(ms => ms > 0);
  if (!samples.length) {
    return undefined;
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const average = samples.reduce((sum, ms) => sum + ms, 0) / samples.length;
  // The median resists one forgotten-open chapter skewing the estimate.
  const perChapterMs = Math.min(average, median * 2) || average;

  const currentProgress = Math.min(
    100,
    Math.max(0, chapters[currentIndex].progress ?? 0),
  );
  const remainingChapters =
    chapters.length - currentIndex - 1 + (100 - currentProgress) / 100;
  const minutes = Math.round((perChapterMs * remainingChapters) / 60000);
  return minutes > 0 ? minutes : undefined;
};
