import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

import { useTheme } from '@hooks/persisted';
import {
  useLanguagesFilter,
  usePluginActions,
} from '@hooks/persisted/usePlugins';
import { getLocaleLanguageName, languages } from '@utils/constants/languages';

const LanguageSelectionStep = () => {
  const theme = useTheme();
  const languagesFilter = useLanguagesFilter();
  const { toggleLanguageFilter } = usePluginActions();

  return (
    <ScrollView style={styles.flex}>
      {languages.map(language => {
        const selected = languagesFilter.includes(language);
        return (
          <Pressable
            key={language}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            onPress={() => toggleLanguageFilter(language)}
            style={styles.row}
          >
            <Text
              style={[styles.label, { color: theme.onSurface }]}
              numberOfLines={1}
            >
              {getLocaleLanguageName(language)}
            </Text>
            {selected ? (
              <MaterialCommunityIcons
                name="check"
                size={20}
                color={theme.primary}
              />
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  label: {
    flex: 1,
    fontSize: 15,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 48,
    paddingHorizontal: 20,
  },
});

export default LanguageSelectionStep;
