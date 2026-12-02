import { translateWithGoogleBatch } from '../providers/google';

describe('translateWithGoogleBatch', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const mockResponse = (data: unknown) => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => data,
    })) as unknown as typeof fetch;
  };

  it('parses one translation per q parameter', async () => {
    mockResponse([
      { value: ['Hola', 'en'], Count: 2 },
      { value: ['Mundo', 'en'], Count: 2 },
    ]);

    await expect(
      translateWithGoogleBatch(['Hello', 'World'], 'es'),
    ).resolves.toEqual(['Hola', 'Mundo']);
  });

  it('parses the single-q object shape', async () => {
    mockResponse({ value: ['Hola mundo', 'en'], Count: 2 });

    await expect(
      translateWithGoogleBatch(['Hello world'], 'es'),
    ).resolves.toEqual(['Hola mundo']);
  });

  it('rejects a response with a different number of translations', async () => {
    mockResponse({ value: ['Hola', 'en'], Count: 2 });

    await expect(
      translateWithGoogleBatch(['Hello', 'World'], 'es'),
    ).rejects.toThrow('Google Translate');
  });
});
