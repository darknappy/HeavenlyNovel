import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { TextInput } from 'react-native-paper';

import { Dialog } from '@components';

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
    <Dialog.Root visible={visible} onDismiss={onDismiss}>
      <Dialog.Title>Glosario</Dialog.Title>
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
          <Pressable onPress={() => void add()}>
            <Text>+</Text>
          </Pressable>
        </View>
        <FlatList
          data={entries}
          keyExtractor={item => String(item.id)}
          style={styles.list}
          renderItem={({ item }) => (
            <View style={styles.entry}>
              <Text style={{ flex: 1 }}>
                {item.source} → {item.target}
              </Text>
              <Pressable onPress={() => void remove(item.id)}>
                <Text>✕</Text>
              </Pressable>
            </View>
          )}
        />
      </Dialog.Content>
      <Dialog.Actions>
        <Dialog.Action onPress={onDismiss}>Cerrar</Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

const styles = StyleSheet.create({
  entry: { alignItems: 'center', flexDirection: 'row', paddingVertical: 4 },
  input: { flex: 1, marginRight: 8 },
  list: { maxHeight: 300, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
});

export default GlossaryModal;
