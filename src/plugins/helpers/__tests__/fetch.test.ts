import { fetchApi } from '../fetch';

jest.mock('@hooks/persisted/useUserAgent', () => ({
  getUserAgent: () => 'LNReader test',
}));

const mockFetch = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
});

describe('fetchApi', () => {
  it('retries a GET once after a network failure', async () => {
    mockFetch
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce({ ok: true } as Response);

    await expect(fetchApi('https://example.com/a')).resolves.toEqual({
      ok: true,
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('gives up after the retry', async () => {
    mockFetch.mockRejectedValue(new TypeError('Network request failed'));

    await expect(fetchApi('https://example.com/a')).rejects.toThrow(
      'Network request failed',
    );
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry non-idempotent requests', async () => {
    mockFetch.mockRejectedValue(new TypeError('Network request failed'));

    await expect(
      fetchApi('https://example.com/a', { method: 'POST', body: 'x=1' }),
    ).rejects.toThrow('Network request failed');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('leaves caller-provided signals untouched', async () => {
    const controller = new AbortController();
    mockFetch.mockRejectedValue(new TypeError('Network request failed'));

    await expect(
      fetchApi('https://example.com/a', {
        signal: controller.signal,
      } as unknown as Parameters<typeof fetchApi>[1]),
    ).rejects.toThrow('Network request failed');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.com/a',
      expect.objectContaining({ signal: controller.signal }),
    );
  });
});
