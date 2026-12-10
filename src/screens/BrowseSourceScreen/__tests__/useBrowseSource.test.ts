import type { NovelItem, Plugin } from '@plugins/types';
import { getPlugin } from '@plugins/pluginManager';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useBrowseSource } from '../useBrowseSource';

jest.mock('@plugins/pluginManager', () => ({
  getPlugin: jest.fn(),
}));

const popularNovels = jest.fn<ReturnType<Plugin['popularNovels']>, unknown[]>();

const novel = (path: string): NovelItem => ({
  id: undefined,
  name: path,
  path,
});

beforeEach(() => {
  popularNovels.mockReset();
  jest.mocked(getPlugin).mockReturnValue({
    id: 'source',
    filters: undefined,
    popularNovels,
  } as unknown as Plugin);
});

describe('useBrowseSource', () => {
  it('appends new novels from the next page', async () => {
    popularNovels
      .mockResolvedValueOnce([novel('/one'), novel('/two')])
      .mockResolvedValueOnce([novel('/two'), novel('/three')]);

    const { result } = renderHook(() => useBrowseSource('source'));
    await waitFor(() => expect(result.current.page?.novels).toHaveLength(2));

    act(() => result.current.fetchNextPage());

    await waitFor(() =>
      expect(result.current.page?.novels.map(item => item.path)).toEqual([
        '/one',
        '/two',
        '/three',
      ]),
    );
    expect(result.current.page?.nextPage).toBe(3);
  });

  it('stops paging when a page only repeats novels already on screen', async () => {
    popularNovels
      .mockResolvedValueOnce([novel('/one'), novel('/two')])
      .mockResolvedValueOnce([novel('/two'), novel('/one')]);

    const { result } = renderHook(() => useBrowseSource('source'));
    await waitFor(() => expect(result.current.page?.novels).toHaveLength(2));

    act(() => result.current.fetchNextPage());
    await waitFor(() => expect(popularNovels).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.page?.isLoading).toBe(false));

    expect(result.current.page?.novels.map(item => item.path)).toEqual([
      '/one',
      '/two',
    ]);
    expect(result.current.page?.nextPage).toBeNull();

    act(() => result.current.fetchNextPage());
    expect(popularNovels).toHaveBeenCalledTimes(2);
  });
});
