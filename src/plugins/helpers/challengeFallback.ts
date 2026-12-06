import { load } from 'cheerio';

import { fetchViaWebviewForSite } from './hiddenWebview';
import { isChallengeHtml } from './pluginError';

const NOVA_HOST = 'novelasligeras.net';
const NOVA_CONTENT_SELECTOR =
  '#content, .dt-css-grid, .woocommerce-product-gallery, .wpb_text_column';
const NOVA_SEARCH_SELECTOR = '.dt-css-grid, .woocommerce-info, .no-results';

export const isNovaSite = (site: string): boolean => {
  try {
    return (
      new URL(site).hostname.replace(/^www\./, '').toLowerCase() === NOVA_HOST
    );
  } catch {
    return false;
  }
};

// NOVA's anti-bot page is not a stock Cloudflare title, so check its copy too.
export const isNovaChallenge = (html: string): boolean =>
  /ingresando a nova/i.test(html);

const readFormValue = (body: unknown, key: string): string | undefined => {
  const parts = (body as { _parts?: [string, unknown][] } | undefined)?._parts;
  if (!Array.isArray(parts)) {
    return undefined;
  }
  const part = parts.find(([name]) => name === key);
  return typeof part?.[1] === 'string' ? part[1] : undefined;
};

const buildNovaSearchUrl = (site: string, query: string): string => {
  const url = new URL('/index.php/page/1/', site);
  url.searchParams.set('s', query);
  url.searchParams.set('post_type', 'product');
  url.searchParams.set('title', '1');
  url.searchParams.set('excerpt', '1');
  url.searchParams.set('content', '0');
  url.searchParams.set('categories', '1');
  url.searchParams.set('attributes', '1');
  url.searchParams.set('tags', '1');
  url.searchParams.set('sku', '0');
  url.searchParams.set('orderby', 'popularity');
  url.searchParams.set('ixwps', '1');
  return url.toString();
};

const htmlResponse = (html: string): Response =>
  new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

/**
 * NOVA searches through admin-ajax, which its anti-bot layer answers with an
 * HTML challenge. The public search page still lists the same products, so
 * load it in the hidden WebView and hand the plugin the JSON shape it expects.
 */
export const tryFetchNovaSearchViaWebview = async (
  site: string,
  body: unknown,
): Promise<Response | undefined> => {
  if (!isNovaSite(site)) {
    return undefined;
  }
  const query = readFormValue(body, 'product-query');
  if (query === undefined) {
    return undefined;
  }

  try {
    const result = await fetchViaWebviewForSite(
      buildNovaSearchUrl(site, query),
      site,
      {
        waitForSelector: NOVA_SEARCH_SELECTOR,
        timeoutMs: 25000,
        settleMs: 500,
      },
    );
    if (
      isChallengeHtml(result.html, result.url) ||
      isNovaChallenge(result.html)
    ) {
      return undefined;
    }

    const $ = load(result.html);
    const items: { title: string; url: string; thumbnail: string }[] = [];
    $('.dt-css-grid div.wf-cell').each((_, element) => {
      const cell = $(element);
      const link = cell.find('h4.entry-title a');
      const name = link.text().trim();
      const path = link.attr('href') || '';
      const image = cell.find('img');
      const thumbnail =
        image.attr('data-src') ||
        image.attr('data-cfsrc') ||
        image.attr('src') ||
        '';
      if (name && path) {
        items.push({ title: name, url: path, thumbnail });
      }
    });

    return new Response(JSON.stringify(items), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return undefined;
  }
};

/**
 * Retries a page that the site answered with a challenge or a network error
 * in the hidden WebView. The returned HTML is already past the challenge, so
 * the plugin can keep parsing it with cheerio.
 */
export const tryFetchChallengeViaWebview = async (
  url: string,
  site: string,
): Promise<Response | undefined> => {
  try {
    const result = await fetchViaWebviewForSite(url, site, {
      waitForSelector: isNovaSite(site) ? NOVA_CONTENT_SELECTOR : undefined,
      timeoutMs: 25000,
      settleMs: 600,
    });
    if (
      isChallengeHtml(result.html, url, result.url) ||
      (isNovaSite(site) && isNovaChallenge(result.html))
    ) {
      return undefined;
    }
    return htmlResponse(result.html);
  } catch {
    return undefined;
  }
};
