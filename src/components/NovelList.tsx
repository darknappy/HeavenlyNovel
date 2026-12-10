import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import {
  LegendList,
  type LegendListProps,
  type LegendListRenderItemProps,
} from '@legendapp/list/react-native';
import { NovelItem } from '@plugins/types';
import { NovelInfo } from '../database/types';
import { DisplayModes } from '@screens/library/constants/constants';
import {
  NovelCoverLayoutProvider,
  useNovelCoverLayoutValue,
} from './NovelCoverLayoutContext';

export type NovelListRenderItem = (
  info: LegendListRenderItemProps<NovelInfo | NovelItem>,
) => React.ReactNode;

export type NovelListDataItem = (NovelInfo | NovelItem) & {
  completeRow?: number;
};

interface NovelListProps
  extends Omit<LegendListProps<NovelInfo | NovelItem>, 'data'> {
  inSource?: boolean;
  data: NovelListDataItem[];
}

export const novelListKeyExtractor = (
  item: NovelInfo | NovelItem,
  index = 0,
) => {
  const path = item.path?.trim();
  const key = 'pluginId' in item ? `${item.pluginId}:${path}` : path;
  // A source can return entries without a usable path. Falling back to the
  // name and position keeps LegendList's keys unique instead of silently
  // dropping cells (it reports duplicate keys as "missing items and gaps").
  return key || `novel:${item.name}:${index}`;
};

/**
 * LegendList drops cells when two entries share a key. Source pages can repeat
 * a novel across pages or even within one page, so collapse by the same
 * identity the list uses before rendering.
 */
export const dedupeNovelList = (data: NovelListDataItem[]) => {
  const seen = new Set<string>();
  return data.filter((item, index) => {
    const key = novelListKeyExtractor(item, index);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

export const extendNovelList = (
  data: NovelListDataItem[],
  inSource: boolean | undefined,
  numColumns: number,
) => {
  if (!data.length || !inSource) {
    return data;
  }

  const remainder = numColumns - (data.length % numColumns);
  const extension: NovelListDataItem[] = [];

  if (remainder !== 0 && remainder !== numColumns) {
    for (let index = 0; index < remainder; index += 1) {
      extension.push({
        id: undefined,
        cover: '',
        name: '',
        path: `__loading-filler-${index}`,
        completeRow: 1,
      });
    }
  }

  return [...data, ...extension];
};

const NovelList: React.FC<NovelListProps> = props => {
  const layout = useNovelCoverLayoutValue();
  const { displayMode, numColumns } = layout;
  const isListView = displayMode === DisplayModes.List;
  const { data, inSource, recycleItems = false, ...listProps } = props;

  const extendedNovelList = useMemo(
    () => extendNovelList(dedupeNovelList(data), inSource, numColumns),
    [data, inSource, numColumns],
  );

  return (
    <NovelCoverLayoutProvider value={layout}>
      <LegendList
        contentContainerStyle={[
          !isListView && styles.listView,
          styles.flatListCont,
        ]}
        numColumns={numColumns}
        key={numColumns}
        keyExtractor={novelListKeyExtractor}
        estimatedItemSize={layout.coverHeight}
        {...listProps}
        data={extendedNovelList}
        recycleItems={recycleItems}
      />
    </NovelCoverLayoutProvider>
  );
};

export default NovelList;

const styles = StyleSheet.create({
  flatListCont: {
    flexGrow: 1,
    paddingBottom: 56,
  },
  listView: {
    paddingHorizontal: 4,
  },
});
