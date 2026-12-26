import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TextInput } from 'react-native-paper';

import { Button, Dialog } from '@components';
import { getString } from '@i18n/translations';

type Props = {
  visible: boolean;
  onDismiss: () => void;
  onSave: (note: string) => void;
};

const BookmarkNoteDialog = ({ visible, onDismiss, onSave }: Props) => {
  const [note, setNote] = useState('');

  const save = () => {
    onSave(note.trim());
    setNote('');
    onDismiss();
  };

  const dismiss = () => {
    setNote('');
    onDismiss();
  };

  return (
    <Dialog.Root visible={visible} onDismiss={dismiss}>
      <Dialog.Header>
        <Dialog.Title>{getString('readerScreen.addBookmarkNote')}</Dialog.Title>
      </Dialog.Header>
      <Dialog.Content>
        <TextInput
          label={getString('readerScreen.bookmarkNotePlaceholder')}
          value={note}
          onChangeText={setNote}
          mode="outlined"
          multiline
          numberOfLines={3}
          autoFocus
          onSubmitEditing={save}
        />
        <View style={styles.actions}>
          <Button
            mode="text"
            title={getString('common.cancel')}
            onPress={dismiss}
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

export default BookmarkNoteDialog;
