import { MMKVStorage } from '@utils/mmkv/mmkv';

import { translateWithGemini } from '../providers/gemini';

jest.mock('@utils/mmkv/mmkv', () => {
  const store = new Map<string, string>();
  return {
    MMKVStorage: {
      getString: (key: string) => store.get(key),
      set: (key: string, value: string) => store.set(key, value),
      remove: (key: string) => store.delete(key),
      getAllKeys: () => [...store.keys()],
    },
  };
});

const mockFetch = jest.fn();

const okResponse = () =>
  ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: '["Hola"]' }] } }],
    }),
  } as Response);

describe('translateWithGemini rate limits', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of MMKVStorage.getAllKeys()) {
      MMKVStorage.remove(key);
    }
    global.fetch = mockFetch as unknown as typeof fetch;
    mockFetch.mockResolvedValue(okResponse());
  });

  it('uses the current default model when none is configured', async () => {
    await expect(
      translateWithGemini(['Hello'], 'es', 'test-key', ''),
    ).resolves.toEqual(['Hola']);

    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
  });

  it('stops after the daily request limit without calling the API', async () => {
    const limits = { requestsPerMinute: 0, dailyRequestLimit: 1 };

    await expect(
      translateWithGemini(
        ['Hello'],
        'es',
        'test-key',
        'gemini-3.5-flash-lite',
        undefined,
        limits,
      ),
    ).resolves.toEqual(['Hola']);
    await expect(
      translateWithGemini(
        ['Hello'],
        'es',
        'test-key',
        'gemini-3.5-flash-lite',
        undefined,
        limits,
      ),
    ).rejects.toThrow(/limit/i);

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
