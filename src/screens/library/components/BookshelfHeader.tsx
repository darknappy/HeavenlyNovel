import { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import { NovelCoverImage } from '@components';
import { useNovelCoverLayoutValue } from '@components/NovelCoverLayoutContext';
import { DisplayModes } from '@screens/library/constants/constants';
import { getString } from '@i18n/translations';
import type { DBNovelInfo, History, NovelInfo } from '@database/types';
import type { ThemeColors } from '@theme/types';

export interface ContinueReadingItem {
  novel: DBNovelInfo;
  chapter: History | null;
}

interface BookshelfHeaderProps {
  continueItems: ContinueReadingItem[];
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
 * Bookshelf header for the library home category: a "continue reading" shelf
 * of covers with real read/downloaded progress, plus quick actions
 * (inspired by the KOReader Bookshelf home screen and Melo's speed dial).
 */
const BookshelfHeader = ({
  continueItems,
  hasNovels = true,
  theme,
  onOpenNovel,
  onContinue,
  onImport,
  onUpdateLibrary,
  onRandom,
  onOpenOpds,
}: BookshelfHeaderProps) => {
  const { displayMode } = useNovelCoverLayoutValue();
  return (
    <View
      style={[
        styles.container,
        displayMode !== DisplayModes.List ? styles.containerGrid : null,
      ]}
    >
      {continueItems.length ? (
        <>
          <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>
            {getString('libraryScreen.bookshelf.continueReading')}
          </Text>
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.shelfContent}
          >
            {continueItems.map(({ novel, chapter }) => {
              const total = novel.totalChapters ?? 0;
              const unread = novel.chaptersUnread ?? 0;
              const read = Math.max(0, total - unread);
              const progress = total > 0 ? read / total : 0;
              return (
                <View key={novel.id} style={styles.shelfItem}>
                  <View style={styles.coverWrap}>
                    <Pressable
                      onPress={() => onOpenNovel(novel)}
                      accessibilityRole="button"
                      accessibilityLabel={novel.name}
                    >
                      <NovelCoverImage
                        uri={novel.cover}
                        theme={theme}
                        iconSize={28}
                        style={styles.shelfCover}
                      />
                    </Pressable>
                    {chapter ? (
                      <Pressable
                        onPress={() => onContinue(novel, chapter)}
                        accessibilityRole="button"
                        accessibilityLabel={getString('common.resume')}
                        style={[
                          styles.playButton,
                          { backgroundColor: theme.primary },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="play"
                          size={22}
                          color={theme.onPrimary}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => onOpenNovel(novel)}
                    accessibilityRole="button"
                    accessibilityLabel={novel.name}
                  >
                    <Text
                      style={[styles.shelfTitle, { color: theme.onSurface }]}
                      numberOfLines={2}
                    >
                      {novel.name}
                    </Text>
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
                    <Text
                      style={[
                        styles.shelfSub,
                        { color: theme.onSurfaceVariant },
                      ]}
                      numberOfLines={1}
                    >
                      {getString('libraryScreen.bookshelf.chaptersLeft', {
                        count: unread,
                      })}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </>
      ) : null}

      <Text style={[styles.sectionTitle, { color: theme.onSurface }]}>
        {getString('libraryScreen.bookshelf.quickActions')}
      </Text>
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
  container: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  containerGrid: {
    paddingHorizontal: 12,
  },
  coverWrap: {
    position: 'relative',
  },
  quickActionDisabled: {
    opacity: 0.45,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginVertical: 10,
  },
  shelfContent: {
    paddingRight: 4,
    gap: 14,
  },
  shelfItem: {
    width: 122,
  },
  shelfCover: {
    width: 122,
    height: 168,
    borderRadius: 10,
  },
  playButton: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shelfTitle: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
    minHeight: 32,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  shelfSub: {
    fontSize: 11,
    marginTop: 4,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  quickAction: {
    flex: 1,
    alignItems: 'center',
    minHeight: 64,
  },
  quickIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 6,
  },
});
