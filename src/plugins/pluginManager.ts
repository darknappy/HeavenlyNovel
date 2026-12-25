import { gcm } from '@noble/ciphers/aes.js';
import { utf8ToBytes, bytesToUtf8 } from '@noble/ciphers/utils.js';
import dayjs from 'dayjs';
import { load } from 'cheerio';
import { Parser } from 'htmlparser2';
import reverse from 'lodash-es/reverse';
import uniqBy from 'lodash-es/uniqBy';
import { encode, decode } from 'urlencode';

import { getEnabledRepositoriesFromDb } from '@database/queries/RepositoryQueries';
import { recordDataUsage, estimateTextBytes } from '@services/dataUsage';
import { getUserAgent } from '@hooks/persisted/useUserAgent';
import { newer } from '@utils/compareVersion';
import NativeFile from '@modules/native-file';
import { LEGACY_PLUGIN_STORAGE, PLUGIN_STORAGE } from '@utils/Storages';
import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';
import { INSTALLED_PLUGINS_KEY } from './constants';
import { bundledPlugins, type BundledPlugin } from './bundled';

import {
  store,
  Storage,
  LocalStorage,
  SessionStorage,
} from './helpers/storage';
import { NovelStatus, Plugin, PluginItem } from './types';
import { defaultCover } from './helpers/constants';
import { downloadFile, fetchApi, fetchProto, fetchText } from './helpers/fetch';
import {
  fetchViaWebviewForSite,
  HiddenWebviewFetchOptions,
} from './helpers/hiddenWebview';
import {
  isNovaChallenge,
  isNovaSite,
  tryFetchChallengeViaWebview,
  tryFetchNovaSearchViaWebview,
} from './helpers/challengeFallback';
import { FilterOption, FilterTypes } from './types/filterTypes';
import { isUrlAbsolute } from './helpers/isAbsoluteUrl';
import {
  PluginError,
  assertNoChallenge,
  checkResponse,
  createPluginError,
  httpError,
  isChallengeHtml,
  isPluginError,
} from './helpers/pluginError';

const packages: Record<string, any> = {
  'htmlparser2': { Parser },
  'cheerio': { load },
  'dayjs': dayjs,
  'urlencode': { encode, decode },
  '@libs/novelStatus': { NovelStatus },
  '@libs/pluginError': {
    PluginError,
    createPluginError,
    httpError,
    checkResponse,
    isChallengeHtml,
    assertNoChallenge,
    isPluginError,
  },
  '@libs/fetch': { fetchApi, fetchText, fetchProto },
  '@libs/isAbsoluteUrl': { isUrlAbsolute },
  '@libs/filterInputs': { FilterTypes },
  '@libs/defaultCover': { defaultCover },
  '@libs/aes': { gcm },
  '@libs/utils': { utf8ToBytes, bytesToUtf8 },
};

const initPlugin = (pluginId: string, rawCode: string) => {
  try {
    const fetchWithChallengeFallback = async (
      url: string,
      init?: Parameters<typeof fetchApi>[1],
    ): Promise<Response> => {
      const site = plugins[pluginId]?.site;
      const isNovaSearch =
        init?.method?.toUpperCase() === 'POST' &&
        /\/wp-admin\/admin-ajax\.php/i.test(url);

      const response = await fetchApi(url, init);

      if (!site) {
        return response;
      }

      if (isNovaSearch) {
        const contentType =
          response.headers.get('content-type')?.toLowerCase() ?? '';
        if (!response.ok || !contentType.includes('json')) {
          const fallback = await tryFetchNovaSearchViaWebview(site, init?.body);
          if (fallback) {
            return fallback;
          }
          if (isNovaSite(site)) {
            throw createPluginError(PluginError.Cloudflare, {
              status: response.status || 403,
              message:
                'NOVA está verificando el navegador. Espera unos segundos y vuelve a intentarlo.',
              url,
            });
          }
        }
        return response;
      }

      if (response.status === 403 || response.status === 503) {
        const fallback = await tryFetchChallengeViaWebview(url, site);
        if (fallback) {
          return fallback;
        }
        if (isNovaSite(site)) {
          throw createPluginError(PluginError.Cloudflare, {
            status: response.status,
            message:
              'NOVA está verificando el navegador. Espera unos segundos y vuelve a intentarlo.',
            url,
          });
        }
      }

      // NOVA sometimes serves the challenge with a 200 status, so peek at the
      // HTML before the plugin parses an empty page.
      if (isNovaSite(site) && response.ok) {
        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.includes('text/html')) {
          const html = await response.clone().text();
          if (
            isNovaChallenge(html) ||
            isChallengeHtml(html, url, response.url)
          ) {
            const fallback = await tryFetchChallengeViaWebview(url, site);
            if (fallback) {
              return fallback;
            }
            throw createPluginError(PluginError.Cloudflare, {
              status: 403,
              message:
                'NOVA está verificando el navegador. Espera unos segundos y vuelve a intentarlo.',
              url,
            });
          }
        }
      }

      return response;
    };

    const _require = (packageName: string) => {
      if (packageName === '@libs/storage') {
        return {
          storage: new Storage(pluginId),
          localStorage: new LocalStorage(pluginId),
          sessionStorage: new SessionStorage(pluginId),
        };
      }
      if (packageName === '@libs/fetch') {
        return {
          fetchApi: fetchWithChallengeFallback,
          fetchText,
          fetchProto,
          fetchViaWebview: (
            url: string,
            options?: HiddenWebviewFetchOptions,
          ) => {
            const site = plugins[pluginId]?.site;
            return fetchViaWebviewForSite(url, site, options);
          },
        };
      }
      return packages[packageName];
    };
    /* eslint no-new-func: "off", curly: "error" */
    const plugin: Plugin = Function(
      'require',
      'module',
      `const exports = module.exports = {};
      ${rawCode};
      return exports.default`,
    )(_require, {});

    if (!plugin.imageRequestInit) {
      plugin.imageRequestInit = {
        headers: { 'User-Agent': getUserAgent() },
      };
    } else {
      if (!plugin.imageRequestInit.headers) {
        plugin.imageRequestInit.headers = {};
      }

      const hasUserAgent = Object.keys(plugin.imageRequestInit.headers).some(
        header => header.toLowerCase() === 'user-agent',
      );

      if (!hasUserAgent) {
        plugin.imageRequestInit.headers['User-Agent'] = getUserAgent();
      }
    }

    return plugin;
  } catch {
    return undefined;
  }
};

const plugins: Record<string, Plugin | undefined> = {};
export { INSTALLED_PLUGINS_KEY } from './constants';
export const BUNDLED_PLUGIN_VERSIONS_KEY = 'BUNDLED_PLUGIN_VERSIONS';
const PLUGIN_FILES = ['custom.js', 'custom.css', 'index.js'] as const;

const writeBundledPlugin = async (
  bundledPlugin: BundledPlugin,
): Promise<Plugin | undefined> => {
  const pluginDir = `${PLUGIN_STORAGE}/${bundledPlugin.item.id}`;
  await NativeFile.mkdir(pluginDir);
  await NativeFile.writeFile(`${pluginDir}/index.js`, bundledPlugin.code);
  const plugin = initPlugin(bundledPlugin.item.id, bundledPlugin.code);
  if (plugin) {
    plugins[plugin.id] = plugin;
  }
  return plugin;
};

/**
 * Ships Webnovel (Español) inside the APK while leaving the official English
 * `webnovel` source free to keep updating from its repository. The stored
 * version avoids reinstalling the bundled source after the user removes it.
 */
const applyBundledPlugins = async (
  installedPlugins: PluginItem[],
): Promise<{ plugins: PluginItem[]; changed: boolean }> => {
  const appliedVersions =
    getMMKVObject<Record<string, string>>(BUNDLED_PLUGIN_VERSIONS_KEY) ?? {};
  const nextVersions = { ...appliedVersions };
  const nextInstalledPlugins = [...installedPlugins];
  let installedChanged = false;

  for (const bundledPlugin of bundledPlugins) {
    const { item: pluginItem } = bundledPlugin;
    const appliedVersion = appliedVersions[pluginItem.id];
    if (appliedVersion && !newer(pluginItem.version, appliedVersion)) {
      continue;
    }

    try {
      await writeBundledPlugin(bundledPlugin);
      const existingIndex = nextInstalledPlugins.findIndex(
        installedPlugin => installedPlugin.id === pluginItem.id,
      );
      if (existingIndex === -1) {
        nextInstalledPlugins.push(pluginItem);
      } else {
        nextInstalledPlugins[existingIndex] = {
          ...nextInstalledPlugins[existingIndex],
          ...pluginItem,
        };
      }
      nextVersions[pluginItem.id] = pluginItem.version;
      installedChanged = true;
    } catch {
      // Retry on the next launch if plugin storage is unavailable.
    }
  }

  if (JSON.stringify(nextVersions) !== JSON.stringify(appliedVersions)) {
    setMMKVObject(BUNDLED_PLUGIN_VERSIONS_KEY, nextVersions);
  }

  return { plugins: nextInstalledPlugins, changed: installedChanged };
};

// v2.1.0 stored plugin bundles in getExternalFilesDir(), which can be unavailable
// on some Android devices and leave installed plugin metadata without its bundle.
// Copy legacy bundles into reliable internal storage, retaining the originals so
// an interrupted migration can be retried safely on the next launch.
const migrateLegacyPluginFiles = async (pluginId: string) => {
  if (LEGACY_PLUGIN_STORAGE === PLUGIN_STORAGE) {
    return;
  }

  const legacyIndexPath = `${LEGACY_PLUGIN_STORAGE}/${pluginId}/index.js`;
  const pluginIndexPath = `${PLUGIN_STORAGE}/${pluginId}/index.js`;
  if (
    (await NativeFile.exists(pluginIndexPath)) ||
    !(await NativeFile.exists(legacyIndexPath))
  ) {
    return;
  }

  const pluginDir = `${PLUGIN_STORAGE}/${pluginId}`;
  await NativeFile.mkdir(pluginDir);
  for (const filename of PLUGIN_FILES) {
    const legacyPath = `${LEGACY_PLUGIN_STORAGE}/${pluginId}/${filename}`;
    if (await NativeFile.exists(legacyPath)) {
      const destinationPath = `${pluginDir}/${filename}`;
      await NativeFile.writeFile(
        destinationPath,
        await NativeFile.readFile(legacyPath),
      );
    }
  }
};

const installPlugin = async (
  _plugin: PluginItem,
): Promise<Plugin | undefined> => {
  const rawCode = await fetch(_plugin.url, {
    headers: { 'pragma': 'no-cache', 'cache-control': 'no-cache' },
  }).then(res => res.text());
  const plugin = initPlugin(_plugin.id, rawCode);
  if (!plugin) {
    return undefined;
  }
  let currentPlugin = plugins[plugin.id];
  if (!currentPlugin || newer(plugin.version, currentPlugin.version)) {
    // save plugin code;
    const pluginDir = `${PLUGIN_STORAGE}/${plugin.id}`;
    await NativeFile.mkdir(pluginDir);
    const pluginPath = pluginDir + '/index.js';
    const customJSPath = pluginDir + '/custom.js';
    const customCSSPath = pluginDir + '/custom.css';
    if (_plugin.customJS) {
      await downloadFile(_plugin.customJS, customJSPath);
    } else if (await NativeFile.exists(customJSPath)) {
      await NativeFile.unlink(customJSPath);
    }
    if (_plugin.customCSS) {
      await downloadFile(_plugin.customCSS, customCSSPath);
    } else if (await NativeFile.exists(customCSSPath)) {
      await NativeFile.unlink(customCSSPath);
    }
    await NativeFile.writeFile(pluginPath, rawCode);
    plugins[plugin.id] = plugin;
    currentPlugin = plugin;
  }
  return currentPlugin;
};

const uninstallPlugin = async (_plugin: PluginItem) => {
  plugins[_plugin.id] = undefined;
  store.getAllKeys().forEach(key => {
    if (key.startsWith(_plugin.id)) {
      store.remove(key);
    }
  });
  const pluginFilePath = `${PLUGIN_STORAGE}/${_plugin.id}/index.js`;
  if (await NativeFile.exists(pluginFilePath)) {
    await NativeFile.unlink(pluginFilePath);
  }
};

const updatePlugin = async (plugin: PluginItem) => {
  return installPlugin(plugin);
};

export const REPOSITORY_CACHE_KEY = 'PLUGIN_REPOSITORY_CACHE';

type RepositoryCache = Record<string, PluginItem[]>;

export interface FetchPluginsResult {
  plugins: PluginItem[];
  /** URLs of enabled repositories that could not be fetched. */
  failedRepositories: string[];
  /** False when a failed repository had no cached listing to fall back on. */
  complete: boolean;
}

const fetchRepository = async (
  url: string,
): Promise<{ plugins: PluginItem[]; latencyMs: number }> => {
  const startedAt = Date.now();
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`${url} responded with ${res.status}`);
  }
  let data: unknown;
  if (typeof res.text === 'function') {
    const text = await res.text();
    recordDataUsage('plugins', estimateTextBytes(text));
    data = JSON.parse(text) as unknown;
  } else {
    data = await res.json();
    recordDataUsage('plugins', estimateTextBytes(JSON.stringify(data)));
  }
  if (!Array.isArray(data)) {
    throw new Error(`${url} did not return a plugin list`);
  }
  return { plugins: data as PluginItem[], latencyMs: Date.now() - startedAt };
};

export const REPOSITORY_HEALTH_KEY = 'PLUGIN_REPOSITORY_HEALTH';

export interface RepositoryHealth {
  lastOkAt?: number;
  lastFailAt?: number;
  lastLatencyMs?: number;
  consecutiveFailures: number;
}

/** Last known health per repository URL (from the latest refresh). */
export const getRepositoryHealth = (): Record<string, RepositoryHealth> => {
  try {
    return (
      getMMKVObject<Record<string, RepositoryHealth>>(REPOSITORY_HEALTH_KEY) ??
      {}
    );
  } catch {
    return {};
  }
};

/**
 * Fetches every enabled repository. A repository that can't be reached
 * (offline, GitHub outage) falls back to its last successful listing, so
 * callers decide whether and how to surface the failure.
 */
const fetchPlugins = async (): Promise<FetchPluginsResult> => {
  const allRepositories = await getEnabledRepositoriesFromDb();
  const previousCache =
    getMMKVObject<RepositoryCache>(REPOSITORY_CACHE_KEY) ?? {};
  const nextCache: RepositoryCache = {};
  const allPlugins: PluginItem[] = [];
  const failedRepositories: string[] = [];
  let complete = true;

  const results = await Promise.allSettled(
    allRepositories.map(({ url }) => fetchRepository(url)),
  );

  results.forEach((result, index) => {
    const { url } = allRepositories[index];
    if (result.status === 'fulfilled') {
      nextCache[url] = result.value.plugins;
      allPlugins.push(...result.value.plugins);
      return;
    }

    failedRepositories.push(url);
    const cached = previousCache[url];
    if (cached) {
      nextCache[url] = cached;
      allPlugins.push(...cached);
    } else {
      complete = false;
    }
  });

  // Only enabled repositories are kept, so disabled ones drop out of the cache.
  setMMKVObject(REPOSITORY_CACHE_KEY, nextCache);

  try {
    const health = getRepositoryHealth();
    const now = Date.now();
    results.forEach((result, index) => {
      const { url } = allRepositories[index];
      const previous = health[url];
      health[url] =
        result.status === 'fulfilled'
          ? {
              lastOkAt: now,
              lastFailAt: previous?.lastFailAt,
              lastLatencyMs: result.value.latencyMs,
              consecutiveFailures: 0,
            }
          : {
              lastOkAt: previous?.lastOkAt,
              lastFailAt: now,
              lastLatencyMs: previous?.lastLatencyMs,
              consecutiveFailures: (previous?.consecutiveFailures ?? 0) + 1,
            };
    });
    setMMKVObject(REPOSITORY_HEALTH_KEY, health);
  } catch {
    // Health is diagnostic only.
  }

  return {
    plugins: uniqBy(reverse(allPlugins), 'id'),
    failedRepositories,
    complete,
  };
};

const getPlugin = (pluginId: string) => {
  if (pluginId === LOCAL_PLUGIN_ID) {
    return undefined;
  }

  return plugins[pluginId];
};

const loadPlugin = async (pluginId: string) => {
  if (pluginId === LOCAL_PLUGIN_ID) {
    return undefined;
  }
  if (plugins[pluginId]) {
    return plugins[pluginId];
  }

  const filePath = `${PLUGIN_STORAGE}/${pluginId}/index.js`;
  try {
    const code = await NativeFile.readFile(filePath);
    const plugin = initPlugin(pluginId, code);
    plugins[pluginId] = plugin;
    return plugin;
  } catch {
    return undefined;
  }
};

// Returns [] for plugins that don't implement the optional method.
const getFilterSuggestions = async (
  pluginId: string,
  filterKey: string,
  query: string,
): Promise<FilterOption[]> => {
  const plugin = getPlugin(pluginId) ?? (await loadPlugin(pluginId));
  if (typeof plugin?.getFilterSuggestions !== 'function') {
    return [];
  }
  return plugin.getFilterSuggestions(filterKey, query);
};

const initializeInstalledPlugins = async () => {
  const installedPlugins =
    getMMKVObject<PluginItem[]>(INSTALLED_PLUGINS_KEY) || [];
  const { plugins: pluginsToLoad, changed } = await applyBundledPlugins(
    installedPlugins,
  );
  if (changed) {
    setMMKVObject(INSTALLED_PLUGINS_KEY, pluginsToLoad);
  }

  await Promise.allSettled(
    pluginsToLoad.map(async plugin => {
      try {
        await migrateLegacyPluginFiles(plugin.id);
      } catch {
        // A failed migration can still be recovered from the repository below.
      }

      const installedPlugin = await loadPlugin(plugin.id);
      if (!installedPlugin) {
        const bundledPlugin = bundledPlugins.find(
          bundled => bundled.item.id === plugin.id,
        );
        if (bundledPlugin) {
          try {
            await writeBundledPlugin(bundledPlugin);
          } catch {
            // The bundled plugin is retried on the next launch.
          }
          return;
        }
        await installPlugin(plugin);
      }
    }),
  );
};

const reloadInstalledPlugins = async (): Promise<string[]> => {
  const installedPlugins =
    getMMKVObject<PluginItem[]>(INSTALLED_PLUGINS_KEY) || [];

  Object.keys(plugins).forEach(pluginId => {
    plugins[pluginId] = undefined;
  });

  const results = await Promise.all(
    installedPlugins.map(async plugin => ({
      plugin,
      source: await loadPlugin(plugin.id),
    })),
  );
  const restoredPlugins = results
    .filter(result => result.source)
    .map(result => result.plugin);

  setMMKVObject(INSTALLED_PLUGINS_KEY, restoredPlugins);

  return results
    .filter(result => !result.source)
    .map(result => result.plugin.id);
};

const LOCAL_PLUGIN_ID = 'local';

/**
 * Compares the installed plugins against the enabled repositories and returns
 * the ones whose remote version is newer, so callers can surface an update
 * prompt without re-downloading everything.
 */
const checkPluginUpdates = async (): Promise<PluginItem[]> => {
  const { plugins: remote } = await fetchPlugins();
  const installed = getMMKVObject<PluginItem[]>(INSTALLED_PLUGINS_KEY) || [];
  const remoteById = new Map(remote.map(plugin => [plugin.id, plugin]));
  return installed.filter(plugin => {
    const candidate = remoteById.get(plugin.id);
    if (!candidate) {
      return false;
    }
    return newer(candidate.version, plugin.version);
  });
};

export {
  getPlugin,
  loadPlugin,
  initializeInstalledPlugins,
  reloadInstalledPlugins,
  installPlugin,
  uninstallPlugin,
  updatePlugin,
  fetchPlugins,
  getFilterSuggestions,
  checkPluginUpdates,
  LOCAL_PLUGIN_ID,
};
