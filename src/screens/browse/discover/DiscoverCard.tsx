import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  Image,
  Pressable,
  ImageSourcePropType,
} from 'react-native';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';
import { getString } from '@i18n/translations';

import { ThemeColors } from '@theme/types';

interface Props {
  trackerName: string;
  icon: ImageSourcePropType;
  onPress: () => void;
  theme: ThemeColors;
}

const DiscoverCard: React.FC<Props> = ({
  theme,
  icon,
  trackerName,
  onPress,
}) => {
  return (
    <Pressable
      accessibilityLabel={`${getString('browse')} ${trackerName}`}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.container,
        {
          backgroundColor: theme.surfaceContainerLow ?? theme.surfaceVariant,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
      onPress={onPress}
      android_ripple={{ color: theme.rippleColor }}
    >
      <Image source={icon} style={styles.icon} fadeDuration={0} />
      <View style={styles.details}>
        <Text style={[styles.name, { color: theme.onSurface }]}>
          {trackerName}
        </Text>
        <Text style={[styles.action, { color: theme.primary }]}>
          {getString('browse')}
        </Text>
      </View>
      <MaterialCommunityIcons
        name="chevron-right"
        size={24}
        color={theme.onSurfaceVariant}
      />
    </Pressable>
  );
};

export default DiscoverCard;

const styles = StyleSheet.create({
  action: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  container: {
    alignItems: 'center',
    borderRadius: 16,
    flexDirection: 'row',
    marginHorizontal: 12,
    marginVertical: 4,
    padding: 16,
  },
  details: {
    flex: 1,
    marginLeft: 16,
  },
  icon: {
    borderRadius: 12,
    height: 48,
    width: 48,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 21,
  },
});
