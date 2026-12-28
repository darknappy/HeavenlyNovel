import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  useWindowDimensions,
  View,
} from 'react-native';
import { BottomSheetRef } from '@components/BottomSheet/BottomSheet';
import {
  NavigationState,
  SceneRendererProps,
  TabView,
} from 'react-native-tab-view';

import {
  SearchbarV2,
  Button,
  Dialog,
  EmptyView,
  ErrorScreenV2,
  SafeAreaView,
  TopTabBar,
} from '@components/index';
import { Checkbox } from '@components/Checkbox/Checkbox';
import { LibraryView } from './components/LibraryListView';
import BookshelfHeader, {
  type ContinueReadingItem,
} from './components/BookshelfHeader';
import DuplicateNovelsDialog from './components/DuplicateNovelsDialog';
import { findDuplicateGroups } from '@services/library/duplicates';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';
import LibraryBottomSheet from './components/LibraryBottomSheet/LibraryBottomSheet';
import { Banner } from './components/Banner';
import { Actionbar } from '@components/Actionbar/Actionbar';

import { useAppSettings, useHistory, useTheme } from '@hooks/persisted';
import { useSearch, useBackHandler, useBoolean } from '@hooks';
import { getString } from '@i18n/translations';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import { FAB, Portal } from 'react-native-paper';
import {
  markAllChaptersRead,
  markAllChaptersUnread,
} from '@database/queries/ChapterQueries';
import {
  getNovelById,
  removeNovelsFromLibrary,
} from '@database/queries/NovelQueries';
import SetCategoryModal from '@screens/novel/components/SetCategoriesModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SourceScreenSkeletonLoading from '@screens/browse/loadingAnimation/SourceScreenSkeletonLoading';
import { Row } from '@components/Common';
import { LibraryScreenProps } from '@navigators/types';
import { History, NovelInfo } from '@database/types';
import * as DocumentPicker from 'expo-document-picker';
import { backgroundTasks } from '@services/backgroundTasks';
import type {
  BackgroundTaskMetadata,
  TaskProgressUpdater,
} from '@services/backgroundTasks/contracts';
import {
  getLocalDocumentKind,
  importLocalDocument,
} from '@services/local/importDocument';
import {
  cleanupEphemeralNovel,
  registerEphemeralNovel,
  sweepEphemeralNovels,
} from '@services/local/ephemeralNovels';
import { importPdf } from '@services/pdf/import';
import useImport from '@hooks/persisted/useImport';
import { ThemeColors } from '@theme/types';
import { useLibraryContext } from '@components/Context/LibraryContext';
import xor from 'lodash-es/xor';
import { SelectionContext } from './SelectionContext';
import { getLibraryCategoryIndex } from './constants/constants';

type State = NavigationState<{
  key: string;
  title: string;
}>;

type TabViewLabelProps = {
  route: {
    id: number;
    name: string;
    sort: number;
    novelIds: number[];
    key: string;
    title: string;
  };
  labelText?: string;
  focused: boolean;
  color: string;
  allowFontScaling?: boolean;
  style?: StyleProp<TextStyle>;
};

const LibraryScreen = ({ navigation }: LibraryScreenProps) => {
  const { searchText, setSearchText, clearSearchbar, recentSearches } =
    useSearch();
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { left: leftInset, right: rightInset } = useSafeAreaInsets();
  const {
    library,
    categories,
    refetchLibrary,
    isLoading,
    error: libraryError,
    settings: {
      showNumberOfNovels,
      showContinueReadingButton = false,
      showContinueReadingHero = true,
      showQuickActions = true,
      showDuplicateBanner = true,
      downloadedOnlyMode,
      incognitoMode,
      lastUsedCategoryId,
      setLibrarySettings,
    },
  } = useLibraryContext();

  const { importNovel } = useImport();

  const [ephemeralOpening, setEphemeralOpening] = useState(false);
  const [ephemeralMeta, setEphemeralMeta] = useState<BackgroundTaskMetadata>({
    name: '',
    isRunning: false,
    progress: undefined,
    progressText: undefined,
  });
  const ephemeralCancelledRef = useRef(false);

  // Documents opened only to be read in a previous session (app killed
  // mid-read) must not linger as temporary novels.
  useEffect(() => {
    void sweepEphemeralNovels();
  }, []);
  const {
    reduceAppAnimations = false,
    useLibraryFAB = false,
    showRecentSearches: showRecentSearchesSetting,
  } = useAppSettings();

  const { isLoading: isHistoryLoading, history, error } = useHistory();
  const historyByNovelId = useMemo(() => {
    const chapters = new Map<number, History>();
    history.forEach(chapter => chapters.set(chapter.novelId, chapter));
    return chapters;
  }, [history]);

  // Recent-book hero: the first history entry (most recent first) whose novel
  // is in the library and still has unread chapters.
  const continueItems = useMemo<ContinueReadingItem[]>(() => {
    const byId = new Map(library.map(novel => [novel.id, novel]));
    const seen = new Set<number>();
    const items: ContinueReadingItem[] = [];
    for (const chapter of history) {
      const found = byId.get(chapter.novelId);
      if (!found || seen.has(found.id)) {
        continue;
      }
      seen.add(found.id);
      // Library rows carry the precomputed chapter counters from the DB.
      const novel = found as typeof found & {
        totalChapters?: number | null;
        chaptersUnread?: number | null;
      };
      const unread = novel.chaptersUnread ?? 0;
      const total = novel.totalChapters ?? 0;
      if (total > 0 && unread > 0 && unread < total) {
        items.push({
          novel: novel as ContinueReadingItem['novel'],
          chapter,
        });
      }
      if (items.length >= 1) {
        break;
      }
    }
    return items;
  }, [history, library]);

  const duplicateGroups = useMemo(
    () => findDuplicateGroups(library),
    [library],
  );
  const [showDuplicates, setShowDuplicates] = useState(false);
  const handleKeepMostAdvanced = useCallback(
    async (group: (typeof duplicateGroups)[number], keeperId: number) => {
      await removeNovelsFromLibrary(
        group.novels
          .filter(novel => novel.id !== keeperId)
          .map(novel => novel.id),
      );
      setShowDuplicates(false);
      refetchLibrary();
    },
    [refetchLibrary],
  );

  const layout = useWindowDimensions();

  const bottomSheetRef = useRef<BottomSheetRef | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] =
    useState(lastUsedCategoryId);

  const index = getLibraryCategoryIndex(categories, selectedCategoryId);
  const setIndex = useCallback(
    (nextIndex: number) => {
      const categoryId = categories[nextIndex]?.id;
      if (categoryId !== undefined) {
        setSelectedCategoryId(categoryId);
        setLibrarySettings({ lastUsedCategoryId: categoryId });
      }
    },
    [categories, setLibrarySettings],
  );

  const {
    value: setCategoryModalVisible,
    setTrue: showSetCategoryModal,
    setFalse: closeSetCategoryModal,
  } = useBoolean();

  const [selectedNovelIds, setSelectedNovelIds] = useState<number[]>([]);

  const selectedIdsSet = useMemo(
    () => new Set(selectedNovelIds),
    [selectedNovelIds],
  );
  const hasSelection = selectedNovelIds.length > 0;

  const toggleSelection = useCallback(
    (id: number) => setSelectedNovelIds(prev => xor(prev, [id])),
    [],
  );

  const selectionContextValue = useMemo(
    () => ({
      selectedIdsSet,
      hasSelection,
      toggleSelection,
      setSelectedNovelIds,
    }),
    [selectedIdsSet, hasSelection, toggleSelection],
  );

  const currentNovels = useMemo(() => {
    if (!categories.length) return [];
    const idsSet = new Set(categories[index].novelIds);
    return library.filter(l => idsSet.has(l.id));
  }, [categories, index, library]);

  useBackHandler(() => {
    if (selectedNovelIds.length) {
      setSelectedNovelIds([]);
      return true;
    }

    return false;
  });

  useEffect(
    () =>
      navigation.addListener('tabPress', e => {
        if (navigation.isFocused()) {
          e.preventDefault();

          bottomSheetRef.current?.present?.();
        }
      }),
    [navigation],
  );

  const searchbarPlaceholder =
    selectedNovelIds.length === 0
      ? getString('libraryScreen.searchbar')
      : getString('libraryScreen.selectedCount', {
          count: selectedNovelIds.length,
        });

  const openRandom = useCallback(() => {
    const randomNovel =
      currentNovels[Math.floor(Math.random() * currentNovels.length)];
    if (randomNovel) {
      navigation.navigate('ReaderStack', {
        screen: 'Novel',
        params: randomNovel,
      });
    }
  }, [currentNovels, navigation]);

  const openEphemeralDocument = useCallback(
    async (asset: { uri: string; name: string }) => {
      if (!getLocalDocumentKind(asset.name)) {
        showToast(getString('localImport.unsupportedFormat'));
        return;
      }
      ephemeralCancelledRef.current = false;
      setEphemeralMeta({
        name: asset.name,
        isRunning: true,
        progress: 0,
        progressText: undefined,
      });
      setEphemeralOpening(true);
      const updateProgress: TaskProgressUpdater = transformer =>
        setEphemeralMeta(previous => transformer(previous));
      try {
        const file = { uri: asset.uri, filename: asset.name };
        const novelId = asset.name.toLowerCase().endsWith('.pdf')
          ? await importPdf(file, updateProgress, { ephemeral: true })
          : await importLocalDocument(file, updateProgress, {
              ephemeral: true,
            });
        if (ephemeralCancelledRef.current) {
          await cleanupEphemeralNovel(novelId).catch(() => {});
          return;
        }
        registerEphemeralNovel(novelId);
        const novel = getNovelById(novelId);
        if (novel) {
          navigation.navigate('ReaderStack', {
            screen: 'Novel',
            params: novel as unknown as NovelInfo,
          });
        }
      } catch (caught) {
        if (!ephemeralCancelledRef.current) {
          showToast(
            getString('localImport.importFailed'),
            getErrorMessage(caught),
          );
        }
      } finally {
        setEphemeralOpening(false);
      }
    },
    [navigation],
  );

  const pickAndImport = useCallback(() => {
    DocumentPicker.getDocumentAsync({
      type: [
        'application/epub+zip',
        'text/html',
        'application/pdf',
        'text/plain',
        'application/rtf',
        'text/rtf',
        'application/x-mobipocket-ebook',
        'application/vnd.amazon.ebook',
        'application/vnd.amazon.azw3',
        'application/x-fictionbook+xml',
        'text/xml',
        'application/xml',
        // MOBI/FB2 files are frequently served with a generic MIME type.
        'application/octet-stream',
      ],
      copyToCacheDirectory: false,
      multiple: true,
    }).then(async result => {
      if (result.canceled) return;
      const epubAssets = result.assets.filter(asset =>
        /\.epub$/i.test(asset.name),
      );
      const docAssets = result.assets.filter(
        asset => !/\.epub$/i.test(asset.name),
      );
      if (epubAssets.length) {
        importNovel({ ...result, assets: epubAssets });
      }
      if (docAssets.length === 1 && !epubAssets.length) {
        // A single document opens straight into the reader and is not
        // kept in the library.
        await openEphemeralDocument(docAssets[0]);
      } else if (docAssets.length) {
        importNovel({ ...result, assets: docAssets });
      }
    });
  }, [importNovel, openEphemeralDocument]);

  const searchLower = useMemo(() => searchText.toLowerCase(), [searchText]);

  const renderTabBar = useCallback(
    (props: SceneRendererProps & { navigationState: State }) => {
      return categories.length ? (
        <TopTabBar
          {...props}
          scrollEnabled
          indicatorStyle={styles.tabBarIndicator}
          style={[
            {
              backgroundColor: theme.surface,
              borderBottomColor: theme.outlineVariant,
            },
            styles.tabBar,
          ]}
          tabStyle={styles.tabStyle}
          gap={8}
          inactiveColor={theme.secondary}
          activeColor={theme.primary}
          android_ripple={{ color: theme.rippleColor }}
        />
      ) : null;
    },
    [
      categories.length,
      styles.tabBar,
      styles.tabBarIndicator,
      styles.tabStyle,
      theme.outlineVariant,
      theme.primary,
      theme.rippleColor,
      theme.secondary,
      theme.surface,
    ],
  );
  const renderScene = useCallback(
    ({
      route,
    }: {
      route: {
        id: number;
        name: string;
        sort: number;
        novelIds: number[];
        key: string;
        title: string;
      };
    }) => {
      const idsSet = new Set(route.novelIds);
      const unfilteredNovels = library.filter(l => idsSet.has(l.id));

      const novels = searchLower
        ? unfilteredNovels.filter(
            n =>
              n.name.toLowerCase().includes(searchLower) ||
              (n.author?.toLowerCase().includes(searchLower) ?? false),
          )
        : unfilteredNovels;

      return (
        <>
          {searchText ? (
            <Button
              title={`${getString(
                'common.searchFor',
              )} "${searchText}" ${getString('common.globally')}`}
              style={styles.globalSearchBtn}
              onPress={() =>
                navigation.navigate('GlobalSearchScreen', {
                  searchText,
                })
              }
            />
          ) : null}
          <LibraryView
            categoryId={route.id}
            categoryName={route.name}
            novels={novels}
            pickAndImport={pickAndImport}
            navigation={navigation}
            historyByNovelId={historyByNovelId}
            showContinueReadingButton={showContinueReadingButton}
          />
        </>
      );
    },
    [
      library,
      historyByNovelId,
      showContinueReadingButton,
      navigation,
      pickAndImport,
      searchText,
      searchLower,
      styles.globalSearchBtn,
    ],
  );

  const renderLabel = useCallback(
    ({ route, color }: TabViewLabelProps) => {
      const novelIds = route?.novelIds?.filter(id => id !== 0);

      return (
        <Row>
          <Text style={[{ color }, styles.fontWeight500]}>{route.title}</Text>
          {showNumberOfNovels ? (
            <View
              style={[
                styles.badgeCtn,
                { backgroundColor: theme.surfaceVariant },
              ]}
            >
              <Text
                style={[styles.badgetText, { color: theme.onSurfaceVariant }]}
              >
                {novelIds.length}
              </Text>
            </View>
          ) : null}
        </Row>
      );
    },
    [
      showNumberOfNovels,
      styles.badgeCtn,
      styles.badgetText,
      styles.fontWeight500,
      theme.onSurfaceVariant,
      theme.surfaceVariant,
    ],
  );

  const handleLeftIconPress = useCallback(() => {
    if (selectedNovelIds.length > 0) {
      setSelectedNovelIds([]);
    }
  }, [selectedNovelIds.length]);

  const rightIcons = useMemo(
    () =>
      selectedNovelIds.length
        ? [
            {
              iconName: 'select-all' as const,
              onPress: () =>
                setSelectedNovelIds(currentNovels.map(novel => novel.id)),
            },
          ]
        : [
            {
              iconName: 'filter-variant' as const,
              onPress: () => bottomSheetRef.current?.present(),
            },
          ],
    [selectedNovelIds.length, currentNovels],
  );

  // Only "update this category" stays in the searchbar dropdown: updating
  // the whole library, importing, opening a random novel and the OPDS
  // catalog already have quick actions in the header (BookshelfHeader), so
  // repeating them here was noise.
  const menuButtons = useMemo(
    () => [
      {
        title: getString('libraryScreen.extraMenu.updateCategory'),
        onPress: () =>
          categories[index]?.id !== 2 &&
          backgroundTasks.enqueue({
            name: 'UPDATE_LIBRARY',
            data: {
              categoryId: categories[index].id,
              categoryName: categories[index].name,
            },
          }),
      },
    ],
    [categories, index],
  );

  const handleFABPress = useCallback(() => {
    if (history?.[0]) {
      navigation.navigate('ReaderStack', {
        screen: 'Chapter',
        params: {
          novel: {
            path: history[0].novelPath,
            pluginId: history[0].pluginId,
            name: history[0].novelName,
          } as NovelInfo,
          chapter: history[0],
        },
      });
    }
  }, [history, navigation]);

  const handleEditCategories = useCallback(() => setSelectedNovelIds([]), []);

  const handleCategorySuccess = useCallback(() => {
    setSelectedNovelIds([]);
    refetchLibrary();
  }, [refetchLibrary]);

  const bottomSheetStyle = useMemo(
    () => ({ marginStart: leftInset, marginEnd: rightInset }),
    [leftInset, rightInset],
  );

  const actionbarViewStyle = useMemo(
    () => ({ paddingStart: leftInset, paddingEnd: rightInset }),
    [leftInset, rightInset],
  );

  const markAllRead = useCallback(async () => {
    await markAllChaptersRead(selectedNovelIds);
    setSelectedNovelIds([]);
    refetchLibrary();
  }, [selectedNovelIds, refetchLibrary]);

  const markAllUnread = useCallback(async () => {
    await markAllChaptersUnread(selectedNovelIds);
    setSelectedNovelIds([]);
    refetchLibrary();
  }, [selectedNovelIds, refetchLibrary]);

  const {
    value: confirmRemoval,
    setTrue: showRemovalConfirmation,
    setFalse: closeRemovalConfirmation,
  } = useBoolean();

  const [purgeData, setPurgeData] = useState(true);
  const [purgeTranslations, setPurgeTranslations] = useState(true);
  const [purgeAudiobooks, setPurgeAudiobooks] = useState(true);

  const deleteSelected = useCallback(async () => {
    try {
      await removeNovelsFromLibrary(selectedNovelIds, {
        data: purgeData,
        translations: purgeTranslations,
        audiobooks: purgeAudiobooks,
      });
      closeRemovalConfirmation();
      setSelectedNovelIds([]);
      refetchLibrary();
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [
    closeRemovalConfirmation,
    purgeAudiobooks,
    purgeData,
    purgeTranslations,
    refetchLibrary,
    selectedNovelIds,
  ]);

  const actionbarActions = useMemo(
    () => [
      { icon: 'label-outline' as const, onPress: showSetCategoryModal },
      { icon: 'check' as const, onPress: markAllRead },
      { icon: 'check-outline' as const, onPress: markAllUnread },
      { icon: 'delete-outline' as const, onPress: showRemovalConfirmation },
    ],
    [showSetCategoryModal, markAllRead, markAllUnread, showRemovalConfirmation],
  );

  const navigationState = useMemo(
    () => ({
      index,
      routes: categories.map(category => ({
        key: String(category.id),
        title: category.name,
        id: category.id,
        name: category.name,
        sort: category.sort ?? 0,
        novelIds: category.novelIds,
      })),
    }),
    [categories, index],
  );

  return (
    <SafeAreaView excludeTop excludeBottom>
      <SearchbarV2
        recentSearches={recentSearches}
        showRecentSearches={showRecentSearchesSetting !== false}
        searchText={searchText}
        clearSearchbar={clearSearchbar}
        placeholder={searchbarPlaceholder}
        onLeftIconPress={handleLeftIconPress}
        onChangeText={setSearchText}
        leftIcon={selectedNovelIds.length ? 'close' : 'magnify'}
        rightIcons={rightIcons}
        menuButtons={menuButtons}
        theme={theme}
      />
      {downloadedOnlyMode ? (
        <Banner
          icon="cloud-off-outline"
          label={getString('moreScreen.downloadOnly')}
          theme={theme}
        />
      ) : null}
      {incognitoMode ? (
        <Banner
          icon="incognito"
          label={getString('moreScreen.incognitoMode')}
          theme={theme}
          backgroundColor={theme.tertiary}
          textColor={theme.onTertiary}
        />
      ) : null}

      {(showContinueReadingHero || showQuickActions) &&
      !searchText &&
      !isLoading &&
      !libraryError &&
      categories.length ? (
        <BookshelfHeader
          continueItems={continueItems}
          showContinueReading={showContinueReadingHero}
          showQuickActions={showQuickActions}
          categories={categories}
          hasNovels={library.length > 0}
          theme={theme}
          onOpenNovel={item =>
            navigation.navigate('ReaderStack', {
              screen: 'Novel',
              params: item,
            })
          }
          onContinue={(item, chapter) =>
            navigation.navigate('ReaderStack', {
              screen: 'Chapter',
              params: { novel: item, chapter },
            })
          }
          onImport={pickAndImport}
          onUpdateLibrary={() =>
            backgroundTasks.enqueue({ name: 'UPDATE_LIBRARY' })
          }
          onRandom={openRandom}
          onOpenOpds={() => navigation.navigate('OPDS')}
        />
      ) : null}

      {showDuplicateBanner && duplicateGroups.length && !searchText ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowDuplicates(true)}
          style={[
            styles.duplicatesBanner,
            { backgroundColor: theme.surfaceVariant },
          ]}
        >
          <MaterialCommunityIcons
            name="content-copy"
            size={16}
            color={theme.primary}
          />
          <Text
            style={[styles.duplicatesText, { color: theme.onSurfaceVariant }]}
            numberOfLines={1}
          >
            {`${getString('libraryScreen.duplicates.found')} (${
              duplicateGroups.length
            })`}
          </Text>
          <MaterialCommunityIcons
            name="chevron-right"
            size={18}
            color={theme.onSurfaceVariant}
          />
        </Pressable>
      ) : null}

      <SelectionContext.Provider value={selectionContextValue}>
        {isLoading ? (
          <SourceScreenSkeletonLoading theme={theme} />
        ) : libraryError ? (
          <ErrorScreenV2
            error={libraryError}
            actions={[
              {
                iconName: 'refresh',
                title: getString('common.retry'),
                onPress: refetchLibrary,
              },
            ]}
          />
        ) : categories.length ? (
          <TabView
            animationEnabled={!reduceAppAnimations}
            commonOptions={{
              label: renderLabel,
            }}
            lazy
            navigationState={navigationState}
            renderTabBar={renderTabBar}
            renderScene={renderScene}
            onIndexChange={setIndex}
            initialLayout={{ width: layout.width }}
          />
        ) : (
          <EmptyView
            theme={theme}
            icon="Σ(ಠ_ಠ)"
            description={getString('libraryScreen.emptyCategory')}
            actions={[
              {
                iconName: 'compass-outline',
                title: getString('browse'),
                onPress: () => navigation.navigate('Browse'),
              },
            ]}
          />
        )}
      </SelectionContext.Provider>

      {useLibraryFAB &&
      !isHistoryLoading &&
      history &&
      history.length !== 0 &&
      !error ? (
        <FAB
          style={[
            styles.fab,
            { backgroundColor: theme.primary, marginEnd: rightInset + 16 },
          ]}
          color={theme.onPrimary}
          uppercase={false}
          label={getString('common.resume')}
          icon="play"
          onPress={handleFABPress}
        />
      ) : null}
      <Dialog.Root
        visible={confirmRemoval && hasSelection}
        onDismiss={closeRemovalConfirmation}
      >
        <Dialog.Header>
          <Dialog.Title>
            {getString('libraryScreen.removeSelectedTitle')}
          </Dialog.Title>
        </Dialog.Header>
        <Dialog.Content>
          <Text style={{ color: theme.onSurfaceVariant, marginBottom: 8 }}>
            {getString('libraryScreen.removeSelectedMessage', {
              count: selectedNovelIds.length,
            })}
          </Text>
          <Text style={{ color: theme.onSurfaceVariant, marginBottom: 8 }}>
            {getString('libraryScreen.removePurgeHint')}
          </Text>
          <Checkbox
            label={getString('libraryScreen.removePurgeData')}
            status={purgeData}
            onPress={() => setPurgeData(value => !value)}
            theme={theme}
          />
          <Checkbox
            label={getString('libraryScreen.removePurgeTranslations')}
            status={purgeTranslations}
            onPress={() => setPurgeTranslations(value => !value)}
            theme={theme}
          />
          <Checkbox
            label={getString('libraryScreen.removePurgeAudiobooks')}
            status={purgeAudiobooks}
            onPress={() => setPurgeAudiobooks(value => !value)}
            theme={theme}
          />
          <View style={styles.dialogActions}>
            <Button
              mode="text"
              title={getString('common.cancel')}
              onPress={closeRemovalConfirmation}
            />
            <Button
              mode="contained"
              title={getString('common.remove')}
              onPress={() => void deleteSelected()}
            />
          </View>
        </Dialog.Content>
      </Dialog.Root>
      <Dialog.Root
        visible={ephemeralOpening}
        onDismiss={() => {
          ephemeralCancelledRef.current = true;
          setEphemeralOpening(false);
        }}
      >
        <Dialog.Header>
          <Dialog.Title>{getString('localImport.openingTitle')}</Dialog.Title>
        </Dialog.Header>
        <Dialog.Content>
          <Text style={{ color: theme.onSurfaceVariant, marginBottom: 8 }}>
            {ephemeralMeta.name}
          </Text>
          {ephemeralMeta.progressText ? (
            <Text style={{ color: theme.onSurfaceVariant, marginBottom: 8 }}>
              {ephemeralMeta.progressText}
            </Text>
          ) : null}
          <Text style={{ color: theme.onSurfaceVariant, marginBottom: 8 }}>
            {`${Math.round((ephemeralMeta.progress ?? 0) * 100)}%`}
          </Text>
          <View style={styles.dialogActions}>
            <Button
              mode="text"
              title={getString('common.cancel')}
              onPress={() => {
                ephemeralCancelledRef.current = true;
                setEphemeralOpening(false);
              }}
            />
          </View>
        </Dialog.Content>
      </Dialog.Root>
      <SetCategoryModal
        novelIds={selectedNovelIds}
        closeModal={closeSetCategoryModal}
        onEditCategories={handleEditCategories}
        visible={setCategoryModalVisible}
        onSuccess={handleCategorySuccess}
      />
      <LibraryBottomSheet
        bottomSheetRef={bottomSheetRef}
        style={bottomSheetStyle}
      />
      <DuplicateNovelsDialog
        groups={duplicateGroups}
        visible={showDuplicates}
        onDismiss={() => setShowDuplicates(false)}
        onKeepMostAdvanced={handleKeepMostAdvanced}
      />
      <Portal>
        <Actionbar
          viewStyle={actionbarViewStyle}
          active={hasSelection}
          actions={actionbarActions}
        />
      </Portal>
    </SafeAreaView>
  );
};

export default React.memo(LibraryScreen);

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    dialogActions: {
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'flex-end',
      marginTop: 16,
    },
    badgeCtn: {
      borderRadius: 50,
      marginStart: 4,
      paddingHorizontal: 6,
      paddingVertical: 2,
      position: 'relative',
    },
    badgetText: {
      fontSize: 12,
    },
    duplicatesBanner: {
      alignItems: 'center',
      borderRadius: 999,
      flexDirection: 'row',
      gap: 8,
      marginHorizontal: 16,
      marginTop: 8,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    duplicatesText: {
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
    },
    fab: {
      bottom: 0,
      margin: 16,
      position: 'absolute',
      end: 0,
    },
    fontWeight500: {
      fontWeight: 500,
    },
    globalSearchBtn: {
      margin: 16,
    },
    tabBar: {
      borderBottomWidth: 1,
      elevation: 0,
    },
    tabBarIndicator: {
      backgroundColor: theme.primary,
      height: 3,
    },
    tabStyle: {
      minWidth: 100,
      width: 'auto',
    },
  });
}
