import {
  findDuplicateGroups,
  pickDuplicateKeeper,
  type DuplicateNovelCandidate,
} from '../duplicates';

const novel = (
  overrides: Partial<DuplicateNovelCandidate>,
): DuplicateNovelCandidate => ({
  id: 1,
  name: 'El valle perdido',
  author: 'M. K. Rowan',
  pluginId: 'source-a',
  totalChapters: 40,
  chaptersUnread: 30,
  ...overrides,
});

describe('findDuplicateGroups', () => {
  it('groups the same work across sources ignoring articles and punctuation', () => {
    const groups = findDuplicateGroups([
      novel({ id: 1 }),
      novel({
        id: 2,
        name: '¡El valle perdido!',
        author: 'Rowan, M. K.',
        pluginId: 'source-b',
        totalChapters: 38,
        chaptersUnread: 0,
      }),
      novel({ id: 3, name: 'Otra novela distinta' }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].novels.map(item => item.id)).toEqual([1, 2]);
  });

  it('does not group different titles by the same author', () => {
    expect(
      findDuplicateGroups([
        novel({ id: 1 }),
        novel({ id: 2, name: 'El mar de nieve' }),
      ]),
    ).toEqual([]);
  });

  it('picks the most advanced copy as keeper', () => {
    const group = {
      key: 'x',
      novels: [
        novel({ id: 1, totalChapters: 40, chaptersUnread: 39 }),
        novel({ id: 2, totalChapters: 40, chaptersUnread: 5 }),
      ],
    };
    expect(pickDuplicateKeeper(group).id).toBe(2);
  });
});
