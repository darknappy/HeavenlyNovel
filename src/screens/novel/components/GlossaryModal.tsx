import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  TextInput as RNTextInput,
} from 'react-native';
import { TextInput } from 'react-native-paper';

import { Dialog } from '@components';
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

interface GlossaryEntry {
  id: number;
  source: string;
  target: string;
}

const parseBulkLine = (
  line: string,
): { source: string; target: string } | null => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }

  const separators = ['=>', '->', '\t', '=', ':'];
  for (const separator of separators) {
    const index = trimmed.indexOf(separator);
    if (index > 0) {
      const source = trimmed.slice(0, index).trim();
      const target = trimmed.slice(index + separator.length).trim();
      if (source && target) {
        return { source, target };
      }
    }
  }

  return null;
};

const GlossaryModal = ({ visible, onDismiss, novelId }: GlossaryModalProps) => {
  const [entries, setEntries] = useState<GlossaryEntry[]>([]);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [search, setSearch] = useState('');
  const [importing, setImporting] = useState(false);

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

  const importBulk = async () => {
    const lines = bulkText.split(/\r?\n/);
    const parsed = lines
      .map(parseBulkLine)
      .filter(
        (item): item is { source: string; target: string } => item !== null,
      );

    if (parsed.length === 0) {
      return;
    }

    setImporting(true);
    try {
      for (const item of parsed) {
        await addGlossaryEntry({
          novelId,
          source: item.source,
          target: item.target,
        });
      }
      setBulkText('');
      await load();
    } finally {
      setImporting(false);
    }
  };

  const remove = async (id: number) => {
    await deleteGlossaryEntry(id);
    await load();
  };

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return entries;
    }
    return entries.filter(
      entry =>
        entry.source.toLowerCase().includes(query) ||
        entry.target.toLowerCase().includes(query),
    );
  }, [entries, search]);

  const bulkCount = useMemo(
    () => bulkText.split(/\r?\n/).map(parseBulkLine).filter(Boolean).length,
    [bulkText],
  );

  return (
    <Dialog.Root visible={visible} onDismiss={onDismiss}>
      <Dialog.Title>{getString('glossary.title')}</Dialog.Title>
      <Dialog.Content>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {getString('glossary.addEntry')}
          </Text>
          <View style={styles.row}>
            <TextInput
              mode="outlined"
              label={getString('glossary.source')}
              value={source}
              onChangeText={setSource}
              style={styles.input}
            />
            <TextInput
              mode="outlined"
              label={getString('glossary.translation')}
              value={target}
              onChangeText={setTarget}
              style={styles.input}
            />
            <Pressable
              style={styles.addButton}
              onPress={() => void add()}
              disabled={!source.trim() || !target.trim()}
            >
              <Text style={styles.addButtonText}>+</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {getString('glossary.bulkImport', { count: bulkCount })}
          </Text>
          <Text style={styles.hint}>{getString('glossary.bulkHint')}</Text>
          <RNTextInput
            multiline
            value={bulkText}
            onChangeText={setBulkText}
            placeholder={getString('glossary.placeholderExample')}
            style={styles.bulkInput}
          />
          <Pressable
            style={[
              styles.importButton,
              (importing || bulkCount === 0) && styles.disabledButton,
            ]}
            onPress={() => void importBulk()}
            disabled={importing || bulkCount === 0}
          >
            <Text style={styles.importButtonText}>
              {importing
                ? getString('glossary.importing')
                : getString('glossary.importCount', { count: bulkCount })}
            </Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <TextInput
            mode="outlined"
            label={getString('common.search')}
            value={search}
            onChangeText={setSearch}
            style={styles.searchInput}
          />
          <Text style={styles.countText}>
            {getString('glossary.entryCount', {
              filtered: filteredEntries.length,
              total: entries.length,
            })}
          </Text>
          <FlatList
            data={filteredEntries}
            keyExtractor={item => String(item.id)}
            style={styles.list}
            initialNumToRender={20}
            maxToRenderPerBatch={20}
            windowSize={10}
            renderItem={({ item }) => (
              <View style={styles.entry}>
                <Text style={styles.entryText} numberOfLines={2}>
                  {item.source} → {item.target}
                </Text>
                <Pressable
                  style={styles.removeButton}
                  onPress={() => void remove(item.id)}
                >
                  <Text style={styles.removeButtonText}>✕</Text>
                </Pressable>
              </View>
            )}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                {getString('glossary.empty')}
              </Text>
            }
          />
        </View>
        <Text style={styles.hint}>{getString('glossary.geminiNote')}</Text>
      </Dialog.Content>
      <Dialog.Actions>
        <Dialog.Action onPress={onDismiss}>
          {getString('common.close')}
        </Dialog.Action>
      </Dialog.Actions>
    </Dialog.Root>
  );
};

const styles = StyleSheet.create({
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, marginRight: 8 },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6200ee',
  },
  addButtonText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  hint: { fontSize: 12, color: '#666', marginBottom: 8 },
  bulkInput: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: 8,
    textAlignVertical: 'top',
    marginBottom: 8,
  },
  importButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#6200ee',
  },
  importButtonText: { color: '#fff', fontWeight: '600' },
  disabledButton: { opacity: 0.5 },
  searchInput: { marginBottom: 8 },
  countText: { fontSize: 12, color: '#666', marginBottom: 8 },
  list: { maxHeight: 260 },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  entryText: { flex: 1, fontSize: 14 },
  removeButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeButtonText: { fontSize: 16, color: '#999' },
  emptyText: { textAlign: 'center', padding: 16, color: '#999' },
});

export default GlossaryModal;
