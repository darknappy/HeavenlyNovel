import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { IconButton } from 'react-native-paper';
import color from 'color';
import Animated, {
  Easing,
  ReduceMotion,
  withTiming,
} from 'react-native-reanimated';
import { useChapterContext } from '../ChapterContext';
import { getString } from '@i18n/translations';
import { useTheme } from '@hooks/persisted';
import { useNovelLayout } from '@screens/novel/NovelContext';

interface ChapterFooterProps {
  openReaderSheet: () => void;
  scrollToStart: () => void;
  openDrawer: () => void;
}

const fastOutSlowIn = Easing.bezier(0.4, 0.0, 0.2, 1.0);

const createEntering = (navigationBarHeight: number) => () => {
  'worklet';
  const animations = {
    transform: [
      {
        translateY: withTiming(0, {
          duration: 250,
          easing: fastOutSlowIn,
          reduceMotion: ReduceMotion.System,
        }),
      },
    ],
    opacity: withTiming(1, { duration: 150 }),
  };
  const initialValues = {
    transform: [{ translateY: 64 + navigationBarHeight }],
    opacity: 0,
  };
  return { initialValues, animations };
};

const createExiting = (navigationBarHeight: number) => () => {
  'worklet';
  const animations = {
    transform: [
      {
        translateY: withTiming(64 + navigationBarHeight, {
          duration: 250,
          easing: fastOutSlowIn,
          reduceMotion: ReduceMotion.System,
        }),
      },
    ],
    opacity: withTiming(0, { duration: 150 }),
  };
  const initialValues = {
    transform: [{ translateY: 0 }],
    opacity: 1,
  };
  return { initialValues, animations };
};

const ChapterFooter = ({
  openReaderSheet,
  scrollToStart,
  openDrawer,
}: ChapterFooterProps) => {
  const { nextChapter, prevChapter, navigateChapter } = useChapterContext();
  const theme = useTheme();
  const rippleConfig = {
    color: theme.rippleColor,
    borderless: true,
    radius: 50,
  };
  const { navigationBarHeight } = useNovelLayout();

  const style = useMemo(
    () => [
      {
        paddingBottom: navigationBarHeight + 12,
      },
    ],
    [navigationBarHeight],
  );

  const pillStyle = useMemo(
    () => ({
      backgroundColor: color(theme.surface).alpha(0.82).string(),
      borderColor: color(theme.outlineVariant).alpha(0.6).string(),
    }),
    [theme.outlineVariant, theme.surface],
  );

  const entering = useMemo(
    () => createEntering(navigationBarHeight),
    [navigationBarHeight],
  );
  const exiting = useMemo(
    () => createExiting(navigationBarHeight),
    [navigationBarHeight],
  );

  return (
    <Animated.View
      entering={entering}
      exiting={exiting}
      style={[styles.footer, style]}
    >
      <View style={[styles.buttonsContainer, pillStyle]}>
        <Pressable
          android_ripple={rippleConfig}
          style={styles.buttonStyles}
          onPress={() => navigateChapter('PREV')}
          accessibilityRole="button"
          accessibilityLabel={getString('readerScreen.footer.previous')}
          accessibilityState={{ disabled: !prevChapter }}
        >
          <IconButton
            icon="chevron-left"
            size={22}
            disabled={!prevChapter}
            iconColor={theme.onSurfaceVariant}
            accessible={false}
          />
        </Pressable>
        <Pressable
          android_ripple={rippleConfig}
          style={styles.buttonStyles}
          onPress={() => scrollToStart()}
          accessibilityRole="button"
          accessibilityLabel={getString('readerScreen.footer.top')}
        >
          <IconButton
            icon="chevron-up"
            size={22}
            iconColor={theme.onSurfaceVariant}
            accessible={false}
          />
        </Pressable>
        <Pressable
          android_ripple={rippleConfig}
          style={styles.buttonStyles}
          onPress={() => openDrawer()}
          accessibilityRole="button"
          accessibilityLabel={getString('common.chapters')}
        >
          <IconButton
            icon="format-list-bulleted"
            size={22}
            iconColor={theme.onSurfaceVariant}
            accessible={false}
          />
        </Pressable>
        <Pressable
          android_ripple={rippleConfig}
          style={styles.buttonStyles}
          onPress={openReaderSheet}
          accessibilityRole="button"
          accessibilityLabel={getString('common.settings')}
        >
          <IconButton
            icon="cog-outline"
            size={22}
            iconColor={theme.onSurfaceVariant}
            accessible={false}
          />
        </Pressable>
        <Pressable
          android_ripple={rippleConfig}
          style={styles.buttonStyles}
          onPress={() => navigateChapter('NEXT')}
          accessibilityRole="button"
          accessibilityLabel={getString('readerScreen.footer.next')}
          accessibilityState={{ disabled: !nextChapter }}
        >
          <IconButton
            icon="chevron-right"
            size={22}
            disabled={!nextChapter}
            iconColor={theme.onSurfaceVariant}
            accessible={false}
          />
        </Pressable>
      </View>
    </Animated.View>
  );
};

export default React.memo(ChapterFooter);

const styles = StyleSheet.create({
  buttonStyles: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  buttonsContainer: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    overflow: 'hidden',
    paddingVertical: 4,
  },
  footer: {
    bottom: 0,
    flex: 1,
    paddingHorizontal: 20,
    position: 'absolute',
    width: '100%',
    zIndex: 1,
  },
});
