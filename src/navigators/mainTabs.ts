export type MainTabName =
  | 'Library'
  | 'Updates'
  | 'History'
  | 'Browse'
  | 'ReadingInsights';

export const MAIN_TABS: { name: MainTabName; titleKey: string }[] = [
  { name: 'Library', titleKey: 'library' },
  { name: 'Updates', titleKey: 'updatesShort' },
  { name: 'History', titleKey: 'history' },
  { name: 'Browse', titleKey: 'browse' },
  { name: 'ReadingInsights', titleKey: 'readingInsights.tabTitle' },
];

/** Orders tabs by the user's saved order; unknown tabs keep their place. */
export const orderMainTabs = <T extends { name: string }>(
  tabs: readonly T[],
  tabOrder?: readonly string[],
): T[] => {
  if (!tabOrder?.length) {
    return [...tabs];
  }
  const orderIndex = (name: string): number => {
    const index = tabOrder.indexOf(name);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return tabs
    .map((tab, index) => ({ tab, index }))
    .sort(
      (a, b) =>
        orderIndex(a.tab.name) - orderIndex(b.tab.name) || a.index - b.index,
    )
    .map(entry => entry.tab);
};
