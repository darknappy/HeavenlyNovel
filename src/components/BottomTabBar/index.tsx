import React from 'react';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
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
          backgroundColor: theme.surface2 || theme.surface,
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
            </View>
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
    width: 64,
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
});
