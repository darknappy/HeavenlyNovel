import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TextInput } from 'react-native-paper';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';
import { useNavigation } from '@react-navigation/native';

import { NovelCoverImage, SafeAreaView, SwitchItem } from '@components';
import { useTheme } from '@hooks/persisted';
import { useLibraryActions } from '@components/Context/LibraryContext';
import { getString, localization } from '@i18n/translations';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import {
  buildOpdsSearchUrl,
  discoverOpdsServers,
  downloadEntry,
  extractUrlSuffix,
  fetchFeed,
  getOpdsRemoteSize,
  getOpdsSettings,
  pickOpdsDownload,
  resolveOpdsUrl,
  saveOpdsSettings,
  type DiscoveredServer,
  type OpdsDownloadLink,
  type OpdsEntry,
  type OpdsFeed,
  type OpdsSettings,
} from '@services/opds';
import { importEpub } from '@services/epub/import';
import { importPdf } from '@services/pdf/import';
import { classifyOpdsDownload } from '@services/opds/parse';
import {
  extractKavitaBookLink,
  parseKavitaServerUrl,
  saveKavitaBookLink,
} from '@services/sync/kavita';
import { pullKavitaRatingForNovel } from '@services/sync/bookSync';
import {
  KOSYNC_DEFAULT_SERVER,
  getKosyncSettings,
  kosyncUserKeyForPassword,
  registerKosyncUser,
  saveKosyncSettings,
} from '@services/sync/kosync';

const LARGE_DOWNLOAD_BYTES = 5 * 1024 * 1024;

/** Web UI root for a Kavita OPDS URL, or undefined for other catalogs. */
const kavitaWebUrlFor = (serverUrl: string): string | undefined => {
  const ref = parseKavitaServerUrl(serverUrl);
  return ref ? `${ref.apiBase.replace(/\/api$/, '')}/` : undefined;
};

const formatSize = (bytes: number): string =>
  `${(bytes / 1048576).toLocaleString(localization, {
    maximumFractionDigits: 1,
  })} MB`;

/** One-line metadata summary (series · language · ★ rating · year). */
const metaLineParts = (item: OpdsEntry): string[] => {
  const parts: string[] = [];
  if (item.series) {
    parts.push(
      item.series.position
        ? `${item.series.name} #${item.series.position}`
        : item.series.name,
    );
  }
  if (item.language) {
    parts.push(item.language);
  }
  if (item.rating) {
    const value = item.rating.value.toLocaleString(localization, {
      maximumFractionDigits: 1,
    });
    parts.push(
      item.rating.count ? `★ ${value} (${item.rating.count})` : `★ ${value}`,
    );
  }
  const year = item.published?.match(/^\d{4}/)?.[0];
  if (year) {
    parts.push(year);
  }
  return parts;
};

type PendingDownload = {
  entry: OpdsEntry;
  download: OpdsDownloadLink;
  size: number | null;
};

const OpdsScreen = () => {
  const theme = useTheme();
  const navigation = useNavigation();
  const { refetchLibrary } = useLibraryActions();

  const [view, setView] = useState<'settings' | 'catalog'>(() =>
    getOpdsSettings() ? 'catalog' : 'settings',
  );
  const [serverUrl, setServerUrl] = useState(
    () => getOpdsSettings()?.serverUrl ?? '',
  );
  const [username, setUsername] = useState(
    () => getOpdsSettings()?.username ?? '',
  );
  const [password, setPassword] = useState(
    () => getOpdsSettings()?.password ?? '',
  );
  const [syncProgress, setSyncProgress] = useState(
    () => getOpdsSettings()?.syncProgress ?? true,
  );
  const [kosyncServerUrl, setKosyncServerUrl] = useState(
    () => getKosyncSettings()?.serverUrl ?? KOSYNC_DEFAULT_SERVER,
  );
  const [kosyncUsername, setKosyncUsername] = useState(
    () => getKosyncSettings()?.username ?? '',
  );
  const [kosyncPassword, setKosyncPassword] = useState('');
  const [kosyncEnabled, setKosyncEnabled] = useState(
    () => getKosyncSettings()?.enabled ?? false,
  );
  const [feed, setFeed] = useState<OpdsFeed | null>(null);
  const [feedUrl, setFeedUrl] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingDownload | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredServer[]>([]);
  const settingsRef = useRef<OpdsSettings | undefined>(getOpdsSettings());
  const lastAttemptedUrlRef = useRef('');

  const kavitaWebUrl = kavitaWebUrlFor(
    serverUrl || settingsRef.current?.serverUrl || '',
  );
  const openKavitaWeb = useCallback(() => {
    if (kavitaWebUrl) {
      navigation.navigate('WebviewScreen', {
        name: 'Kavita',
        url: kavitaWebUrl,
        pluginId: 'local',
      });
    }
  }, [kavitaWebUrl, navigation]);

  const loadFeed = useCallback(async (url: string, pushHistory = true) => {
    lastAttemptedUrlRef.current = url;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchFeed(url, settingsRef.current);
      setFeed(result);
      setFeedUrl(url);
      if (pushHistory) {
        setHistory(current => [...current, url]);
      }
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const saved = getOpdsSettings();
    if (saved) {
      void loadFeed(saved.serverUrl, false);
    }
    // Only on mount: later loads are user-driven.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDiscover = useCallback(async () => {
    setDiscovering(true);
    try {
      const suffix = extractUrlSuffix(
        serverUrl || settingsRef.current?.serverUrl || '',
      );
      const servers = await discoverOpdsServers({ suffix });
      setDiscovered(servers);
      if (!servers.length) {
        showToast(getString('opds.discoverNone'));
      }
    } finally {
      setDiscovering(false);
    }
  }, [serverUrl]);

  const handleSaveAndConnect = useCallback(async () => {
    let saved: OpdsSettings;
    try {
      saved = saveOpdsSettings({
        serverUrl,
        username: username || undefined,
        password: password || undefined,
        syncProgress,
      });
    } catch {
      showToast(getString('opds.invalidUrl'));
      return;
    }
    saveKosyncSettings({
      serverUrl: kosyncServerUrl || KOSYNC_DEFAULT_SERVER,
      username: kosyncUsername || undefined,
      userKey: kosyncPassword
        ? kosyncUserKeyForPassword(kosyncPassword)
        : getKosyncSettings()?.userKey,
      enabled: kosyncEnabled,
    });
    settingsRef.current = saved;
    setServerUrl(saved.serverUrl);
    setView('catalog');
    setHistory([]);
    await loadFeed(saved.serverUrl, false);
  }, [
    loadFeed,
    password,
    serverUrl,
    username,
    syncProgress,
    kosyncServerUrl,
    kosyncUsername,
    kosyncPassword,
    kosyncEnabled,
  ]);

  const handleRegisterKosync = useCallback(async () => {
    if (!kosyncUsername.trim() || !kosyncPassword) {
      showToast(getString('opds.kosyncNeedAccount'));
      return;
    }
    const ok = await registerKosyncUser(
      kosyncServerUrl || KOSYNC_DEFAULT_SERVER,
      kosyncUsername.trim(),
      kosyncPassword,
    ).catch(() => false);
    showToast(
      getString(ok ? 'opds.kosyncRegistered' : 'opds.kosyncRegisterFailed'),
    );
    if (ok) {
      setKosyncEnabled(true);
    }
  }, [kosyncPassword, kosyncServerUrl, kosyncUsername]);

  const handleBack = useCallback(() => {
    if (view === 'catalog' && history.length > 1) {
      const previous = history[history.length - 2];
      setHistory(current => current.slice(0, -1));
      void loadFeed(previous, false);
      return;
    }
    navigation.goBack();
  }, [history, loadFeed, navigation, view]);

  const doDownload = useCallback(
    async (entry: OpdsEntry, download: OpdsDownloadLink) => {
      setDownloadingId(entry.id);
      try {
        const file = await downloadEntry(entry, download, settingsRef.current);
        const noop = () => undefined;
        const novelId =
          classifyOpdsDownload(download) === 'pdf'
            ? await importPdf({ uri: file.uri, filename: file.filename }, noop)
            : await importEpub(
                { uri: file.uri, filename: file.filename },
                noop,
              );
        if (novelId) {
          const link = extractKavitaBookLink(
            entry,
            download,
            settingsRef.current?.serverUrl ?? '',
          );
          if (link) {
            saveKavitaBookLink(novelId, link);
            void pullKavitaRatingForNovel(novelId);
          }
        }
        showToast(getString('opds.imported'));
        void refetchLibrary();
      } catch (error) {
        showToast(
          `${getString('opds.downloadFailed')}: ${getErrorMessage(error)}`,
        );
      } finally {
        setDownloadingId(null);
        setPending(null);
      }
    },
    [refetchLibrary],
  );

  const handleDownloadPress = useCallback(
    async (entry: OpdsEntry) => {
      const download = pickOpdsDownload(entry);
      if (!download) {
        showToast(getString('opds.downloadFailed'));
        return;
      }
      setDownloadingId(`check-${entry.id}`);
      try {
        const size = await getOpdsRemoteSize(
          resolveOpdsUrl(download.href, feedUrl),
          settingsRef.current,
        );
        if (size !== null && size > LARGE_DOWNLOAD_BYTES) {
          setPending({ entry, download, size });
          return;
        }
        await doDownload(entry, download);
      } finally {
        setDownloadingId(current =>
          current === `check-${entry.id}` ? null : current,
        );
      }
    },
    [doDownload, feedUrl],
  );

  const handleSearch = useCallback(async () => {
    if (!feed?.searchUrl || !searchText.trim()) {
      return;
    }
    const url = buildOpdsSearchUrl(feed.searchUrl, searchText);
    await loadFeed(url);
  }, [feed, loadFeed, searchText]);

  const renderEntry = ({ item }: { item: OpdsEntry }) => {
    const download = pickOpdsDownload(item);
    const isPending = pending?.entry.id === item.id;
    const busy =
      downloadingId === item.id || downloadingId === `check-${item.id}`;
    const navUrl =
      item.navigationUrl && !download ? item.navigationUrl : undefined;
    return (
      <Pressable
        onPress={navUrl ? () => void loadFeed(navUrl) : undefined}
        accessibilityRole={navUrl ? 'button' : undefined}
        accessibilityLabel={navUrl ? item.title : undefined}
        style={styles.entryRow}
      >
        <NovelCoverImage
          uri={item.coverUrl ?? item.thumbnailUrl}
          theme={theme}
          iconSize={20}
          style={styles.entryCover}
        />
        <View style={styles.entryText}>
          <Text
            style={[styles.entryTitle, { color: theme.onSurface }]}
            numberOfLines={2}
          >
            {item.title}
          </Text>
          {item.authors.length ? (
            <Text
              style={[styles.entrySub, { color: theme.onSurfaceVariant }]}
              numberOfLines={1}
            >
              {item.authors.join(', ')}
            </Text>
          ) : null}
          {item.summary ? (
            <Text
              style={[styles.entrySub, { color: theme.onSurfaceVariant }]}
              numberOfLines={2}
            >
              {item.summary}
            </Text>
          ) : null}
          {metaLineParts(item).length ? (
            <Text
              style={[styles.entryMeta, { color: theme.onSurfaceVariant }]}
              numberOfLines={1}
            >
              {metaLineParts(item).join(' · ')}
            </Text>
          ) : null}
          {item.categories.length ? (
            <View style={styles.chipRow}>
              {item.categories.slice(0, 3).map(category => (
                <View
                  key={category}
                  style={[
                    styles.chip,
                    { backgroundColor: theme.surfaceVariant },
                  ]}
                >
                  <Text
                    style={[styles.chipText, { color: theme.onSurfaceVariant }]}
                    numberOfLines={1}
                  >
                    {category}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {isPending ? (
            <View style={styles.pendingBox}>
              <Text
                style={[styles.entrySub, { color: theme.onSurfaceVariant }]}
              >
                {getString('opds.largeDownloadConfirm')}
                {' · '}
                {pending.size !== null
                  ? getString('opds.downloadSize', {
                      size: formatSize(pending.size),
                    })
                  : getString('opds.sizeUnknown')}
              </Text>
              {metaLineParts(item).length ? (
                <Text
                  style={[styles.entryMeta, { color: theme.onSurfaceVariant }]}
                  numberOfLines={2}
                >
                  {metaLineParts(item).join(' · ')}
                  {item.categories.length
                    ? ` · ${item.categories.slice(0, 3).join(', ')}`
                    : ''}
                </Text>
              ) : null}
              <View style={styles.pendingActions}>
                <Pressable
                  disabled={downloadingId === item.id}
                  accessibilityRole="button"
                  accessibilityLabel={getString('opds.confirmDownload')}
                  onPress={() =>
                    void doDownload(pending.entry, pending.download)
                  }
                  style={[
                    styles.downloadButton,
                    { backgroundColor: theme.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.downloadButtonText,
                      { color: theme.onPrimary },
                    ]}
                  >
                    {getString('opds.confirmDownload')}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={downloadingId === item.id}
                  accessibilityRole="button"
                  accessibilityLabel={getString('dictionary.close')}
                  onPress={() => setPending(null)}
                  style={styles.cancelButton}
                >
                  <Text
                    style={[
                      styles.cancelButtonText,
                      { color: theme.onSurfaceVariant },
                    ]}
                  >
                    {getString('dictionary.close')}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : download ? (
            <Pressable
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={getString('opds.download')}
              onPress={() => void handleDownloadPress(item)}
              style={[
                styles.downloadButton,
                { backgroundColor: theme.primary },
              ]}
            >
              <MaterialCommunityIcons
                name="cloud-download-outline"
                size={18}
                color={theme.onPrimary}
              />
              <Text
                style={[styles.downloadButtonText, { color: theme.onPrimary }]}
              >
                {busy
                  ? getString('opds.downloading')
                  : getString('opds.download')}
              </Text>
            </Pressable>
          ) : item.navigationUrl ? (
            <Text style={[styles.entrySub, { color: theme.primary }]}>
              {getString('opds.title')} →
            </Text>
          ) : null}
        </View>
        {navUrl ? (
          <View style={styles.entryChevron}>
            <MaterialCommunityIcons
              name="chevron-right"
              size={24}
              color={theme.outline}
            />
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <SafeAreaView excludeBottom>
      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel={getString('common.back')}
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={26}
            color={theme.onSurface}
          />
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.onSurface }]}>
          {view === 'catalog' && feed?.title
            ? feed.title
            : getString('opds.title')}
        </Text>
        {view === 'catalog' ? (
          <>
            {kavitaWebUrl ? (
              <Pressable
                onPress={openKavitaWeb}
                style={styles.headerButton}
                accessibilityRole="button"
                accessibilityLabel={getString('opds.openKavitaWeb')}
              >
                <MaterialCommunityIcons
                  name="web"
                  size={24}
                  color={theme.onSurface}
                />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setView('settings')}
              style={styles.headerButton}
              accessibilityRole="button"
              accessibilityLabel={getString('opds.useDifferentServer')}
            >
              <MaterialCommunityIcons
                name="cog-outline"
                size={24}
                color={theme.onSurface}
              />
            </Pressable>
          </>
        ) : (
          <View style={styles.headerButton} />
        )}
      </View>

      {view === 'settings' ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.settingsForm}
        >
          <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
            {getString('opds.serverHint')}
          </Text>
          <TextInput
            mode="outlined"
            label={getString('opds.serverUrl')}
            placeholder={getString('opds.serverUrlPlaceholder')}
            value={serverUrl}
            onChangeText={setServerUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.input}
            theme={{ colors: { background: theme.surface } }}
          />
          <Pressable
            disabled={discovering}
            onPress={() => void handleDiscover()}
            accessibilityRole="button"
            style={[
              styles.discoverButton,
              { borderColor: theme.outlineVariant },
            ]}
          >
            <MaterialCommunityIcons
              name="magnify"
              size={18}
              color={theme.primary}
            />
            <Text style={[styles.discoverButtonText, { color: theme.primary }]}>
              {discovering
                ? getString('opds.discovering')
                : getString('opds.discoverServer')}
            </Text>
            {discovering ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : null}
          </Pressable>
          {discovered.map(server => (
            <Pressable
              key={server.url}
              onPress={() => setServerUrl(server.url)}
              accessibilityRole="button"
              style={[
                styles.discoveredRow,
                { backgroundColor: theme.surfaceVariant },
              ]}
            >
              <MaterialCommunityIcons
                name="server-network-outline"
                size={20}
                color={theme.primary}
              />
              <Text
                style={[styles.discoveredUrl, { color: theme.onSurface }]}
                numberOfLines={1}
              >
                {server.url}
              </Text>
            </Pressable>
          ))}
          {kavitaWebUrl ? (
            <Pressable
              onPress={openKavitaWeb}
              accessibilityRole="button"
              style={[
                styles.discoverButton,
                { borderColor: theme.outlineVariant },
              ]}
            >
              <MaterialCommunityIcons
                name="web"
                size={18}
                color={theme.primary}
              />
              <Text
                style={[styles.discoverButtonText, { color: theme.primary }]}
              >
                {getString('opds.openKavitaWeb')}
              </Text>
            </Pressable>
          ) : null}
          <TextInput
            mode="outlined"
            label={getString('opds.username')}
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
            theme={{ colors: { background: theme.surface } }}
          />
          <TextInput
            mode="outlined"
            label={getString('opds.password')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
            theme={{ colors: { background: theme.surface } }}
          />
          <Text
            style={[styles.sectionTitle, { color: theme.onSurfaceVariant }]}
          >
            {getString('opds.syncSection')}
          </Text>
          <SwitchItem
            label={getString('opds.syncWithKavita')}
            value={syncProgress}
            onPress={() => setSyncProgress(value => !value)}
            theme={theme}
            style={styles.input}
          />
          <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
            {getString('opds.kosyncHint')}
          </Text>
          <TextInput
            mode="outlined"
            label={getString('opds.kosyncServerUrl')}
            placeholder={KOSYNC_DEFAULT_SERVER}
            value={kosyncServerUrl}
            onChangeText={setKosyncServerUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.input}
            theme={{ colors: { background: theme.surface } }}
          />
          <TextInput
            mode="outlined"
            label={getString('opds.kosyncUsername')}
            value={kosyncUsername}
            onChangeText={setKosyncUsername}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
            theme={{ colors: { background: theme.surface } }}
          />
          <TextInput
            mode="outlined"
            label={getString('opds.kosyncPassword')}
            value={kosyncPassword}
            onChangeText={setKosyncPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
            theme={{ colors: { background: theme.surface } }}
          />
          <SwitchItem
            label={getString('opds.kosyncEnabled')}
            value={kosyncEnabled}
            onPress={() => setKosyncEnabled(value => !value)}
            theme={theme}
            style={styles.input}
          />
          <Pressable
            onPress={() => void handleRegisterKosync()}
            accessibilityRole="button"
            style={[
              styles.discoverButton,
              { borderColor: theme.outlineVariant },
            ]}
          >
            <Text style={[styles.discoverButtonText, { color: theme.primary }]}>
              {getString('opds.kosyncRegister')}
            </Text>
          </Pressable>
          <Pressable
            disabled={loading}
            onPress={() => void handleSaveAndConnect()}
            accessibilityRole="button"
            style={[styles.connectButton, { backgroundColor: theme.primary }]}
          >
            <Text
              style={[styles.connectButtonText, { color: theme.onPrimary }]}
            >
              {loading
                ? getString('opds.connecting')
                : getString('opds.connect')}
            </Text>
          </Pressable>
          {loadError ? (
            <Text style={[styles.errorText, { color: theme.error }]}>
              {getString('opds.loadFailed', { error: loadError })}
            </Text>
          ) : null}
        </ScrollView>
      ) : (
        <>
          {feed?.searchUrl ? (
            <View style={styles.searchRow}>
              <TextInput
                mode="outlined"
                placeholder={getString('opds.searchPlaceholder')}
                value={searchText}
                onChangeText={setSearchText}
                style={styles.searchInput}
                theme={{ colors: { background: theme.surface } }}
                onSubmitEditing={() => void handleSearch()}
                returnKeyType="search"
              />
              <Pressable
                onPress={() => void handleSearch()}
                style={[
                  styles.searchButton,
                  { backgroundColor: theme.primary },
                ]}
                accessibilityRole="button"
                accessibilityLabel={getString('common.search')}
              >
                <MaterialCommunityIcons
                  name="magnify"
                  size={22}
                  color={theme.onPrimary}
                />
              </Pressable>
            </View>
          ) : null}
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.primary} />
            </View>
          ) : loadError ? (
            <View style={styles.center}>
              <Text style={[styles.errorText, { color: theme.error }]}>
                {getString('opds.loadFailed', { error: loadError })}
              </Text>
              <Pressable
                onPress={() =>
                  void loadFeed(lastAttemptedUrlRef.current || feedUrl, false)
                }
                accessibilityRole="button"
                style={[
                  styles.downloadButton,
                  { backgroundColor: theme.primary, marginTop: 12 },
                ]}
              >
                <Text
                  style={[
                    styles.downloadButtonText,
                    { color: theme.onPrimary },
                  ]}
                >
                  {getString('common.retry')}
                </Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={feed?.entries ?? []}
              keyExtractor={(item, index) =>
                `${item.id || item.title}-${index}`
              }
              renderItem={renderEntry}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <Text style={[styles.help, { color: theme.onSurfaceVariant }]}>
                  {getString('opds.emptyCatalog')}
                </Text>
              }
              ListFooterComponent={
                feed?.nextUrl ? (
                  <Pressable
                    onPress={() => void loadFeed(feed.nextUrl as string)}
                    style={[
                      styles.nextButton,
                      { borderColor: theme.outlineVariant },
                    ]}
                  >
                    <Text
                      style={[
                        styles.cancelButtonText,
                        { color: theme.onSurface },
                      ]}
                    >
                      {getString('opds.nextPage')}
                    </Text>
                  </Pressable>
                ) : undefined
              }
            />
          )}
        </>
      )}
    </SafeAreaView>
  );
};

export default OpdsScreen;

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  headerButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  settingsForm: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  help: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginTop: 8,
    textTransform: 'uppercase',
  },
  input: {
    marginBottom: 12,
  },
  connectButton: {
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  connectButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  discoverButton: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginBottom: 12,
    paddingVertical: 10,
  },
  discoverButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  discoveredRow: {
    alignItems: 'center',
    borderRadius: 12,
    flexDirection: 'row',
    gap: 10,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  discoveredUrl: {
    flex: 1,
    fontSize: 13,
  },
  errorText: {
    fontSize: 13,
    marginTop: 12,
    textAlign: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
  },
  searchButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  entryRow: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 10,
  },
  entryCover: {
    width: 56,
    height: 80,
    borderRadius: 6,
  },
  entryText: {
    flex: 1,
  },
  entryTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  entrySub: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 17,
  },
  entryMeta: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  entryChevron: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 8,
    minHeight: 44,
  },
  downloadButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  cancelButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
    minHeight: 44,
  },
  cancelButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pendingBox: {
    marginTop: 8,
  },
  pendingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nextButton: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 16,
  },
});
