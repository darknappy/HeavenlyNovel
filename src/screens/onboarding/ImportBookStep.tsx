import { StyleSheet, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';

import { Button } from '@components';
import { useTheme } from '@hooks/persisted';
import useImport from '@hooks/persisted/useImport';
import { getString } from '@i18n/translations';

const ImportBookStep = () => {
  const theme = useTheme();
  const { importNovel } = useImport();

  const pickAndImport = () => {
    DocumentPicker.getDocumentAsync({
      type: [
        'application/epub+zip',
        'text/html',
        'application/pdf',
        'text/plain',
        'application/rtf',
        'text/rtf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.oasis.opendocument.text',
        'application/x-mobipocket-ebook',
        'application/vnd.amazon.ebook',
        'application/vnd.amazon.azw3',
        'application/x-fictionbook+xml',
        'text/xml',
        'application/xml',
        'application/octet-stream',
      ],
      copyToCacheDirectory: false,
      multiple: true,
    }).then(importNovel);
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.text, { color: theme.onSurfaceVariant }]}>
        {getString('onboardingScreen.importBookDescription')}
      </Text>
      <Button
        mode="contained"
        icon="book-arrow-up-outline"
        title={getString('advancedSettingsScreen.importEpub')}
        onPress={pickAndImport}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'flex-start',
    flex: 1,
    gap: 12,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  text: {
    fontSize: 14,
    lineHeight: 20,
  },
});

export default ImportBookStep;
