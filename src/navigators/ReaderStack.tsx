import { useEffect, useRef } from 'react';

import { createNativeStackNavigator } from '@react-navigation/native-stack';

// Screens
import Novel from '../screens/novel/NovelScreen';
import Reader from '../screens/reader/ReaderScreen';

import {
  ChapterScreenProps,
  NovelScreenProps,
  ReaderStackParamList,
} from './types';
import { NovelContextProvider } from '@screens/novel/NovelContext';
import {
  useAppSettings,
  useChapterReaderSettings,
  useTheme,
} from '@hooks/persisted';
import {
  cleanupEphemeralNovel,
  isEphemeralNovel,
} from '@services/local/ephemeralNovels';

const Stack = createNativeStackNavigator<ReaderStackParamList>();

// @ts-ignore
const ReaderStack = ({ route }) => {
  const params = useRef(route?.params);
  const theme = useTheme();
  const { reduceAppAnimations = false } = useAppSettings();
  // The reader has a background of its own, so the screen is given the same one
  // to keep the app background from showing while the chapter is pushed.
  const { theme: readerBackground } = useChapterReaderSettings();
  // eslint-disable-next-line react-hooks/refs
  const routeParams = route?.params ?? params.current;

  // A document opened only to be read (ephemeral novel) is purged when
  // this stack unmounts, i.e. when the user leaves Novel/Reader entirely.
  const ephemeralNovelIdRef = useRef<number | undefined>(undefined);
  if (ephemeralNovelIdRef.current === undefined) {
    const candidate = routeParams as
      | { id?: number; novel?: { id?: number } }
      | undefined;
    ephemeralNovelIdRef.current = candidate?.novel?.id ?? candidate?.id;
  }
  useEffect(() => {
    return () => {
      const novelId = ephemeralNovelIdRef.current;
      if (novelId !== undefined && isEphemeralNovel(novelId)) {
        void cleanupEphemeralNovel(novelId);
      }
    };
  }, []);

  return (
    <NovelContextProvider
      route={
        routeParams as NovelScreenProps['route'] | ChapterScreenProps['route']
      }
    >
      <Stack.Navigator
        screenOptions={{
          animation: reduceAppAnimations ? 'none' : undefined,
          contentStyle: { backgroundColor: theme.background },
          headerShown: false,
        }}
      >
        <Stack.Screen name="Novel" component={Novel} />
        <Stack.Screen
          name="Chapter"
          component={Reader}
          options={{ contentStyle: { backgroundColor: readerBackground } }}
        />
      </Stack.Navigator>
    </NovelContextProvider>
  );
};

export default ReaderStack;
