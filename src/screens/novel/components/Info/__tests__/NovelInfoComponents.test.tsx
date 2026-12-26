import { Text } from 'react-native';
import { fireEvent, render, screen } from '@test-utils';
import type { ThemeColors } from '@theme/types';
import {
  CoverImage,
  NovelGenres,
  NovelThumbnail,
} from '../NovelInfoComponents';

jest.mock('@hooks/persisted', () => ({
  useTheme: () => ({}),
}));

jest.mock('@hooks/persisted/useSettings', () => ({
  useAppSettings: () => ({ reduceAppAnimations: false }),
}));

jest.mock('expo-image', () => {
  const { View } = require('react-native');

  return {
    ImageBackground: ({
      children,
      ...props
    }: Record<string, unknown> & { children?: React.ReactNode }) => (
      <View testID="cover-backdrop" {...props}>
        {children}
      </View>
    ),
  };
});

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');

  return {
    LinearGradient: ({ children, ...props }: Record<string, unknown>) => (
      <View testID="cover-gradient" {...props}>
        {children}
      </View>
    ),
  };
});

jest.mock('@screens/novel/NovelContext', () => ({
  NovelContextProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

jest.mock('../../../../../components', () => {
  const { Text: RNText, View } = require('react-native');

  return {
    Chip: ({ label }: { label: string }) => <RNText>{label}</RNText>,
    NovelCoverImage: (props: Record<string, unknown>) => (
      <View testID="novel-cover-image" {...props} />
    ),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const ReactModule = require('react');
  const { View } = jest.requireActual('react-native');
  const frame = { height: 844, width: 390, x: 0, y: 0 };
  const insets = { bottom: 0, left: 0, right: 0, top: 0 };
  return {
    SafeAreaFrameContext: ReactModule.createContext(frame),
    SafeAreaInsetsContext: ReactModule.createContext(insets),
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
    SafeAreaView: ({ children, ...props }: { children: React.ReactNode }) =>
      ReactModule.createElement(View, props, children),
    initialWindowMetrics: { frame, insets },
    useSafeAreaFrame: () => frame,
    useSafeAreaInsets: () => insets,
  };
});

const theme = {
  background: '#121212',
  onBackground: '#1C1B1F',
} as ThemeColors;

describe('CoverImage', () => {
  const source = { uri: 'https://example.com/cover.jpg' };

  it('renders the cover as an ImageBackground backdrop behind the content', () => {
    render(
      <CoverImage source={source} theme={theme} hideBackdrop={false}>
        <CoverImageContent />
      </CoverImage>,
    );

    const backdrop = screen.getByTestId('cover-backdrop');
    expect(backdrop.props.source).toBe(source);
    expect(backdrop.props.contentFit).toBe('cover');
    expect(backdrop.props.cachePolicy).toBe('memory-disk');
    expect(backdrop.props.transition).toBe(150);
    expect(backdrop.props.blurRadius).toBeUndefined();
    expect(screen.getByTestId('cover-gradient').props.locations).toEqual([
      0, 0.55, 1,
    ]);
    expect(screen.getByText('Novel content')).toBeTruthy();
  });

  it('skips the backdrop when hideBackdrop is enabled', () => {
    render(
      <CoverImage source={source} theme={theme} hideBackdrop>
        <CoverImageContent />
      </CoverImage>,
    );

    expect(screen.queryByTestId('cover-backdrop')).toBeNull();
    expect(screen.getByText('Novel content')).toBeTruthy();
  });

  it('renders the placeholder fallback when the cover is missing', () => {
    render(
      <CoverImage source={{ uri: '' }} theme={theme} hideBackdrop={false}>
        <CoverImageContent />
      </CoverImage>,
    );

    expect(screen.queryByTestId('cover-backdrop')).toBeNull();
    expect(screen.queryByTestId('cover-gradient')).toBeNull();
    expect(screen.getByText('Novel content')).toBeTruthy();
  });
});

const CoverImageContent = () => (
  <Text testID="cover-content">Novel content</Text>
);

describe('NovelGenres', () => {
  it('renders normalized genres', () => {
    render(
      <NovelGenres theme={theme} genres="Fantasy,  Adventure, , Romance " />,
    );

    expect(screen.getByText('Fantasy')).toBeTruthy();
    expect(screen.getByText('Adventure')).toBeTruthy();
    expect(screen.getByText('Romance')).toBeTruthy();
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['malformed', ['Fantasy'] as unknown as string],
  ])('does not crash for %s genres', (_case, genres) => {
    expect(() =>
      render(<NovelGenres theme={theme} genres={genres} />),
    ).not.toThrow();
  });
});

describe('NovelThumbnail', () => {
  it('forwards source.headers via requestInit in collapsed and expanded states', () => {
    const headers = {
      Referer: 'https://example.com',
      'User-Agent': 'LNReader',
    };

    render(
      <NovelThumbnail
        recyclingKey="plugin:novel"
        source={{ uri: 'https://example.com/cover.jpg', headers }}
        theme={theme}
        setCustomNovelCover={jest.fn()}
        saveNovelCover={jest.fn()}
      />,
    );

    const collapsedCover = screen.getByTestId('novel-cover-image');
    expect(collapsedCover.props.iconSize).toBe(36);
    expect(collapsedCover.props.requestInit).toEqual({ headers });

    fireEvent.press(collapsedCover);

    const expandedCover = screen.getByTestId('novel-cover-image');
    expect(expandedCover.props.iconSize).toBe(64);
    expect(expandedCover.props.contentFit).toBe('contain');
    expect(expandedCover.props.requestInit).toEqual({ headers });
  });

  it('omits requestInit when source.headers is not provided', () => {
    render(
      <NovelThumbnail
        recyclingKey="plugin:novel"
        source={{ uri: 'https://example.com/cover.jpg' }}
        theme={theme}
        setCustomNovelCover={jest.fn()}
        saveNovelCover={jest.fn()}
      />,
    );

    const collapsedCover = screen.getByTestId('novel-cover-image');
    expect(collapsedCover.props.iconSize).toBe(36);
    expect(collapsedCover.props.requestInit).toBeUndefined();

    fireEvent.press(collapsedCover);

    const expandedCover = screen.getByTestId('novel-cover-image');
    expect(expandedCover.props.iconSize).toBe(64);
    expect(expandedCover.props.contentFit).toBe('contain');
    expect(expandedCover.props.requestInit).toBeUndefined();
  });
});
