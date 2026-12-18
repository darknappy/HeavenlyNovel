import React from 'react';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ThemeColors } from '@theme/types';
import Animated from 'react-native-reanimated';
import Color from 'color';
import { useAppSettings } from '@hooks/persisted/useSettings';

interface CustomBottomTabBarProps extends BottomTabBarProps {
  theme: ThemeColors;
  renderIcon: ({
    color,
    route,
  }: {
    route: { name: string };
    color: string;
  }) => React.ReactNode;
}

function CustomBottomTabBar({
  navigation,
  state,
  descriptors,
  insets,
  theme,
  renderIcon,
}: CustomBottomTabBarProps) {
  const { reduceAppAnimations = false } = useAppSettings();
  const transparentBg = Color(theme.secondaryContainer)
    .fade(1)
    .rgb()
    .toString();

  return (
    <View
      style={[
        styles.container,
        {
          // Frosted-glass bar: translucent surface over the app background
          // with a hairline separator (no native blur dependency needed).
          backgroundColor: Color(theme.surface2 || theme.surface)
            .alpha(0.82)
            .string(),
          borderTopColor: Color(theme.outlineVariant).alpha(0.6).string(),
          paddingBottom: 12 + (insets?.bottom || 0),
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const isFocused = state.index === index;
        const { options } = descriptors[route.key];

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });

          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        const onLongPress = () => {
          navigation.emit({
            type: 'tabLongPress',
            target: route.key,
          });
        };

        const iconColor = isFocused
          ? theme.onSecondaryContainer
          : theme.onSurfaceVariant;

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={onLongPress}
            style={styles.pressable}
            accessibilityRole="button"
            accessibilityLabel={
              typeof options.tabBarAccessibilityLabel === 'string'
                ? options.tabBarAccessibilityLabel
                : typeof options.title === 'string'
                ? options.title
                : route.name
            }
            accessibilityState={{ selected: isFocused }}
          >
            <View style={styles.iconContainer}>
              {/* The indicator is absolutely positioned and animated with a
                  transform so that growing it never re-runs layout, which
                  would otherwise make the icon tremble sideways as its
                  rounded pixel position shifts on every frame. */}
              <Animated.View
                style={[
                  styles.indicator,
                  {
                    transitionProperty: ['transform', 'backgroundColor'],
                    transitionDuration: reduceAppAnimations ? 0 : 250,
                    transitionTimingFunction: 'ease-in-out',
                    transform: [{ scaleX: isFocused ? 1 : 0.5 }],
                    backgroundColor: isFocused
                      ? theme.secondaryContainer
                      : transparentBg,
                  },
                ]}
              />
              {renderIcon({ color: iconColor, route })}
              {options.tabBarBadge != null && options.tabBarBadge !== '' ? (
                <View style={[styles.badge, { backgroundColor: theme.error }]}>
                  <Text style={[styles.badgeText, { color: theme.onError }]}>
                    {String(options.tabBarBadge)}
                  </Text>
                </View>
              ) : null}
            </View>
            {typeof options.title === 'string' ? (
              <Text
                style={[
                  styles.label,
                  {
                    color: isFocused ? theme.onSurface : theme.onSurfaceVariant,
                  },
                ]}
                numberOfLines={1}
              >
                {options.title}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export default CustomBottomTabBar;
export type { CustomBottomTabBarProps };

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    paddingTop: 12,
    paddingBottom: 12,
    paddingHorizontal: 0,
    minHeight: 64,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pressable: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    position: 'relative',
  },
  iconContainer: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
    maxWidth: 48,
    height: 32,
  },
  indicator: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 16,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
});
