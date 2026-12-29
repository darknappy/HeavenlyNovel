import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useNavigation } from '@react-navigation/native';
import dayjs from 'dayjs';

import { IconButtonV2, NovelCoverImage } from '@components';
import { getString } from '@i18n/translations';
import { useTheme } from '@hooks/persisted';

import { History } from '@database/types';
import { HistoryScreenProps } from '@navigators/types';

interface HistoryCardProps {
  history: History;
  onRemove: (history: History) => void;
}

const HistoryCard: React.FC<HistoryCardProps> = ({ history, onRemove }) => {
  const theme = useTheme();
  const { navigate } = useNavigation<HistoryScreenProps['navigation']>();

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surfaceContainerLow ?? theme.surfaceVariant },
      ]}
    >
      <Pressable
        style={styles.row}
        android_ripple={{ color: theme.rippleColor }}
        onPress={() =>
          navigate('ReaderStack', {
            screen: 'Chapter',
            params: {
              novel: {
                id: history.novelId,
                path: history.novelPath,
                name: history.novelName,
                pluginId: history.pluginId,
                cover: history.novelCover,
                inLibrary: history.inLibrary,
              },
              chapter: history,
            },
          })
        }
      >
        <Pressable
          onPress={event => {
            event.stopPropagation();
            navigate('ReaderStack', {
              screen: 'Novel',
              params: {
                name: history.novelName,
                path: history.novelPath,
                cover: history.novelCover,
                pluginId: history.pluginId,
                inLibrary: history.inLibrary,
              },
            });
          }}
        >
          <NovelCoverImage
            uri={history.novelCover}
            theme={theme}
            iconSize={24}
            style={styles.cover}
          />
        </Pressable>
        <View style={styles.detailsContainer}>
          <Text
            numberOfLines={2}
            style={[{ color: theme.onSurface }, styles.novelName]}
          >
            {history.novelName}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.meta, { color: theme.onSurfaceVariant }]}
          >
            {`${
              history.name ||
              `${getString('historyScreen.chapter')} ${history.chapterNumber}`
            } • ${dayjs(history.readTime).format('LT').toUpperCase()}` +
              `${
                history.progress && history.progress > 0
                  ? ' • ' + history.progress + '%'
                  : ''
              }`}
          </Text>
        </View>
        <View style={styles.buttonSpacer} />
      </Pressable>
      <View style={styles.buttonContainer}>
        <IconButtonV2
          accessibilityLabel={getString('common.remove')}
          name="delete-outline"
          theme={theme}
          onPress={() => onRemove(history)}
        />
      </View>
    </View>
  );
};

export default HistoryCard;

const styles = StyleSheet.create({
  buttonContainer: {
    bottom: 0,
    justifyContent: 'center',
    position: 'absolute',
    right: 8,
    top: 0,
  },
  buttonSpacer: {
    width: 40,
  },
  card: {
    borderRadius: 16,
    marginHorizontal: 12,
    marginVertical: 4,
    overflow: 'hidden',
  },
  cover: {
    borderRadius: 10,
    height: 92,
    width: 64,
  },
  detailsContainer: {
    flex: 1,
    justifyContent: 'center',
    marginStart: 16,
    minHeight: 92,
  },
  meta: {
    fontSize: 12.5,
    marginTop: 4,
  },
  novelName: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 21,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
});
