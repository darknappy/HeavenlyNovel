import { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Button, Dialog, Portal, Text, TextInput } from 'react-native-paper';
import { getString } from '@i18n/translations';
import { ThemeColors } from '@theme/types';
import {
  getGlossary,
  addGlossaryEntry,
  deleteGlossaryEntry,
} from '@database/queries/GlossaryQueries';

interface GlossaryModalProps {
  visible: boolean;
  onDismiss: () => void;
  novelId: number;
  theme: ThemeColors;
}

const GlossaryModal = ({
  visible,
  onDismiss,
  novelId,
  theme,
}: GlossaryModalProps) => {
  const [entries, setEntries] = useState<
    { id: number; source: string; target: string }[]
  >([]);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');

  const load = useCallback(async () => {
    const rows = await getGlossary(novelId);
    setEntries(
      rows.map(row => ({
        id: row.id,
        source: row.source,
        target: row.target,
      })),
    );
  }, [novelId]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    void load();
  }, [visible, load]);

  const add = async () => {
    if (!source.trim() || !target.trim()) {
      return;
    }
    await addGlossaryEntry({
      novelId,
      source: source.trim(),
      target: target.trim(),
    });
    setSource('');
    setTarget('');
    await load();
  };

  const remove = async (id: number) => {
    await deleteGlossaryEntry(id);
    await load();
  };

  return (
    <Portal>
      <Dialog
        visible={visible}
        onDismiss={onDismiss}
        style={{ backgroundColor: theme.surface }}
      >
        <Dialog.Title style={{ color: theme.onSurface }}>
          {'Glosario'}
        </Dialog.Title>
        <Dialog.Content>
          <View style={styles.row}>
            <TextInput
              mode="outlined"
              label="Origen"
              value={source}
              onChangeText={setSource}
              style={styles.input}
            />
            <TextInput
              mode="outlined"
              label="Traducción"
              value={target}
              onChangeText={setTarget}
              style={styles.input}
            />
            <Button mode="contained" onPress={add}>
              +
            </Button>
          </View>
          <FlatList
            data={entries}
            keyExtractor={item => String(item.id)}
            style={styles.list}
            renderItem={({ item }) => (
              <View style={styles.entry}>
                <Text style={{ color: theme.onSurface, flex: 1 }}>
                  {item.source} → {item.target}
                </Text>
                <Button onPress={() => remove(item.id)}>✕</Button>
              </View>
            )}
          />
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss}>
            {getString('common.close') ?? 'Cerrar'}
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const styles = StyleSheet.create({
  entry: { alignItems: 'center', flexDirection: 'row', paddingVertical: 4 },
  input: { flex: 1, marginRight: 8 },
  list: { maxHeight: 300, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
});

export default GlossaryModal;
