import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { StyleSheet, Text, View } from 'react-native';

import {
  EmptyView,
  ErrorScreenV2,
  SearchbarV2,
  SafeAreaView,
} from '@components';

import { useSearch } from '@hooks';
import { useAppSettings, useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import { ThemeColors } from '@theme/types';
import GroupedChapterList, {
  type ChapterGroupSection,
  toggleChapterGroup,
} from '@components/GroupedChapterList/GroupedChapterList';
import {
  updateGroupKey,
  useGroupedUpdateChapters,
} from './useGroupedUpdateChapters';
import { deleteChapter } from '@database/queries/ChapterQueries';
import { showToast } from '@utils/showToast';
import { backgroundTasks } from '@services/backgroundTasks';
import { UpdateScreenProps } from '@navigators/types';
import type { Update } from '@database/types';
import { useUpdateContext } from '@components/Context/UpdateContext';
import { formatDate } from '@utils/dateFormat';
import { useFocusEffect } from '@react-navigation/native';

const UpdatesScreen = ({ navigation }: UpdateScreenProps) => {
  const theme = useTheme();
  const {
    dateFormat = 'default',
    relativeTimestamps = true,
    showUpdatesCatchUp,
    showRecentSearches: showRecentSearchesSetting,
  } = useAppSettings();
  const {
    updatesOverview,
    getUpdates,
    lastUpdateTime,
    showLastUpdateTime,
    error,
  } = useUpdateContext();
  const { searchText, setSearchText, clearSearchbar, recentSearches } =
    useSearch();
  const onChangeText = (text: string) => {
    setSearchText(text);
  };

  useFocusEffect(
    useCallback(() => {
      void getUpdates();
    }, [getUpdates]),
  );

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const details = useGroupedUpdateChapters(updatesOverview, expanded);
  const sections = useMemo(() => {
    const groups: ChapterGroupSection[] = [];
    const search = searchText.toLowerCase();
    for (const update of updatesOverview) {
      if (search && !update.novelName.toLowerCase().includes(search)) {
        continue;
      }
      let section = groups.at(-1);
      if (!section || section.key !== update.updateDate) {
        section = {
          key: update.updateDate,
          title: formatDate(update.updateDate, dateFormat, relativeTimestamps),
          groups: [],
        };
        groups.push(section);
      }
      const key = updateGroupKey(update.novelId, update.updateDate);
      section.groups.push({
        key,
        count: update.updatesPerDay,
        chapters: details.get(key),
        novel: {
          id: update.novelId,
          pluginId: update.pluginId,
          name: update.novelName,
          path: update.novelPath,
          cover: update.novelCover,
          inLibrary: update.inLibrary,
        },
      });
    }
    return groups;
  }, [dateFormat, details, relativeTimestamps, searchText, updatesOverview]);

  const catchUpTotals = useMemo(() => {
    let chapters = 0;
    for (const update of updatesOverview) {
      chapters += update.updatesPerDay ?? 0;
    }
    return { chapters, novels: updatesOverview.length };
  }, [updatesOverview]);

  const onDeleteChapter = useCallback(
    async (chapter: Update) => {
      try {
        await deleteChapter(chapter.pluginId, chapter.novelId, chapter.id);
        showToast(getString('common.deleted', { name: chapter.name }));
      } catch (deleteError) {
        showToast(
          deleteError instanceof Error
            ? deleteError.message
            : getString('novelScreen.deleteChapterError'),
        );
      } finally {
        await getUpdates();
      }
    },
    [getUpdates],
  );

  useEffect(
    () =>
      navigation.addListener('tabPress', e => {
        if (navigation.isFocused()) {
          e.preventDefault();

          navigation.navigate('MoreStack', {
            screen: 'TaskQueue',
          });
        }
      }),
    [navigation],
  );

  return (
    <SafeAreaView excludeTop excludeBottom>
      <SearchbarV2
        recentSearches={recentSearches}
        showRecentSearches={showRecentSearchesSetting !== false}
        searchText={searchText}
        clearSearchbar={clearSearchbar}
        placeholder={getString('updatesScreen.searchbar')}
        onChangeText={onChangeText}
        leftIcon="magnify"
        theme={theme}
        rightIcons={[
          {
            iconName: 'calendar-month',
            accessibilityLabel: getString('updatesScreen.viewUpcoming'),
            onPress: () => navigation.navigate('Upcoming'),
          },
          {
            iconName: 'reload',
            onPress: () => backgroundTasks.enqueue({ name: 'UPDATE_LIBRARY' }),
          },
        ]}
      />
      {error ? (
        <ErrorScreenV2 error={error} />
      ) : (
        <GroupedChapterList
          theme={theme}
          sections={sections}
          expanded={expanded}
          onToggleGroup={key =>
            setExpanded(previous => toggleChapterGroup(previous, key))
          }
          countLabel={getString('updatesScreen.updatesLower')}
          onDeleteChapter={onDeleteChapter}
          onRefresh={() => backgroundTasks.enqueue({ name: 'UPDATE_LIBRARY' })}
          header={
            <>
              {showUpdatesCatchUp !== false && catchUpTotals.chapters > 0 ? (
                <View
                  style={[
                    styles.catchUpCard,
                    {
                      backgroundColor:
                        theme.surfaceContainerLow ?? theme.surfaceVariant,
                    },
                  ]}
                >
                  <Text
                    style={[styles.catchUpTitle, { color: theme.onSurface }]}
                  >
                    {getString('updatesScreen.catchUpTitle')}
                  </Text>
                  <Text
                    style={[
                      styles.catchUpMessage,
                      { color: theme.onSurfaceVariant },
                    ]}
                  >
                    {getString('updatesScreen.catchUpMessage', {
                      chapters: catchUpTotals.chapters,
                      novels: catchUpTotals.novels,
                    })}
                  </Text>
                </View>
              ) : null}
              {showLastUpdateTime && lastUpdateTime ? (
                <LastUpdateTime lastUpdateTime={lastUpdateTime} theme={theme} />
              ) : null}
            </>
          }
          empty={
            <EmptyView
              icon="(˘･_･˘)"
              description={getString('updatesScreen.emptyView')}
              theme={theme}
            />
          }
        />
      )}
    </SafeAreaView>
  );
};

export default memo(UpdatesScreen);

const LastUpdateTime: React.FC<{
  lastUpdateTime: Date | number | string;
  theme: ThemeColors;
}> = ({ lastUpdateTime, theme }) => (
  <View
    style={[
      styles.lastUpdatePill,
      { backgroundColor: theme.surfaceContainerLow ?? theme.surfaceVariant },
    ]}
  >
    <Text style={[styles.lastUpdateTime, { color: theme.onSurfaceVariant }]}>
      {`${getString('updatesScreen.lastUpdatedAt')} ${dayjs(
        lastUpdateTime,
      ).fromNow()}`}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  catchUpCard: {
    borderRadius: 16,
    marginHorizontal: 12,
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  catchUpMessage: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  catchUpTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  lastUpdatePill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    marginHorizontal: 12,
    marginTop: 12,
  },
  lastUpdateTime: {
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
});
