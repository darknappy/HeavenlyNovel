import { memo, useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import { NovelCoverImage } from '@components';
import { getString } from '@i18n/translations';
import type { DBNovelInfo, History, NovelInfo } from '@database/types';
import type { ThemeColors } from '@theme/types';

export interface ContinueReadingItem {
  novel: DBNovelInfo;
  chapter: History | null;
}

export interface BookshelfCategory {
  id: number;
  name: string;
  novelIds: number[];
}

interface BookshelfHeaderProps {
  continueItems: ContinueReadingItem[];
  categories?: BookshelfCategory[];
  /** Show the Continue Reading pill/hero (quick actions remain). */
  showContinueReading?: boolean;
  /** Show the inline quick-action icons. */
  showQuickActions?: boolean;
  hasNovels?: boolean;
  theme: ThemeColors;
  onOpenNovel: (novel: NovelInfo) => void;
  onContinue: (novel: NovelInfo, chapter: History) => void;
  onImport: () => void;
  onUpdateLibrary: () => void;
  onRandom: () => void;
  onOpenOpds: () => void;
}

const QuickAction = ({
  icon,
  label,
  onPress,
  disabled,
  theme,
}: {
  icon:
    | 'book-arrow-up-outline'
    | 'cloud-refresh-outline'
    | 'shuffle-variant'
    | 'server-network-outline';
  label: string;
  onPress: () => void;
  disabled?: boolean;
  theme: ThemeColors;
}) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    style={[styles.quickAction, disabled ? styles.quickActionDisabled : null]}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled }}
  >
    <View style={[styles.quickIcon, { backgroundColor: theme.surfaceVariant }]}>
      <MaterialCommunityIcons
        name={icon}
        size={20}
        color={disabled ? theme.outline : theme.primary}
      />
    </View>
  </Pressable>
);

/**
 * Continue-reading strip shown above the library category tabs.
 *
 * Folded by default it is just a small "Continue reading" pill button, the
 * smallest footprint that still advertises the feature. Tapping it unfolds
 * the full hero with the large cover, details and resume action.
 */
const BookshelfHeader = ({
  continueItems,
  categories = [],
  showContinueReading = true,
  showQuickActions = true,
  hasNovels = true,
  theme,
  onOpenNovel,
  onContinue,
  onImport,
  onUpdateLibrary,
  onRandom,
  onOpenOpds,
}: BookshelfHeaderProps) => {
  const [expanded, setExpanded] = useState(false);
  const [expandAnim] = useState(() => new Animated.Value(0));
  const [heroHeight, setHeroHeight] = useState(0);

  useEffect(() => {
    Animated.timing(expandAnim, {
      toValue: expanded ? 1 : 0,
      duration: 220,
      useNativeDriver: false,
    }).start();
  }, [expanded, expandAnim]);

  const toggleExpanded = () => setExpanded(value => !value);

  const recent = continueItems[0];
  const total = recent?.novel.totalChapters ?? 0;
  const unread = recent?.novel.chaptersUnread ?? 0;
  const read = Math.max(0, total - unread);
  const progress = total > 0 ? read / total : 0;
  const progressWidth = `${Math.min(1, progress) * 100}%`;
  const novelCategories = recent
    ? categories.filter(category => category.novelIds.includes(recent.novel.id))
    : [];
  const chaptersLeftLabel = getString('libraryScreen.bookshelf.chaptersLeft', {
    count: unread,
  });

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        {showContinueReading && recent ? (
          <Pressable
            onPress={toggleExpanded}
            accessibilityRole="button"
            accessibilityLabel={getString(
              expanded
                ? 'libraryScreen.bookshelf.collapseContinue'
                : 'libraryScreen.bookshelf.expandContinue',
            )}
            accessibilityState={{ expanded }}
            style={[
              styles.foldedButton,
              {
                backgroundColor:
                  theme.surfaceContainerLow ?? theme.surfaceVariant,
              },
            ]}
            android_ripple={{ color: theme.rippleColor, borderless: false }}
          >
            <Text
              style={[styles.foldedLabel, { color: theme.onSurface }]}
              numberOfLines={1}
            >
              {getString('libraryScreen.bookshelf.continueReading')}
            </Text>
            <MaterialCommunityIcons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.onSurfaceVariant}
            />
          </Pressable>
        ) : null}
        {showQuickActions ? (
          <View style={styles.quickInlineRow}>
            <QuickAction
              icon="book-arrow-up-outline"
              label={getString('libraryScreen.bookshelf.importShort')}
              onPress={onImport}
              theme={theme}
            />
            <QuickAction
              icon="cloud-refresh-outline"
              label={getString('libraryScreen.extraMenu.updateLibrary')}
              onPress={onUpdateLibrary}
              disabled={!hasNovels}
              theme={theme}
            />
            <QuickAction
              icon="shuffle-variant"
              label={getString('libraryScreen.extraMenu.openRandom')}
              onPress={onRandom}
              disabled={!hasNovels}
              theme={theme}
            />
            <QuickAction
              icon="server-network-outline"
              label={getString('opds.title')}
              onPress={onOpenOpds}
              theme={theme}
            />
          </View>
        ) : null}
      </View>

      {showContinueReading && recent ? (
        <Animated.View
          style={[
            styles.heroCollapse,
            {
              height: heroHeight
                ? expandAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, heroHeight],
                  })
                : undefined,
              opacity: expandAnim,
            },
          ]}
          pointerEvents={expanded ? 'auto' : 'none'}
        >
          <View
            style={styles.heroExpandedContent}
            onLayout={event => {
              const height = event.nativeEvent.layout.height;
              if (height > 0 && Math.abs(height - heroHeight) > 1) {
                setHeroHeight(height);
              }
            }}
          >
            <View style={styles.hero}>
              <Pressable
                onPress={() => onOpenNovel(recent.novel)}
                accessibilityRole="button"
                accessibilityLabel={recent.novel.name}
              >
                <NovelCoverImage
                  uri={recent.novel.cover}
                  theme={theme}
                  iconSize={30}
                  style={styles.heroCover}
                />
              </Pressable>
              <View style={styles.heroDetails}>
                <Pressable
                  onPress={() => onOpenNovel(recent.novel)}
                  accessibilityRole="button"
                  accessibilityLabel={recent.novel.name}
                >
                  <Text
                    style={[styles.heroTitle, { color: theme.onSurface }]}
                    numberOfLines={3}
                  >
                    {recent.novel.name}
                  </Text>
                  {recent.novel.author ? (
                    <Text
                      style={[
                        styles.heroAuthor,
                        { color: theme.onSurfaceVariant },
                      ]}
                      numberOfLines={1}
                    >
                      {recent.novel.author}
                    </Text>
                  ) : null}
                </Pressable>
                {novelCategories.length ? (
                  <View style={styles.chipRow}>
                    {novelCategories.slice(0, 3).map(category => (
                      <View
                        key={category.id}
                        style={[
                          styles.chip,
                          { backgroundColor: theme.surfaceVariant },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: theme.onSurfaceVariant },
                          ]}
                          numberOfLines={1}
                        >
                          {category.name}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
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
                        width: progressWidth,
                      },
                    ]}
                  />
                </View>
                <View style={styles.heroFooter}>
                  <Text
                    style={[styles.heroSub, { color: theme.onSurfaceVariant }]}
                    numberOfLines={1}
                  >
                    {chaptersLeftLabel}
                  </Text>
                  {recent.chapter ? (
                    <Pressable
                      onPress={() => onContinue(recent.novel, recent.chapter!)}
                      accessibilityRole="button"
                      accessibilityLabel={getString('common.resume')}
                      style={[
                        styles.resumeButton,
                        { backgroundColor: theme.primary },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="play"
                        size={18}
                        color={theme.onPrimary}
                      />
                      <Text
                        style={[styles.resumeText, { color: theme.onPrimary }]}
                      >
                        {getString('common.resume')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
};

export default memo(BookshelfHeader);

const styles = StyleSheet.create({
  chip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  foldedButton: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  foldedLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  container: {
    paddingBottom: 4,
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  hero: {
    flexDirection: 'row',
    gap: 14,
  },
  heroAuthor: {
    fontSize: 13,
    fontStyle: 'italic',
    marginTop: 3,
  },
  heroCollapse: {
    overflow: 'hidden',
  },
  heroExpandedContent: {
    paddingTop: 10,
  },
  heroCover: {
    borderRadius: 10,
    height: 138,
    width: 92,
  },
  heroDetails: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  heroFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    marginTop: 8,
  },
  heroSub: {
    flexShrink: 1,
    fontSize: 12,
  },
  heroTitle: {
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 24,
  },
  progressFill: {
    borderRadius: 3,
    height: '100%',
  },
  progressTrack: {
    borderRadius: 3,
    height: 5,
    marginTop: 10,
    overflow: 'hidden',
  },
  quickAction: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionDisabled: {
    opacity: 0.45,
  },
  quickIcon: {
    alignItems: 'center',
    borderRadius: 19,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  quickInlineRow: {
    flexDirection: 'row',
    gap: 6,
    marginLeft: 'auto',
  },
  resumeButton: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  resumeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  topRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 38,
  },
});
