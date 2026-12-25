import React, { memo, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';

import * as Clipboard from 'expo-clipboard';

import { IconButton } from 'react-native-paper';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import { showToast } from '@utils/showToast';

import {
  CoverImage,
  NovelInfo,
  NovelInfoContainer,
  NovelThumbnail,
  NovelTitle,
  NovelGenres,
} from './NovelInfoComponents';
import { Row } from '@components/Common';
import ReadButton from './ReadButton';
import NovelSummary from '../NovelSummary/NovelSummary';
import NovelScreenButtonGroup from '../NovelScreenButtonGroup/NovelScreenButtonGroup';
import { getString } from '@i18n/translations';
import { filterColor } from '@theme/colors';
import { ChapterInfo, NovelInfo as NovelData } from '@database/types';
import { ThemeColors } from '@theme/types';
import { NovelScreenProps } from '@navigators/types';
import { BottomSheetRef } from '@components/BottomSheet/BottomSheet';
import { UseBooleanReturnType } from '@hooks';
import { useAppSettings } from '@hooks/persisted';
import { NovelStatus, PluginItem } from '@plugins/types';
import { translateNovelStatus } from '@utils/translateEnum';
import { getMMKVObject } from '@utils/mmkv/mmkv';
import { AVAILABLE_PLUGINS } from '@hooks/persisted/usePlugins';
import { getPlugin } from '@plugins/pluginManager';

import {
  NovelMetaSkeleton,
  VerticalBarSkeleton,
} from '@components/Skeleton/Skeleton';
import { ChapterFilterKey } from '@database/constants';
import { useNovelAction } from '@screens/novel/NovelContext';
import { useLibraryContext } from '@components/Context/LibraryContext';
import { NovelCoverImage } from '@components';
import { useNavigation } from '@react-navigation/native';
import {
  ButtonGroupSkeleton,
  ChapterCountSkeleton,
  NovelDetailsSkeleton,
} from './NovelInfoSkeletons';

interface NovelInfoHeaderProps {
  hasDownloadedChapters: boolean;
  deleteDownloadSnackbar?: UseBooleanReturnType;
  fetching: boolean;
  filter?: ChapterFilterKey[];
  firstUnreadChapter?: ChapterInfo;
  isLoading: boolean;
  lastRead?: ChapterInfo;
  navigateToChapter: (chapter: ChapterInfo) => void;
  novel: NovelData | (Omit<NovelData, 'id'> & { id: 'NO_ID' });
  novelBottomSheetRef: React.RefObject<BottomSheetRef | null>;
  setCustomNovelCover: () => Promise<void>;
  saveNovelCover: () => Promise<void>;
  theme: ThemeColors;
  totalChapters?: number;
  trackerSheetRef: React.RefObject<BottomSheetRef | null>;
  onDownloadUnread?: () => void;
  onTranslateNovel?: () => void;
}

const STATUS_ICON_MAP = {
  [NovelStatus.Ongoing]: 'clock-outline',
  [NovelStatus.Completed]: 'check-all',
  [NovelStatus.OnHiatus]: 'pause-circle-outline',
  [NovelStatus.Cancelled]: 'cancel',
  [NovelStatus.Licensed]: 'copyright',
  [NovelStatus.PublishingFinished]: 'book-check-outline',
  [NovelStatus.Unknown]: 'help-circle-outline',
  [NovelStatus.STUB]: 'book-off-outline',
  [NovelStatus.Inactive]: 'sleep',
} as const;

const getStatusIcon = (status?: string) =>
  STATUS_ICON_MAP[status as keyof typeof STATUS_ICON_MAP] ?? 'help';

const showNotAvailable = () => {
  showToast(getString('common.notAvailableWhileLoading'));
};

const NovelInfoHeader = ({
  hasDownloadedChapters,
  deleteDownloadSnackbar,
  fetching,
  filter = [],
  firstUnreadChapter,
  isLoading = false,
  lastRead,
  navigateToChapter,
  novel,
  novelBottomSheetRef,
  setCustomNovelCover,
  saveNovelCover,
  theme,
  totalChapters,
  trackerSheetRef,
  onDownloadUnread,
  onTranslateNovel,
}: NovelInfoHeaderProps) => {
  const {
    hideBackdrop = false,
    showNovelRecommendations,
    showNovelProgress,
  } = useAppSettings();
  const navigation = useNavigation<NovelScreenProps['navigation']>();
  const followNovel = useNovelAction('followNovel');

  const pluginName = useMemo(
    () =>
      (getMMKVObject<PluginItem[]>(AVAILABLE_PLUGINS) || []).find(
        plugin => plugin.id === novel.pluginId,
      )?.name || novel.pluginId,
    [novel.pluginId],
  );

  const { library: libraryNovels } = useLibraryContext();
  const library = useMemo(() => libraryNovels ?? [], [libraryNovels]);
  const lastReadPosition = lastRead?.position;
  const progressPercent = useMemo(() => {
    if (lastReadPosition == null || !totalChapters) {
      return undefined;
    }
    return Math.min(
      100,
      Math.max(0, Math.round(((lastReadPosition + 1) / totalChapters) * 100)),
    );
  }, [lastReadPosition, totalChapters]);

  const recommendations = useMemo(() => {
    if (novel.id === 'NO_ID') {
      return [];
    }
    const sourceGenres = new Set(
      (novel.genres ?? '')
        .split(',')
        .map(genre => genre.trim().toLowerCase())
        .filter(Boolean),
    );
    const authorKey = (novel.author ?? '').trim().toLowerCase();
    return library
      .filter(item => item.id !== novel.id)
      .map(item => {
        const sameAuthor =
          authorKey && item.author?.trim().toLowerCase() === authorKey;
        const genreOverlap = (item.genres ?? '')
          .split(',')
          .map(genre => genre.trim().toLowerCase())
          .filter(genre => genre && sourceGenres.has(genre)).length;
        return { item, score: (sameAuthor ? 2 : 0) + genreOverlap };
      })
      .filter(entry => entry.score > 0)
      .sort(
        (a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name),
      )
      .slice(0, 8)
      .map(entry => entry.item);
  }, [library, novel.id, novel.author, novel.genres]);

  const coverSource = useMemo(() => {
    const imageRequestInit = getPlugin(novel.pluginId)?.imageRequestInit;
    return {
      uri: novel.cover ?? undefined,
      headers: imageRequestInit?.headers,
    };
  }, [novel.pluginId, novel.cover]);

  const novelStatus = useMemo(
    () => (novel.id !== 'NO_ID' ? novel.status ?? undefined : undefined),
    [novel.id, novel.status],
  );

  const handleTitlePress = useCallback(
    () =>
      navigation.replace('GlobalSearchScreen', {
        searchText: novel.name,
      }),
    [navigation, novel.name],
  );

  const handleTitleLongPress = useCallback(() => {
    Clipboard.setStringAsync(novel.name).then(() =>
      showToast(getString('common.copiedToClipboard', { name: novel.name })),
    );
  }, [novel.name]);

  const handleFollowNovel = useCallback(async () => {
    if (isLoading) {
      showNotAvailable();
      return;
    }
    try {
      await followNovel();
      if (novel.inLibrary && hasDownloadedChapters) {
        deleteDownloadSnackbar?.setTrue();
      } else {
        deleteDownloadSnackbar?.setFalse();
      }
    } catch (error) {
      showToast(
        'Failed updating: ' +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }, [
    isLoading,
    followNovel,
    novel.inLibrary,
    hasDownloadedChapters,
    deleteDownloadSnackbar,
  ]);

  const handleTrackerSheet = useCallback(
    () => trackerSheetRef.current?.present(),
    [trackerSheetRef],
  );

  const handleOpenBottomSheet = useCallback(
    () => novelBottomSheetRef.current?.present(),
    [novelBottomSheetRef],
  );

  const ripple = useMemo(
    () => ({ color: theme.rippleColor }),
    [theme.rippleColor],
  );

  return (
    <CoverImage source={coverSource} theme={theme} hideBackdrop={hideBackdrop}>
      <NovelInfoContainer>
        <NovelThumbnail
          recyclingKey={`${novel.pluginId}:${novel.path}`}
          source={coverSource}
          theme={theme}
          setCustomNovelCover={
            isLoading ? showNotAvailable : setCustomNovelCover
          }
          saveNovelCover={isLoading ? showNotAvailable : saveNovelCover}
        />
        <View style={styles.novelDetails}>
          <Row style={styles.infoRow}>
            <NovelTitle
              theme={theme}
              onPress={handleTitlePress}
              onLongPress={handleTitleLongPress}
            >
              {novel.name}
            </NovelTitle>
          </Row>
          {isLoading && novel.id === 'NO_ID' ? (
            <NovelDetailsSkeleton theme={theme} />
          ) : (
            <>
              {novel.id !== 'NO_ID' && novel.author ? (
                <Row style={styles.infoRow}>
                  <MaterialCommunityIcons
                    name="fountain-pen-tip"
                    size={14}
                    color={theme.onSurfaceVariant}
                    style={styles.marginRight}
                  />
                  <NovelInfo theme={theme}>{novel.author}</NovelInfo>
                </Row>
              ) : null}
              {novel.id !== 'NO_ID' && novel.artist ? (
                <Row style={styles.infoRow}>
                  <MaterialCommunityIcons
                    name="palette-outline"
                    size={14}
                    color={theme.onSurfaceVariant}
                    style={styles.marginRight}
                  />
                  <NovelInfo theme={theme}>{novel.artist}</NovelInfo>
                </Row>
              ) : null}
              {novel.id !== 'NO_ID' && (novel.rating ?? 0) > 0 ? (
                <Row style={styles.infoRow}>
                  <MaterialCommunityIcons
                    name="star"
                    size={14}
                    color={theme.onSurfaceVariant}
                    style={styles.marginRight}
                  />
                  <NovelInfo theme={theme}>
                    {(novel.rating ?? 0).toLocaleString(undefined, {
                      maximumFractionDigits: 1,
                    })}
                  </NovelInfo>
                </Row>
              ) : null}
              <Row style={styles.infoRow}>
                <MaterialCommunityIcons
                  name={getStatusIcon(novelStatus)}
                  size={14}
                  color={theme.onSurfaceVariant}
                  style={styles.marginRight}
                />
                <NovelInfo theme={theme}>
                  {(novelStatus
                    ? translateNovelStatus(novelStatus)
                    : getString('novelScreen.unknownStatus')) +
                    ' • ' +
                    pluginName}
                </NovelInfo>
              </Row>
              {showNovelProgress !== false && progressPercent !== undefined ? (
                <View style={styles.progressWrap}>
                  <View
                    style={[
                      styles.progressTrack,
                      { backgroundColor: theme.surfaceVariant },
                    ]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          backgroundColor: theme.primary,
                          width: `${progressPercent}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.progressText,
                      { color: theme.onSurfaceVariant },
                    ]}
                  >
                    {`${progressPercent}%`}
                  </Text>
                </View>
              ) : null}
            </>
          )}
        </View>
      </NovelInfoContainer>
      {isLoading && novel.id === 'NO_ID' ? (
        <ButtonGroupSkeleton theme={theme} />
      ) : (
        <NovelScreenButtonGroup
          novel={novel}
          handleFollowNovel={handleFollowNovel}
          handleTrackerSheet={handleTrackerSheet}
          theme={theme}
        />
      )}
      {showNovelRecommendations !== false && recommendations.length ? (
        <View style={styles.recommendations}>
          <Text
            style={[
              styles.recommendationsTitle,
              { color: theme.onSurfaceVariant },
            ]}
          >
            {getString('novelScreen.youMayAlsoLike')}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.recommendationsRow}
          >
            {recommendations.map(item => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.name}
                style={styles.recommendationCard}
                onPress={() =>
                  navigation.navigate('ReaderStack', {
                    screen: 'Novel',
                    params: item,
                  })
                }
              >
                <NovelCoverImage
                  uri={item.cover}
                  theme={theme}
                  iconSize={20}
                  style={styles.recommendationCover}
                />
                <Text
                  style={[
                    styles.recommendationName,
                    { color: theme.onSurface },
                  ]}
                  numberOfLines={2}
                >
                  {item.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
      {!novel.isLocal && (onDownloadUnread || onTranslateNovel) ? (
        <View style={styles.primaryActions}>
          {onDownloadUnread ? (
            <Pressable
              onPress={onDownloadUnread}
              accessibilityRole="button"
              accessibilityLabel={getString('novelScreen.downloadShort')}
              style={[
                styles.primaryAction,
                {
                  borderColor: theme.primary,
                  backgroundColor: theme.primaryContainer,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="cloud-download-outline"
                size={20}
                color={theme.onPrimaryContainer}
              />
              <Text
                style={[
                  styles.primaryActionText,
                  { color: theme.onPrimaryContainer },
                ]}
                numberOfLines={1}
              >
                {getString('novelScreen.downloadShort')}
              </Text>
            </Pressable>
          ) : null}
          {onTranslateNovel ? (
            <Pressable
              onPress={onTranslateNovel}
              accessibilityRole="button"
              accessibilityLabel={getString('novelScreen.translateShort')}
              style={[
                styles.primaryAction,
                {
                  borderColor: theme.primary,
                  backgroundColor: theme.primaryContainer,
                },
              ]}
            >
              <MaterialCommunityIcons
                name="translate"
                size={20}
                color={theme.onPrimaryContainer}
              />
              <Text
                style={[
                  styles.primaryActionText,
                  { color: theme.onPrimaryContainer },
                ]}
                numberOfLines={1}
              >
                {getString('novelScreen.translateShort')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {isLoading && (!novel.genres || !novel.summary) ? (
        <NovelMetaSkeleton />
      ) : (
        <>
          <NovelSummary
            summary={novel.summary || getString('novelScreen.noSummary')}
            isExpanded={!novel.inLibrary}
            theme={theme}
          />
          {novel.genres ? (
            <NovelGenres theme={theme} genres={novel.genres} />
          ) : null}
        </>
      )}
      <ReadButton
        navigateToChapter={navigateToChapter}
        firstUnreadChapter={firstUnreadChapter}
        lastRead={lastRead}
      />
      {isLoading && (!novel.genres || !novel.summary) ? (
        <VerticalBarSkeleton />
      ) : (
        <View style={styles.bottomsheetContainer}>
          <Pressable
            style={styles.bottomsheet}
            onPress={handleOpenBottomSheet}
            android_ripple={ripple}
          >
            <View style={styles.flex}>
              {fetching && totalChapters === undefined ? (
                <ChapterCountSkeleton theme={theme} />
              ) : (
                <Text style={[{ color: theme.onSurface }, styles.chapters]}>
                  {`${totalChapters ?? 0} ${getString('novelScreen.chapters')}`}
                </Text>
              )}
            </View>
            <IconButton
              icon="filter-variant"
              iconColor={
                filter.length > 0 ? filterColor(theme.isDark) : theme.onSurface
              }
              size={24}
              onPress={handleOpenBottomSheet}
            />
          </Pressable>
        </View>
      )}
    </CoverImage>
  );
};

export default memo(NovelInfoHeader);

const styles = StyleSheet.create({
  bottomsheet: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingRight: 12,
    paddingVertical: 8,
  },
  bottomsheetContainer: {
    gap: 12,
  },
  chapters: {
    fontSize: 14,
    paddingHorizontal: 16,
  },
  flex: { flex: 1 },
  marginRight: { marginRight: 4 },
  novelDetails: {
    flex: 1,
    flexDirection: 'column',
    justifyContent: 'center',
    paddingBottom: 16,
    paddingLeft: 12,
  },
  infoRow: {
    marginBottom: 8,
  },
  progressFill: {
    borderRadius: 3,
    height: '100%',
  },
  progressText: {
    fontSize: 11,
    fontWeight: '700',
  },
  progressTrack: {
    borderRadius: 3,
    flex: 1,
    height: 5,
    overflow: 'hidden',
  },
  progressWrap: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    width: 180,
  },
  recommendationCard: {
    marginRight: 10,
    width: 72,
  },
  recommendationCover: {
    borderRadius: 8,
    height: 108,
    width: 72,
  },
  recommendationName: {
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
    marginTop: 4,
  },
  recommendations: {
    marginTop: 14,
    paddingHorizontal: 16,
  },
  recommendationsRow: {
    paddingRight: 6,
  },
  recommendationsTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  primaryActions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  primaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  primaryActionText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
});
