import React, { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SelectableChip } from '@components/index';
import { getString } from '@i18n/translations';
import { useChapterReaderSettings, useTheme } from '@hooks/persisted';
import { useNovelActions, useNovelValue } from '@screens/novel/NovelContext';

import { Font, readerFonts } from '@utils/constants/readerConstants';
import { FlatList } from 'react-native-gesture-handler';

interface FontChipProps {
  item: Font;
}

const ReaderFontPicker = () => {
  const theme = useTheme();
  const { fontFamily: globalFontFamily, setChapterReaderSettings } =
    useChapterReaderSettings();
  const novelSettings = useNovelValue('novelSettings');
  const { setNovelSettings } = useNovelActions();
  const fontFamily = novelSettings.readerFontFamily ?? globalFontFamily;

  const isSelected = useCallback(
    (item: Font) => item.fontFamily === fontFamily,
    [fontFamily],
  );

  const FontChipItem = useCallback(
    ({ item }: FontChipProps) => {
      return (
        <SelectableChip
          key={item.fontFamily}
          label={item.name}
          selected={isSelected(item)}
          theme={theme}
          onPress={() => {
            setChapterReaderSettings({ fontFamily: item.fontFamily });
            setNovelSettings({
              ...novelSettings,
              readerFontFamily: item.fontFamily,
            });
          }}
          customFontFamily={item.fontFamily}
        />
      );
    },
    [
      isSelected,
      setChapterReaderSettings,
      setNovelSettings,
      novelSettings,
      theme,
    ],
  );

  return (
    <View style={styles.row}>
      <Text style={[{ color: theme.onSurfaceVariant }, styles.title]}>
        {getString('readerScreen.bottomSheet.fontStyle')}
      </Text>
      <FlatList
        data={readerFonts}
        renderItem={FontChipItem}
        keyExtractor={(item, index) => 'font' + index}
        horizontal={true}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
};

export default React.memo(ReaderFontPicker);
const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  title: {
    marginEnd: 16,
  },
});
