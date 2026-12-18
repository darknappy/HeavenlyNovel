import { defaultCover } from '@plugins/helpers/constants';

/** A cover counts as missing when empty or the shared placeholder URL. */
export const isMissingCover = (cover?: string | null): boolean =>
  !cover?.trim() || cover.trim() === defaultCover;

const isRemoteCover = (cover: string): boolean => /^https?:\/\//i.test(cover);

/**
 * Decide which cover to store after a refresh attempt.
 *
 * Returns `undefined` when the caller must leave the stored cover untouched:
 * the download failed (or the source had no cover), or a local cover already
 * exists and this refresh is not a manual refresh of this novel. A missing
 * or still-remote cover can always be replaced by a successful download; an
 * existing local cover is only replaced when the user refreshed this novel
 * manually and the download succeeded.
 */
export const resolveCoverValue = (
  existingCover: string | null | undefined,
  downloadedCover: string | undefined,
  manual: boolean | undefined,
): string | undefined => {
  if (!downloadedCover || isMissingCover(downloadedCover)) {
    return undefined;
  }
  const existing = existingCover?.trim() ?? '';
  if (isMissingCover(existing) || isRemoteCover(existing)) {
    return downloadedCover;
  }
  return manual ? downloadedCover : undefined;
};
