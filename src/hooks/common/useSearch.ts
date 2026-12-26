import { useNavigation } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { getMMKVObject, setMMKVObject } from '@utils/mmkv/mmkv';

const SEARCH_HISTORY_KEY = 'RECENT_SEARCHES_V1';
const MAX_RECENT_SEARCHES = 8;

const readRecentSearches = (): string[] => {
  try {
    const stored = getMMKVObject<string[]>(SEARCH_HISTORY_KEY);
    return Array.isArray(stored)
      ? stored.filter(term => typeof term === 'string' && term.trim())
      : [];
  } catch {
    return [];
  }
};

const useSearch = (defaultSearchText?: string, clearSearchOnUnfocus = true) => {
  const navigation = useNavigation();

  const [searchText, setSearchText] = useState<string>(defaultSearchText || '');
  const [recentSearches, setRecentSearches] =
    useState<string[]>(readRecentSearches);

  const recordSearch = useCallback((term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) {
      return;
    }
    setRecentSearches(current => {
      const next = [
        trimmed,
        ...current.filter(
          existing => existing.toLowerCase() !== trimmed.toLowerCase(),
        ),
      ].slice(0, MAX_RECENT_SEARCHES);
      try {
        setMMKVObject(SEARCH_HISTORY_KEY, next);
      } catch {
        // History is best-effort.
      }
      return next;
    });
  }, []);

  // Remember a search once typing pauses, instead of every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => recordSearch(searchText), 900);
    return () => clearTimeout(timer);
  }, [recordSearch, searchText]);

  const clearSearchbar = useCallback(() => setSearchText(''), []);

  useEffect(() => {
    if (!clearSearchOnUnfocus) {
      return;
    }

    return navigation.addListener('blur', clearSearchbar);
  }, [clearSearchbar, clearSearchOnUnfocus, navigation]);

  return useMemo(
    () => ({
      searchText,
      setSearchText,
      clearSearchbar,
      recentSearches,
      recordSearch,
    }),
    [searchText, setSearchText, clearSearchbar, recentSearches, recordSearch],
  );
};

export default useSearch;
