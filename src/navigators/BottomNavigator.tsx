import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Color from 'color';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import Library from '../screens/library/LibraryScreen';
import Updates from '../screens/updates/UpdatesScreen';
import History from '../screens/history/HistoryScreen';
import Browse from '../screens/browse/BrowseScreen';
import ReadingInsights from '../screens/ReadingInsightsScreen/ReadingInsightsScreen';

import { getString } from '@i18n/translations';
import {
  useAppSettings,
  useFilteredInstalledPlugins,
  useTheme,
} from '@hooks/persisted';
import { BottomNavigatorParamList, RootStackParamList } from './types';
import Icon from '@react-native-vector-icons/material-design-icons';
import { MaterialDesignIconName } from '@type/icon';
import { BottomTabBar } from '@components';
import type { ThemeColors } from '@theme/types';
import { MAIN_TABS, orderMainTabs, type MainTabName } from './mainTabs';

type BottomNavigatorNavigationProps = NativeStackScreenProps<
  RootStackParamList,
  'BottomNavigator'
>['navigation'];

/**
 * Persistent top bar shared by every main tab (Melo-style): the brand on the
 * left and the same action cluster on the top right — global search, the
 * OPDS/Kavita catalog and settings — so those options stay in the same
 * place no matter which menu you are in.
 */
const MainTopBar = ({
  navigation,
  theme,
}: {
  navigation: BottomNavigatorNavigationProps;
  theme: ThemeColors;
}) => {
  const insets = useSafeAreaInsets();
  const action = (
    icon: MaterialDesignIconName,
    label: string,
    onPress: () => void,
  ) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.topBarButton}
    >
      <Icon name={icon} size={24} color={theme.onSurface} />
    </Pressable>
  );

  return (
    <View
      style={[
        styles.topBar,
        {
          paddingTop: insets.top,
          backgroundColor: Color(theme.surface).alpha(0.82).string(),
          borderBottomColor: Color(theme.outlineVariant).alpha(0.6).string(),
        },
      ]}
    >
      <Text style={[styles.brand, { color: theme.onSurface }]}>
        Heavenly Novel
      </Text>
      <View style={styles.topBarSpacer} />
      {action('magnify', getString('common.search'), () =>
        navigation.navigate('GlobalSearchScreen', {}),
      )}
      {action('server-network-outline', getString('opds.title'), () =>
        navigation.navigate('OPDS'),
      )}
      {action('cog-outline', getString('common.settings'), () =>
        navigation.navigate('MoreStack', {
          screen: 'SettingsStack',
          params: { screen: 'Settings' },
        }),
      )}
    </View>
  );
};

const Tab = createBottomTabNavigator<BottomNavigatorParamList>();

// Reading summary is its own tab, so it never shows a back button there.
const ReadingInsightsTab = () => <ReadingInsights showBackButton={false} />;

const BottomNavigator = ({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'BottomNavigator'>) => {
  const theme = useTheme();

  const {
    showHistoryTab = true,
    showUpdatesTab = true,
    reduceAppAnimations = false,
    tabOrder,
  } = useAppSettings();

  const filteredInstalledPlugins = useFilteredInstalledPlugins();
  const pluginsWithUpdate = useMemo(
    () => filteredInstalledPlugins.filter(p => p.hasUpdate).length,
    [filteredInstalledPlugins],
  );

  const renderIcon = useCallback(
    ({ color, route }: { route: { name: string }; color: string }) => {
      let iconName: MaterialDesignIconName;
      switch (route.name) {
        case 'Library':
          iconName = 'book-open-page-variant-outline';
          break;
        case 'Updates':
          iconName = 'bell-outline';
          break;
        case 'History':
          iconName = 'history';
          break;
        case 'Browse':
          iconName = 'compass-outline';
          break;
        case 'ReadingInsights':
          iconName = 'chart-bar';
          break;
        default:
          iconName = 'circle-outline';
      }

      return <Icon name={iconName} color={color} size={24} />;
    },
    [],
  );

  const renderTabBar = useCallback(
    (props: any) => (
      <BottomTabBar {...props} theme={theme} renderIcon={renderIcon} />
    ),
    [theme, renderIcon],
  );

  const tabScreens = useMemo(() => {
    const components: Record<MainTabName, React.ComponentType<any>> = {
      Library,
      Updates,
      History,
      Browse,
      ReadingInsights: ReadingInsightsTab,
    };
    const visibleTabs = MAIN_TABS.filter(tab => {
      if (tab.name === 'Updates') {
        return showUpdatesTab;
      }
      if (tab.name === 'History') {
        return showHistoryTab;
      }
      return true;
    });
    return orderMainTabs(visibleTabs, tabOrder).map(tab => ({
      name: tab.name,
      title: getString(tab.titleKey as never),
      component: components[tab.name],
      freezeOnBlur: tab.name === 'Browse' ? false : undefined,
      tabBarBadge:
        tab.name === 'Browse' && pluginsWithUpdate
          ? pluginsWithUpdate.toString()
          : undefined,
    }));
  }, [pluginsWithUpdate, showHistoryTab, showUpdatesTab, tabOrder]);

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <MainTopBar navigation={navigation} theme={theme} />
      <Tab.Navigator
        screenOptions={() => ({
          headerShown: false,
          animation: 'fade',
          transitionSpec: reduceAppAnimations
            ? { animation: 'timing', config: { duration: 0 } }
            : undefined,
          lazy: true,
          tabBarBadgeStyle: {
            backgroundColor: theme.error,
            color: theme.onError,
          },
        })}
        tabBar={renderTabBar}
      >
        {tabScreens.map(tab => (
          <Tab.Screen
            key={tab.name}
            name={tab.name}
            component={tab.component}
            options={{
              title: tab.title,
              freezeOnBlur: tab.freezeOnBlur,
              tabBarBadge: tab.tabBarBadge,
            }}
          />
        ))}
      </Tab.Navigator>
    </View>
  );
};

export default BottomNavigator;

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 4,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brand: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.2,
    marginLeft: 8,
  },
  topBarSpacer: {
    flex: 1,
  },
  topBarButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
