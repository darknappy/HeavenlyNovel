import { useCallback, useMemo } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import Library from '../screens/library/LibraryScreen';
import Updates from '../screens/updates/UpdatesScreen';
import History from '../screens/history/HistoryScreen';
import Browse from '../screens/browse/BrowseScreen';
import ReadingInsights from '../screens/ReadingInsightsScreen/ReadingInsightsScreen';
import More from '../screens/more/MoreScreen';

import { getString } from '@i18n/translations';
import {
  useAppSettings,
  useFilteredInstalledPlugins,
  useTheme,
} from '@hooks/persisted';
import { BottomNavigatorParamList } from './types';
import Icon from '@react-native-vector-icons/material-design-icons';
import { MaterialDesignIconName } from '@type/icon';
import { BottomTabBar } from '@components';

const Tab = createBottomTabNavigator<BottomNavigatorParamList>();

// Reading summary is its own tab, so it never shows a back button there.
const ReadingInsightsTab = () => <ReadingInsights showBackButton={false} />;

const BottomNavigator = () => {
  const theme = useTheme();

  const {
    showHistoryTab = true,
    showUpdatesTab = true,
    reduceAppAnimations = false,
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
        case 'More':
          iconName = 'menu';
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

  return (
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
      <Tab.Screen
        name="Library"
        component={Library}
        options={{
          title: getString('library'),
        }}
      />
      {showUpdatesTab ? (
        <Tab.Screen
          name="Updates"
          component={Updates}
          options={{
            title: getString('updates'),
          }}
        />
      ) : null}
      {showHistoryTab ? (
        <Tab.Screen
          name="History"
          component={History}
          options={{
            title: getString('history'),
          }}
        />
      ) : null}
      <Tab.Screen
        name="Browse"
        component={Browse}
        options={{
          title: getString('browse'),
          freezeOnBlur: false,
          tabBarBadge: pluginsWithUpdate
            ? pluginsWithUpdate.toString()
            : undefined,
        }}
      />
      <Tab.Screen
        name="ReadingInsights"
        component={ReadingInsightsTab}
        options={{
          title: 'Resumen',
        }}
      />
      <Tab.Screen
        name="More"
        component={More}
        options={{
          title: getString('more'),
        }}
      />
    </Tab.Navigator>
  );
};

export default BottomNavigator;
