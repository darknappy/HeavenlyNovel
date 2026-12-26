import { MAIN_TABS, orderMainTabs } from '../mainTabs';

describe('orderMainTabs', () => {
  it('returns the default order without a saved order', () => {
    expect(orderMainTabs(MAIN_TABS).map(tab => tab.name)).toEqual([
      'Library',
      'Updates',
      'History',
      'Browse',
      'ReadingInsights',
    ]);
  });

  it('applies the saved order and keeps unknown tabs at the end', () => {
    const ordered = orderMainTabs(MAIN_TABS, ['Browse', 'Library']);
    expect(ordered.map(tab => tab.name)).toEqual([
      'Browse',
      'Library',
      'Updates',
      'History',
      'ReadingInsights',
    ]);
  });

  it('ignores saved names that are not present', () => {
    const ordered = orderMainTabs(MAIN_TABS, ['Nope', 'History']);
    expect(ordered[0].name).toBe('History');
    expect(ordered).toHaveLength(MAIN_TABS.length);
  });
});
