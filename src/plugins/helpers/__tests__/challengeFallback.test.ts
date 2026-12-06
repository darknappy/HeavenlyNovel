import { fetchViaWebviewForSite } from '../hiddenWebview';
import {
  tryFetchChallengeViaWebview,
  tryFetchNovaSearchViaWebview,
} from '../challengeFallback';

jest.mock('../hiddenWebview', () => ({
  fetchViaWebviewForSite: jest.fn(),
}));

const fetchWebview = jest.mocked(fetchViaWebviewForSite);

describe('challenge fallback', () => {
  beforeEach(() => {
    fetchWebview.mockReset();
  });

  it('turns NOVA search HTML into the JSON the plugin expects', async () => {
    fetchWebview.mockResolvedValue({
      ok: true,
      url: 'https://novelasligeras.net/index.php/page/1/?s=dune',
      title: 'Resultados',
      html: `
        <div class="dt-css-grid">
          <div class="wf-cell">
            <img data-src="https://cdn.example/cover.jpg" />
            <h4 class="entry-title"><a href="https://novelasligeras.net/index.php/producto/dune/">Dune</a></h4>
          </div>
        </div>
      `,
    });

    const response = await tryFetchNovaSearchViaWebview(
      'https://novelasligeras.net',
      { _parts: [['product-query', 'dune']] },
    );

    expect(response).toBeDefined();
    await expect(response?.json()).resolves.toEqual([
      {
        title: 'Dune',
        url: 'https://novelasligeras.net/index.php/producto/dune/',
        thumbnail: 'https://cdn.example/cover.jpg',
      },
    ]);
  });

  it('ignores NOVA anti-bot pages', async () => {
    fetchWebview.mockResolvedValue({
      ok: true,
      url: 'https://novelasligeras.net/index.php/page/1/?s=dune',
      title: 'NOVA',
      html: '<title>Ingresando a NOVA...</title>',
    });

    await expect(
      tryFetchNovaSearchViaWebview('https://novelasligeras.net', {
        _parts: [['product-query', 'dune']],
      }),
    ).resolves.toBeUndefined();
  });

  it('does not touch other sources', async () => {
    await expect(
      tryFetchNovaSearchViaWebview('https://example.com', {
        _parts: [['product-query', 'dune']],
      }),
    ).resolves.toBeUndefined();
    expect(fetchWebview).not.toHaveBeenCalled();
  });

  it('returns challenged pages only after the WebView solves them', async () => {
    fetchWebview.mockResolvedValue({
      ok: true,
      url: 'https://novelasligeras.net/index.php/producto/dune/',
      title: 'Dune',
      html: '<h1>Dune</h1>',
    });

    const response = await tryFetchChallengeViaWebview(
      'https://novelasligeras.net/index.php/producto/dune/',
      'https://novelasligeras.net',
    );

    expect(response?.status).toBe(200);
    await expect(response?.text()).resolves.toContain('<h1>Dune</h1>');
  });
});
