import { memo, useEffect, useRef, useState } from 'react';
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
  /** Collapses only the continue-reading hero (quick actions stay put). */
  collapsed?: boolean;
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
        size={24}
        color={disabled ? theme.outline : theme.primary}
      />
    </View>
    <Text
      style={[styles.quickLabel, { color: theme.onSurfaceVariant }]}
      numberOfLines={2}
    >
      {label}
    </Text>
  </Pressable>
);

/**
 * Recent-book hero shown above the library category tabs: the most recently
 * read library novel with an enlarged cover, its categories as chips and a
 * continue action, plus the quick-action row.
 */
const BookshelfHeader = ({
  continueItems,
  categories = [],
  collapsed = false,
  hasNovels = true,
  theme,
  onOpenNovel,
  onContinue,
  onImport,
  onUpdateLibrary,
  onRandom,
  onOpenOpds,
}: BookshelfHeaderProps) => {
  const collapseAnim = useRef(new Animated.Value(1)).current;
  const [heroHeight, setHeroHeight] = useState(0);

  useEffect(() => {
    Animated.timing(collapseAnim, {
      toValue: collapsed ? 0 : 1,
      duration: 220,
      useNativeDriver: false,
    }).start();
  }, [collapsed, collapseAnim]);
  const recent = continueItems[0];
  const total = recent?.novel.totalChapters ?? 0;
  const unread = recent?.novel.chaptersUnread ?? 0;
  const read = Math.max(0, total - unread);
  const progress = total > 0 ? read / total : 0;
  const novelCategories = recent
    ? categories.filter(category => category.novelIds.includes(recent.novel.id))
    : [];

  return (
    <View style={styles.container}>
      {recent ? (
        <Animated.View
          style={[
            styles.heroCollapse,
            {
              height: heroHeight
                ? collapseAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, heroHeight],
                  })
                : undefined,
              opacity: collapseAnim,
            },
          ]}
          pointerEvents={collapsed ? 'none' : 'auto'}
        >
          <View
            onLayout={event => {
              const height = event.nativeEvent.layout.height;
              if (height > 0 && Math.abs(height - heroHeight) > 1) {
                setHeroHeight(height);
              }
            }}
          >
            <Text
              style={[styles.sectionTitle, { color: theme.onSurfaceVariant }]}
            >
              {getString('libraryScreen.bookshelf.continueReading')}
            </Text>
            <View style={styles.hero}>
              <Pressable
                onPress={() => onOpenNovel(recent.novel)}
                accessibilityRole="button"
                accessibilityLabel={recent.novel.name}
              >
                <NovelCoverImage
                  uri={recent.novel.cover}
                  theme={theme}
                  iconSize={36}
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
                        width: `${Math.min(1, progress) * 100}%`,
                      },
                    ]}
                  />
                </View>
                <View style={styles.heroFooter}>
                  <Text
                    style={[styles.heroSub, { color: theme.onSurfaceVariant }]}
                    numberOfLines={1}
                  >
                    {getString('libraryScreen.bookshelf.chaptersLeft', {
                      count: unread,
                    })}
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

      <View style={styles.quickRow}>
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
    marginTop: 8,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  container: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 2,
  },
  heroCollapse: {
    overflow: 'hidden',
  },
  hero: {
    flexDirection: 'row',
    gap: 16,
  },
  heroAuthor: {
    fontSize: 14,
    fontStyle: 'italic',
    marginTop: 4,
  },
  heroCover: {
    width: 116,
    height: 174,
    borderRadius: 12,
  },
  heroDetails: {
    flex: 1,
    justifyContent: 'center',
  },
  heroFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    gap: 12,
  },
  heroSub: {
    fontSize: 12,
    flexShrink: 1,
  },
  heroTitle: {
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 26,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 14,
  },
  quickAction: {
    flex: 1,
    alignItems: 'center',
    minHeight: 64,
  },
  quickActionDisabled: {
    opacity: 0.45,
  },
  quickIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 6,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    marginBottom: 10,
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
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 10,
    textTransform: 'uppercase',
  },
});
