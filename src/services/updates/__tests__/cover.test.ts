import { defaultCover } from '@plugins/helpers/constants';

import { isMissingCover, resolveCoverValue } from '../cover';

const LOCAL = 'file:///data/Novels/plugin/1/cover.png?123';
const REMOTE = 'https://example.org/cover.jpg';
const DOWNLOADED = 'file:///data/Novels/plugin/1/cover.png?456';

describe('cover stability', () => {
  it('treats empty and placeholder covers as missing', () => {
    expect(isMissingCover(undefined)).toBe(true);
    expect(isMissingCover(null)).toBe(true);
    expect(isMissingCover('   ')).toBe(true);
    expect(isMissingCover(defaultCover)).toBe(true);
    expect(isMissingCover(LOCAL)).toBe(false);
  });

  it('never clears a cover when the download failed or the source has none', () => {
    expect(resolveCoverValue(LOCAL, undefined, true)).toBeUndefined();
    expect(resolveCoverValue(REMOTE, undefined, false)).toBeUndefined();
    expect(resolveCoverValue(null, undefined, true)).toBeUndefined();
  });

  it('fills a missing cover from a successful download in any flow', () => {
    expect(resolveCoverValue(null, DOWNLOADED, undefined)).toBe(DOWNLOADED);
    expect(resolveCoverValue(defaultCover, DOWNLOADED, false)).toBe(DOWNLOADED);
    expect(resolveCoverValue('', DOWNLOADED, false)).toBe(DOWNLOADED);
  });

  it('secures a still-remote cover to a local file when the download works', () => {
    expect(resolveCoverValue(REMOTE, DOWNLOADED, undefined)).toBe(DOWNLOADED);
  });

  it('keeps a local cover in background updates, replaces it only on manual refresh', () => {
    expect(resolveCoverValue(LOCAL, DOWNLOADED, undefined)).toBeUndefined();
    expect(resolveCoverValue(LOCAL, DOWNLOADED, false)).toBeUndefined();
    expect(resolveCoverValue(LOCAL, DOWNLOADED, true)).toBe(DOWNLOADED);
  });
});
