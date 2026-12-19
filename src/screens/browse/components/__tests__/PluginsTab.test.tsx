import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@test-utils';
import { defaultTheme } from '@theme/md3/defaultTheme';
import type { ThemeColors } from '@theme/types';
import type { PluginItem } from '@plugins/types';
import { PluginsTab } from '../PluginsTab';

const mockRefreshPlugins = jest.fn();
const mockInstallPlugin = jest.fn();
const mockUpdatePlugin = jest.fn();
const mockState = {
  available: [] as PluginItem[],
  failedRepositoryCount: 0,
  installed: [] as PluginItem[],
  rawAvailable: [] as PluginItem[],
};

jest.mock('@hooks/persisted', () => ({
  useAppSettings: () => ({ disableLoadingAnimations: true }),
  useAvailablePlugins: () => mockState.rawAvailable,
  useFailedRepositoryCount: () => mockState.failedRepositoryCount,
  useFilteredAvailablePlugins: () => mockState.available,
  useInstalledPlugins: () => mockState.installed,
  usePluginActions: () => ({
    installPlugin: mockInstallPlugin,
    refreshPlugins: mockRefreshPlugins,
    updatePlugin: mockUpdatePlugin,
  }),
  useTheme: () => ({}),
}));

jest.mock('@hooks/persisted/useTheme', () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
  useTheme: () => ({}),
}));

jest.mock('@components/AppErrorBoundary/AppErrorBoundary', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('@screens/novel/NovelContext', () => ({
  NovelContextProvider: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('@i18n/translations', () => ({
  getString: (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
  localization: {},
}));

jest.mock('@utils/showToast', () => ({
  showToast: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  const frame = { height: 800, width: 400, x: 0, y: 0 };
  const insets = { bottom: 0, left: 0, right: 0, top: 0 };

  return {
    SafeAreaFrameContext: ReactModule.createContext(frame),
    SafeAreaInsetsContext: ReactModule.createContext(insets),
    SafeAreaProvider: ({ children }: { children: ReactNode }) => children,
    SafeAreaView: ({ children, ...props }: { children: ReactNode }) =>
      ReactModule.createElement(View, props, children),
    initialWindowMetrics: { frame, insets },
    useSafeAreaFrame: () => frame,
    useSafeAreaInsets: () => insets,
  };
});

jest.mock('@components', () => {
  const ReactModule = require('react');
  const { Pressable, Text } = require('react-native');

  return {
    Button: ({ onPress, title }: { onPress?: () => void; title?: string }) =>
      ReactModule.createElement(
        Pressable,
        { accessibilityRole: 'button', onPress },
        ReactModule.createElement(Text, null, title),
      ),
    EmptyView: () => null,
    IconButtonV2: ({
      accessibilityLabel,
      onPress,
    }: {
      accessibilityLabel?: string;
      onPress?: () => void;
    }) =>
      ReactModule.createElement(Pressable, {
        accessibilityLabel,
        accessibilityRole: 'button',
        onPress,
      }),
  };
});

const createPlugin = (id: string, name: string): PluginItem => ({
  id,
  name,
  lang: 'English',
  site: `https://${id}.example.com`,
  version: '1.0.0',
  url: `https://example.com/${id}.js`,
  iconUrl: `https://example.com/${id}.png`,
});

const installedPlugin = createPlugin('installed', 'Installed');
const availablePlugin = createPlugin('available', 'Available');

const navigation = { navigate: jest.fn() } as never;
const hidden = { includeHiddenElements: true };

describe('PluginsTab', () => {
  beforeEach(() => {
    mockState.available = [];
    mockState.failedRepositoryCount = 0;
    mockState.installed = [];
    mockState.rawAvailable = [];
    mockRefreshPlugins.mockResolvedValue({ failedRepositoryCount: 0 });
    mockInstallPlugin.mockResolvedValue(undefined);
  });

  it('shows a skeleton until the plugin list is mounted and reloads empty results', async () => {
    render(
      <PluginsTab
        navigation={navigation}
        searchText=""
        theme={defaultTheme.light as ThemeColors}
      />,
    );

    expect(screen.getByTestId('plugins-skeleton', hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId('fast-scrollbar-thumb')).not.toBeOnTheScreen();

    await waitFor(() =>
      expect(
        screen.queryByTestId('plugins-skeleton', hidden),
      ).not.toBeOnTheScreen(),
    );
    expect(screen.getByTestId('fast-scrollbar-thumb')).toBeOnTheScreen();
    expect(mockRefreshPlugins).toHaveBeenCalled();
  });

  it('explains when the language filter hides available plugins', async () => {
    mockState.installed = [installedPlugin];
    mockState.rawAvailable = [availablePlugin];
    mockState.available = [];

    render(
      <PluginsTab
        navigation={navigation}
        searchText=""
        theme={defaultTheme.light as ThemeColors}
      />,
    );

    await waitFor(() =>
      expect(
        screen.queryByTestId('plugins-skeleton', hidden),
      ).not.toBeOnTheScreen(),
    );

    const notice = await screen.findByText(
      'browseScreen.availableHiddenByLanguage {"count":1}',
    );
    fireEvent.press(notice);
    expect(
      (navigation as unknown as { navigate: jest.Mock }).navigate,
    ).toHaveBeenCalledWith('BrowseSettings');
  });

  it('offers retry and repositories when no plugins can be installed', async () => {
    mockState.installed = [installedPlugin];

    render(
      <PluginsTab
        navigation={navigation}
        searchText=""
        theme={defaultTheme.light as ThemeColors}
      />,
    );

    await waitFor(() =>
      expect(
        screen.queryByTestId('plugins-skeleton', hidden),
      ).not.toBeOnTheScreen(),
    );

    const retry = await screen.findByText('common.retry');
    mockRefreshPlugins.mockClear();
    fireEvent.press(retry);
    await waitFor(() => expect(mockRefreshPlugins).toHaveBeenCalledTimes(1));

    fireEvent.press(screen.getByText('browseScreen.repositories'));
    expect(
      (navigation as unknown as { navigate: jest.Mock }).navigate,
    ).toHaveBeenCalledWith('MoreStack', {
      screen: 'SettingsStack',
      params: { screen: 'RespositorySettings' },
    });
  });
});
