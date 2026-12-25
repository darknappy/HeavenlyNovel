import React, { memo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  type TextInputInstance,
} from 'react-native';

import IconButtonV2 from '../IconButtonV2/IconButtonV2';
import { ThemeColors } from '../../theme/types';
import Menu from '../Menu';
import { MaterialDesignIconName } from '@type/icon';
import { getString } from '@i18n/translations';
import { Pressable } from 'react-native-gesture-handler';

export interface RightIcon {
  accessibilityLabel?: string;
  iconName: MaterialDesignIconName;
  color?: string;
  onPress: () => void;
}

interface MenuButton {
  title: string;
  onPress: () => void;
}

interface SearcbarProps {
  searchText: string;
  placeholder: string;
  onChangeText?: (text: string) => void;
  onSubmitEditing?: () => void;
  leftIcon: MaterialDesignIconName;
  rightIcons?: readonly RightIcon[];
  menuButtons?: MenuButton[];
  handleBackAction?: () => void;
  clearSearchbar: () => void;
  onLeftIconPress?: () => void;
  theme: ThemeColors;
  recentSearches?: string[];
  showRecentSearches?: boolean;
}

const Searchbar: React.FC<SearcbarProps> = ({
  searchText,
  placeholder,
  onChangeText,
  onSubmitEditing,
  leftIcon,
  rightIcons,
  menuButtons,
  handleBackAction,
  clearSearchbar,
  onLeftIconPress,
  theme,
  recentSearches,
  showRecentSearches = false,
}) => {
  const searchbarRef = useRef<TextInputInstance>(null);
  const focusSearchbar = () => searchbarRef.current?.focus();
  const [extraMenu, showExtraMenu] = useState(false);
  const [focused, setFocused] = useState(false);

  const marginTop = 8;

  return (
    <>
      <View
        style={[
          styles.searchbarContainer,
          {
            marginTop,
            backgroundColor: theme.surface2,
          },
        ]}
      >
        <Pressable
          accessible={false}
          onPress={focusSearchbar}
          android_ripple={{ color: theme.rippleColor }}
          style={styles.searchbar}
        >
          <IconButtonV2
            accessibilityLabel={
              handleBackAction
                ? getString('common.back')
                : getString('common.search')
            }
            name={handleBackAction ? 'arrow-left' : leftIcon}
            color={theme.onSurface}
            onPress={() => {
              if (handleBackAction) {
                handleBackAction();
              } else if (onLeftIconPress) {
                onLeftIconPress();
              }
            }}
            theme={theme}
          />

          <TextInput
            accessibilityLabel={placeholder}
            ref={searchbarRef}
            style={[styles.textInput, { color: theme.onSurface }]}
            placeholder={placeholder}
            placeholderTextColor={theme.onSurfaceVariant}
            onChangeText={onChangeText}
            onSubmitEditing={onSubmitEditing}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            value={searchText}
          />
          {searchText !== '' ? (
            <IconButtonV2
              accessibilityLabel={getString('common.clear')}
              name="close"
              color={theme.onSurface}
              onPress={clearSearchbar}
              theme={theme}
            />
          ) : null}
          {rightIcons?.map((icon, index) => (
            <IconButtonV2
              accessibilityLabel={icon.accessibilityLabel}
              key={index}
              name={icon.iconName}
              color={icon.color || theme.onSurface}
              onPress={icon.onPress}
              theme={theme}
            />
          ))}
          {menuButtons?.length ? (
            <Menu
              visible={extraMenu}
              onDismiss={() => showExtraMenu(false)}
              anchor={
                <IconButtonV2
                  accessibilityLabel={getString('common.moreOptions')}
                  name="dots-vertical"
                  color={theme.onSurface}
                  onPress={() => showExtraMenu(true)}
                  theme={theme}
                />
              }
              contentStyle={{
                backgroundColor: theme.surface2,
                paddingVertical: 4,
              }}
            >
              {menuButtons?.map((button, index) => (
                <Menu.Item
                  key={index}
                  title={button.title}
                  style={{
                    backgroundColor: theme.surface2,
                    minHeight: 40,
                  }}
                  titleStyle={{
                    color: theme.onSurface,
                    fontSize: 14,
                  }}
                  onPress={() => {
                    showExtraMenu(false);
                    setTimeout(() => {
                      button.onPress();
                    }, 0);
                  }}
                />
              ))}
            </Menu>
          ) : null}
        </Pressable>
      </View>
      {showRecentSearches &&
      focused &&
      !searchText &&
      recentSearches?.length ? (
        <View style={styles.recentsRow}>
          {recentSearches.map(term => (
            <Pressable
              key={term}
              accessibilityRole="button"
              accessibilityLabel={term}
              onPressIn={() => {
                onChangeText?.(term);
                focusSearchbar();
              }}
              style={[
                styles.recentChip,
                { backgroundColor: theme.surfaceVariant },
              ]}
            >
              <Text
                style={[
                  styles.recentChipText,
                  { color: theme.onSurfaceVariant },
                ]}
                numberOfLines={1}
              >
                {term}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
};

export default memo(Searchbar);

const styles = StyleSheet.create({
  recentChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  recentChipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  recentsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 4,
    marginHorizontal: 16,
    marginTop: 2,
  },
  icon: {
    marginHorizontal: 8,
  },
  searchIconContainer: {
    borderRadius: 50,
    overflow: 'hidden',
  },
  searchbar: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: 8,
  },
  searchbarContainer: {
    borderRadius: 28,
    marginBottom: 12,
    marginHorizontal: 16,
    minHeight: 56,
    overflow: 'hidden',
    zIndex: 1,
  },
  textInput: {
    flex: 1,
    fontSize: 16,
    marginHorizontal: 8,
  },
});
