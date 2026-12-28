import { purgeNovels } from '@database/queries/NovelQueries';
import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

/**
 * Local documents opened only to be read: they get a temporary novel row
 * (kept out of the library) plus chapter files, and are fully purged when
 * the reader closes. The registry survives process death so the next
 * launch can sweep whatever a killed session left behind.
 */
const EPHEMERAL_NOVEL_IDS_KEY = 'EPHEMERAL_LOCAL_NOVEL_IDS';

const readIds = (): number[] =>
  getMMKVObject<number[]>(EPHEMERAL_NOVEL_IDS_KEY) ?? [];

export const registerEphemeralNovel = (novelId: number): void => {
  const ids = readIds();
  if (!ids.includes(novelId)) {
    setMMKVObject(EPHEMERAL_NOVEL_IDS_KEY, [...ids, novelId]);
  }
};

export const isEphemeralNovel = (novelId: number): boolean =>
  readIds().includes(novelId);

export const unregisterEphemeralNovel = (novelId: number): void => {
  setMMKVObject(
    EPHEMERAL_NOVEL_IDS_KEY,
    readIds().filter(id => id !== novelId),
  );
};

export const cleanupEphemeralNovel = async (novelId: number): Promise<void> => {
  if (!isEphemeralNovel(novelId)) {
    return;
  }
  unregisterEphemeralNovel(novelId);
  await purgeNovels([novelId]).catch(() => {});
};

export const sweepEphemeralNovels = async (): Promise<void> => {
  const ids = readIds();
  if (!ids.length) {
    return;
  }
  setMMKVObject(EPHEMERAL_NOVEL_IDS_KEY, []);
  await purgeNovels(ids).catch(() => {});
};
