import { useCallback, useMemo } from 'react';
import { Share } from 'react-native';
import isNumber from 'lodash-es/isNumber';

import {
  getAllNovelChaptersForBackup,
  getAllUndownloadedAndUnreadChapters,
  getAllUndownloadedChapters,
  getChaptersByIds,
  getNovelDownloadedChapters,
} from '@database/queries/ChapterQueries';
import { getTranslatedChapterIds } from '@database/queries/ChapterTranslationQueries';
import { ChapterInfo, NovelInfo } from '@database/types';
import { useDownload } from '@hooks/persisted';
import { resolveUrl } from '@services/plugin/fetch';
import * as DocumentPicker from 'expo-document-picker';
import { importAudiobook } from '@services/audiobooks';
import {
  DEFAULT_TRANSLATION_SETTINGS,
  TRANSLATION_SETTINGS_KEY,
  invalidateNovelTranslations,
} from '@services/translation';
import {
  backgroundTasks,
  getNovelTranslationProgress,
} from '@services/backgroundTasks';
import { getMMKVObject } from '@utils/mmkv/mmkv';
import type { TranslationSettings } from '@services/translation/types';
import { getErrorMessage } from '@utils/error';
import { showToast } from '@utils/showToast';
import { getString } from '@i18n/translations';
import { MaterialDesignIconName } from '@type/icon';

import { useNovelActions } from '../NovelContext';

type SelectionAction = {
  icon: MaterialDesignIconName;
  onPress: () => void;
};

interface UseNovelScreenActionsOptions {
  chapters: ChapterInfo[];
  clearSelection: () => void;
  novel?: NovelInfo;
  selectedIds: number[];
  selectedChapters: ChapterInfo[];
}

export const useNovelScreenActions = ({
  chapters,
  clearSelection,
  novel,
  selectedIds,
  selectedChapters,
}: UseNovelScreenActionsOptions) => {
  const {
    bookmarkChapters,
    chapterTextCache,
    deleteChapters,
    markChaptersRead,
    markChaptersUnreadAndResetProgress,
    markPreviouschaptersRead,
    markPreviousChaptersUnread,
  } = useNovelActions();
  const { downloadChapters } = useDownload();

  const downloadAvailableChapters = useCallback(
    async (amount: number | 'all' | 'unread') => {
      if (!novel) {
        return;
      }

      let availableChapters = chapters;
      if (amount === 'all') {
        availableChapters = await getAllUndownloadedChapters(novel.id);
      } else if (amount === 'unread') {
        availableChapters = await getAllUndownloadedAndUnreadChapters(novel.id);
      } else if (isNumber(amount)) {
        availableChapters = availableChapters
          .filter(chapter => !chapter.isDownloaded)
          .slice(0, amount);
      }

      if (availableChapters.length > 0) {
        downloadChapters(novel, availableChapters);
      }
    },
    [chapters, downloadChapters, novel],
  );

  /**
   * Deletes every downloaded chapter file and queues the whole novel again,
   * so broken/partial downloads (e.g. missing images) are fetched fresh.
   */
  const redownloadAllChapters = useCallback(async () => {
    if (!novel) {
      return;
    }
    try {
      const downloaded = await getNovelDownloadedChapters(novel.id);
      if (downloaded.length > 0) {
        await deleteChapters(downloaded.map(chapter => chapter.id));
      }
      const all = await getAllUndownloadedChapters(novel.id);
      if (all.length > 0) {
        downloadChapters(novel, all);
      }
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [deleteChapters, downloadChapters, novel]);

  const deleteDownloadedChapters = useCallback(() => {
    if (!novel) {
      return;
    }

    // The list on screen only holds the chapters loaded so far, so asking the
    // database is the only way to delete every download of a long novel.
    getNovelDownloadedChapters(novel.id)
      .then(downloaded => {
        if (downloaded.length > 0) {
          deleteChapters(downloaded.map(chapter => chapter.id));
        }
      })
      .catch(error => showToast(getErrorMessage(error)));
  }, [deleteChapters, novel]);

  const importAudiobookForNovel = useCallback(async () => {
    if (!novel) {
      return;
    }
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: false,
      });
      if (result.canceled) {
        return;
      }
      const asset = result.assets?.[0];
      if (!asset) {
        return;
      }
      await importAudiobook({
        title: asset.name,
        sourceUri: asset.uri,
        novelId: novel.id,
      });
      showToast(getString('novelTranslation.audiobookImported'));
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [novel]);

  const translateNovel = useCallback(async () => {
    if (!novel) {
      return;
    }

    const settings =
      getMMKVObject<TranslationSettings>(TRANSLATION_SETTINGS_KEY) ??
      DEFAULT_TRANSLATION_SETTINGS;

    if (getNovelTranslationProgress(backgroundTasks.getSnapshot(), novel.id)) {
      showToast(getString('novelTranslation.alreadyInProgress'));
      return;
    }

    try {
      const allChapters = await getAllNovelChaptersForBackup(novel.id);
      const translatedIds = await getTranslatedChapterIds(
        novel.id,
        settings.targetLanguage,
        settings.provider,
      );
      const pendingChapters = allChapters.filter(
        chapter => !translatedIds.has(chapter.id),
      );

      if (!pendingChapters.length) {
        showToast(getString('novelTranslation.allTranslated'));
        return;
      }

      backgroundTasks.enqueue({
        name: 'TRANSLATE_NOVEL',
        data: {
          novelId: novel.id,
          novelName: novel.name,
          pluginId: novel.pluginId,
          settings,
          chapters: pendingChapters.map(chapter => ({
            chapterId: chapter.id,
            chapterName: chapter.name,
            path: chapter.path,
            isDownloaded: chapter.isDownloaded === true,
          })),
        },
      });
      showToast(
        getString('novelTranslation.queuedToast', {
          count: pendingChapters.length,
        }),
      );
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [novel]);

  /**
   * Re-runs the translation of every chapter with the current settings and
   * glossary. Stored rows and MMKV entries are dropped first so no layer can
   * return the previous text, and the loaded chapter HTML is discarded so the
   * reader rebuilds it from the new rows.
   */
  const regenerateTranslations = useCallback(async () => {
    if (!novel) {
      return;
    }

    const settings =
      getMMKVObject<TranslationSettings>(TRANSLATION_SETTINGS_KEY) ??
      DEFAULT_TRANSLATION_SETTINGS;

    if (getNovelTranslationProgress(backgroundTasks.getSnapshot(), novel.id)) {
      showToast(getString('novelTranslation.alreadyInProgress'));
      return;
    }

    try {
      const allChapters = await getAllNovelChaptersForBackup(novel.id);
      if (!allChapters.length) {
        showToast(getString('novelTranslation.noChapters'));
        return;
      }

      await invalidateNovelTranslations(
        novel.id,
        allChapters.map(chapter => chapter.id),
        settings,
      );
      chapterTextCache.clear();

      backgroundTasks.enqueue({
        name: 'TRANSLATE_NOVEL',
        data: {
          novelId: novel.id,
          novelName: novel.name,
          pluginId: novel.pluginId,
          settings,
          chapters: allChapters.map(chapter => ({
            chapterId: chapter.id,
            chapterName: chapter.name,
            path: chapter.path,
            isDownloaded: chapter.isDownloaded === true,
          })),
        },
      });
      showToast(
        getString('novelTranslation.regenerationQueued', {
          count: allChapters.length,
        }),
      );
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [chapterTextCache, novel]);

  const shareNovel = useCallback(() => {
    if (novel) {
      void Share.share({
        message: resolveUrl(novel.pluginId, novel.path, true),
      });
    }
  }, [novel]);

  const selectionActions = useMemo(() => {
    const actions: SelectionAction[] = [];
    const finish = (action: () => void) => () => {
      action();
      clearSelection();
    };

    const hasUnloadedSelection = selectedIds.length > selectedChapters.length;

    if (
      !novel?.isLocal &&
      (hasUnloadedSelection ||
        selectedChapters.some(chapter => !chapter.isDownloaded))
    ) {
      actions.push({
        icon: 'download-outline',
        onPress: finish(() => {
          if (novel) {
            void getChaptersByIds(selectedIds).then(chaptersToDownload => {
              const availableChapters = chaptersToDownload.filter(
                chapter => !chapter.isDownloaded,
              );
              if (availableChapters.length > 0) {
                downloadChapters(novel, availableChapters);
              }
            });
          }
        }),
      });
    }

    if (
      !novel?.isLocal &&
      (hasUnloadedSelection ||
        selectedChapters.some(chapter => chapter.isDownloaded))
    ) {
      actions.push({
        icon: 'trash-can-outline',
        onPress: finish(() => {
          void getChaptersByIds(selectedIds).then(selectedChapterRows => {
            const downloadedChapterIds = selectedChapterRows
              .filter(chapter => chapter.isDownloaded)
              .map(chapter => chapter.id);
            if (downloadedChapterIds.length > 0) {
              deleteChapters(downloadedChapterIds);
            }
          });
        }),
      });
    }

    actions.push({
      icon: 'bookmark-outline',
      onPress: finish(() => bookmarkChapters(selectedIds)),
    });

    if (
      hasUnloadedSelection ||
      selectedChapters.some(chapter => chapter.unread)
    ) {
      actions.push({
        icon: 'check',
        onPress: finish(() => markChaptersRead(selectedIds)),
      });
    }

    if (
      hasUnloadedSelection ||
      selectedChapters.some(chapter => !chapter.unread)
    ) {
      actions.push({
        icon: 'check-outline',
        onPress: finish(() => {
          void markChaptersUnreadAndResetProgress(selectedIds);
        }),
      });
    }

    if (selectedChapters.length === 1) {
      const selectedChapter = selectedChapters[0];
      actions.push({
        icon: selectedChapter.unread ? 'playlist-check' : 'playlist-remove',
        onPress: finish(() => {
          if (selectedChapter.unread) {
            markPreviouschaptersRead(selectedChapter.id);
          } else {
            markPreviousChaptersUnread(selectedChapter.id);
          }
        }),
      });
    }

    return actions;
  }, [
    bookmarkChapters,
    clearSelection,
    deleteChapters,
    downloadChapters,
    markChaptersRead,
    markChaptersUnreadAndResetProgress,
    markPreviousChaptersUnread,
    markPreviouschaptersRead,
    novel,
    selectedIds,
    selectedChapters,
  ]);

  return {
    deleteDownloadedChapters,
    redownloadAllChapters,
    downloadAvailableChapters,
    downloadChapters,
    importAudiobook: importAudiobookForNovel,
    regenerateTranslations,
    selectionActions,
    shareNovel,
    translateNovel,
  };
};
