import {
  clearGoogleTranslationMemory,
  translateWithGoogleBatch,
} from '../providers/google';

describe('translateWithGoogleBatch', () => {
  const originalFetch = global.fetch;
  const requests: { url: string; body?: string }[] = [];

  beforeEach(() => {
    clearGoogleTranslationMemory();
    requests.length = 0;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const mockResponse = (data: unknown) => {
    global.fetch = jest.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        requests.push({
          url: String(url),
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return {
          ok: true,
          status: 200,
          json: async () => data,
        } as Response;
      },
    ) as unknown as typeof fetch;
  };

  it('sends every paragraph in one request and parses one translation each', async () => {
    mockResponse([[['Hola', 'Hello']], [['Mundo', 'World']]]);

    await expect(
      translateWithGoogleBatch(['Hello', 'World'], 'es'),
    ).resolves.toEqual(['Hola', 'Mundo']);

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain('translate_a/single');
  });

  it('joins the sentences of a single paragraph', async () => {
    mockResponse([[['Hola. ¿Qué tal?', 'Hello. How are you?']]]);

    await expect(
      translateWithGoogleBatch(['Hello. How are you?'], 'es'),
    ).resolves.toEqual(['Hola. ¿Qué tal?']);
  });

  it('translates a repeated paragraph without another request', async () => {
    mockResponse([[['Hola', 'Hello']]]);

    await translateWithGoogleBatch(['Hello'], 'es');
    await translateWithGoogleBatch(['Hello'], 'es');

    expect(requests).toHaveLength(1);
  });

  it('falls back to one request per paragraph when the batch answer does not line up', async () => {
    mockResponse([[['Hola', 'Hello']]]);

    await expect(
      translateWithGoogleBatch(['Hello', 'World'], 'es'),
    ).resolves.toEqual(['Hola', 'Hola']);
    expect(requests.length).toBeGreaterThan(1);
  });

  it('rejects a response that cannot be read at all', async () => {
    mockResponse({ unexpected: 'shape' });

    // Batch, clients5 and per-paragraph fallbacks all fail with the same shape.
    await expect(
      translateWithGoogleBatch(['Hello', 'World'], 'es'),
    ).rejects.toThrow('Google Translate');
  });
});
