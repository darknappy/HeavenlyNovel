import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Dialog } from '@components';
import { useTheme } from '@hooks/persisted';
import { getString } from '@i18n/translations';
import {
  pickDuplicateKeeper,
  type DuplicateGroup,
} from '@services/library/duplicates';

interface Props {
  groups: DuplicateGroup[];
  visible: boolean;
  onDismiss: () => void;
  onKeepMostAdvanced: (group: DuplicateGroup, keeperId: number) => void;
}

const DuplicateNovelsDialog = ({
  groups,
  visible,
  onDismiss,
  onKeepMostAdvanced,
}: Props) => {
  const theme = useTheme();

  return (
    <Dialog.Root visible={visible} onDismiss={onDismiss}>
      <Dialog.Header>
        <Dialog.Title>
          {getString('libraryScreen.duplicates.title')}
        </Dialog.Title>
      </Dialog.Header>
      <Dialog.Content>
        <Text style={[styles.description, { color: theme.onSurfaceVariant }]}>
          {getString('libraryScreen.duplicates.description')}
        </Text>
        <ScrollView style={styles.scroll}>
          {groups.map(group => {
            const keeper = pickDuplicateKeeper(group);
            return (
              <View key={group.key} style={styles.group}>
                <Text
                  style={[styles.groupTitle, { color: theme.onSurface }]}
                  numberOfLines={1}
                >
                  {group.novels[0].name}
                </Text>
                {group.novels.map(novel => (
                  <Text
                    key={novel.id}
                    style={[styles.row, { color: theme.onSurfaceVariant }]}
                    numberOfLines={1}
                  >
                    {`${novel.pluginId} · ${novel.totalChapters ?? 0} ${
                      novel.id === keeper.id
                        ? getString('libraryScreen.duplicates.keeper')
                        : ''
                    }`}
                  </Text>
                ))}
                <Button
                  mode="contained-tonal"
                  compact
                  title={getString('libraryScreen.duplicates.keepMostAdvanced')}
                  onPress={() => onKeepMostAdvanced(group, keeper.id)}
                />
              </View>
            );
          })}
        </ScrollView>
        <View style={styles.actions}>
          <Button
            mode="text"
            title={getString('common.close')}
            onPress={onDismiss}
          />
        </View>
      </Dialog.Content>
    </Dialog.Root>
  );
};

const styles = StyleSheet.create({
  actions: {
    alignItems: 'flex-end',
    marginTop: 8,
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  group: {
    gap: 4,
    marginBottom: 18,
  },
  groupTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  row: {
    fontSize: 12.5,
  },
  scroll: {
    maxHeight: 380,
  },
});

export default DuplicateNovelsDialog;
