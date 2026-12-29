import * as FileSystem from 'expo-file-system/legacy';
import { and, eq, sql } from 'drizzle-orm';

import { dbManager } from '@database/db';
import { chapterSchema, novelSchema } from '@database/schema';

import { TRANSLATION_CACHE_PREFIX } from '@services/translation/constants';
import { estimateTextBytes } from '@services/dataUsage';
import { MMKVStorage } from '@utils/mmkv/mmkv';
import { NOVEL_STORAGE, PLUGIN_STORAGE } from '@utils/Storages';
import NativeFile from '@modules/native-file';

export type StorageCategoryKey =
  | 'downloadedChapters'
  | 'localBooks'
  | 'plugins'
  | 'ttsCache'
  | 'translations'
  | 'audiobooks';

export interface StorageCategoryUsage {
  key: StorageCategoryKey;
  bytes: number;
  files: number;
}

interface DirSize {
  bytes: number;
  files: number;
}

const sizeOfDirectory = async (path: string): Promise<DirSize> => {
  try {
    const entries = await NativeFile.readDir(path);
    const parts = await Promise.all(
      entries.map(async entry => {
        if (entry.isDirectory) {
          return sizeOfDirectory(entry.path);
        }
        const bytes = await NativeFile.fileSize(entry.path).catch(() => 0);
        return { bytes: bytes || 0, files: 1 };
      }),
    );
    return parts.reduce<DirSize>(
      (total, part) => ({
        bytes: total.bytes + part.bytes,
        files: total.files + part.files,
      }),
      { bytes: 0, files: 0 },
    );
  } catch {
    return { bytes: 0, files: 0 };
  }
};

const sizeOfNovelStorageExcludingLocal = async (): Promise<DirSize> => {
  try {
    const entries = await NativeFile.readDir(NOVEL_STORAGE);
    const pluginDirs = entries.filter(
      entry => entry.isDirectory && entry.name !== 'local',
    );
    const parts = await Promise.all(
      pluginDirs.map(entry => sizeOfDirectory(entry.path)),
    );
    return parts.reduce<DirSize>(
      (total, part) => ({
        bytes: total.bytes + part.bytes,
        files: total.files + part.files,
      }),
      { bytes: 0, files: 0 },
    );
  } catch {
    return { bytes: 0, files: 0 };
  }
};

const translationCacheSize = (): DirSize => {
  let bytes = 0;
  let files = 0;
  try {
    for (const key of MMKVStorage.getAllKeys()) {
      if (key.startsWith(TRANSLATION_CACHE_PREFIX)) {
        bytes += estimateTextBytes(MMKVStorage.getString(key) ?? '');
        files++;
      }
    }
  } catch {
    // MMKV unavailable: report zero rather than failing the whole scan.
  }
  return { bytes, files };
};

export const getTtsCacheDirectory = (): string =>
  `${NativeFile.ExternalCachesDirectoryPath}/tts-cache`;

/** Sizes of every kind of locally stored data, computed on device only. */
export const computeStorageUsage = async (): Promise<
  StorageCategoryUsage[]
> => {
  const audiobookDir = `${FileSystem.documentDirectory ?? ''}audiobooks`;
  const [downloadedChapters, localBooks, plugins, ttsCache, audiobooks] =
    await Promise.all([
      sizeOfNovelStorageExcludingLocal(),
      sizeOfDirectory(`${NOVEL_STORAGE}/local`),
      sizeOfDirectory(PLUGIN_STORAGE),
      sizeOfDirectory(getTtsCacheDirectory()),
      sizeOfDirectory(audiobookDir),
    ]);

  const categories: Record<StorageCategoryKey, DirSize> = {
    downloadedChapters,
    localBooks,
    plugins,
    ttsCache,
    translations: translationCacheSize(),
    audiobooks,
  };

  // The file count must agree with the Downloads screen, which lists
  // downloaded chapters of library novels from the database; orphan
  // folders left by partial purges would otherwise inflate it.
  try {
    const row = await dbManager
      .select({ count: sql<number>`COUNT(*)` })
      .from(chapterSchema)
      .innerJoin(novelSchema, eq(chapterSchema.novelId, novelSchema.id))
      .where(
        and(
          eq(chapterSchema.isDownloaded, true),
          eq(novelSchema.inLibrary, true),
        ),
      )
      .get();
    if (row) {
      categories.downloadedChapters = {
        ...categories.downloadedChapters,
        files: row.count,
      };
    }
  } catch {
    // Keep the on-disk count if the database cannot be read.
  }

  return (Object.keys(categories) as StorageCategoryKey[]).map(key => ({
    key,
    bytes: categories[key].bytes,
    files: categories[key].files,
  }));
};

/** Deletes the shared on-device TTS audio cache (regenerated on demand). */
export const clearTtsCache = async (): Promise<void> => {
  const directory = getTtsCacheDirectory();
  await NativeFile.unlink(directory).catch(() => undefined);
  await NativeFile.mkdir(directory).catch(() => undefined);
};
