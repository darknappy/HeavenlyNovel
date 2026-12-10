import type { NovelItem } from '@plugins/types';
import { mergeSourceNovels } from '../sourceNovels';

const novel = (path: string, name = path): NovelItem => ({
  id: undefined,
  name,
  path,
});

describe('mergeSourceNovels', () => {
  it('appends new novels and drops repeated paths', () => {
    const merged = mergeSourceNovels(
      [novel('/one')],
      [novel('/two'), novel('/one'), novel('/three')],
    );

    expect(merged.map(item => item.path)).toEqual(['/one', '/two', '/three']);
  });

  it('drops duplicates inside the incoming page', () => {
    const merged = mergeSourceNovels([], [novel('/one'), novel('/one')]);

    expect(merged).toHaveLength(1);
  });

  it('keeps entries without a path so a source bug does not hide them', () => {
    const merged = mergeSourceNovels(
      [novel('')],
      [novel('', 'No path'), novel('/with-path')],
    );

    expect(merged).toHaveLength(3);
  });
});
