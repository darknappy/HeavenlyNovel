import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TextInput } from 'react-native-paper';

import { Button, Dialog } from '@components';
import { getString } from '@i18n/translations';
import { getNovelJournal, setNovelJournal } from '@services/novelJournal';

interface Props {
  novelId?: number;
  visible: boolean;
  onDismiss: () => void;
}

const NovelJournalDialog = ({ novelId, visible, onDismiss }: Props) => {
  // Mounted fresh on every open (keyed by the parent), so the initial
  // value always reflects the stored note.
  const [text, setText] = useState(() =>
    novelId !== undefined ? getNovelJournal(novelId) : '',
  );

  const save = () => {
    if (novelId !== undefined) {
      setNovelJournal(novelId, text);
    }
    onDismiss();
  };

  return (
    <Dialog.Root visible={visible} onDismiss={onDismiss}>
      <Dialog.Header>
        <Dialog.Title>{getString('novelScreen.journal')}</Dialog.Title>
      </Dialog.Header>
      <Dialog.Content>
        <TextInput
          label={getString('novelScreen.journalPlaceholder')}
          value={text}
          onChangeText={setText}
          mode="outlined"
          multiline
          numberOfLines={5}
          autoFocus
        />
        <View style={styles.actions}>
          <Button
            mode="text"
            title={getString('common.cancel')}
            onPress={onDismiss}
          />
          <Button
            mode="contained"
            title={getString('common.save')}
            onPress={save}
          />
        </View>
      </Dialog.Content>
    </Dialog.Root>
  );
};

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
    marginTop: 16,
  },
});

export default NovelJournalDialog;
