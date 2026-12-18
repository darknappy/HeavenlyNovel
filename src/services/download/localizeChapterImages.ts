import * as cheerio from 'cheerio';
import { downloadFile as defaultDownloadFile } from '@plugins/helpers/fetch';
import type { ImageRequestInit } from '@plugins/types';

export type ImageDownloadFn = (
  url: string,
  destPath: string,
  init?: ImageRequestInit,
) => Promise<unknown>;

/**
 * Lazy-loading attributes some sources put the real image in instead of
 * `src`. `data-cfsrc` is Cloudflare's variant (see challengeFallback).
 */
const DATA_IMAGE_ATTRS = ['data-src', 'data-original', 'data-cfsrc'] as const;

const DEFAULT_IMAGE_DOWNLOAD_CONCURRENCY = 4;

export type SrcsetCandidate = {
  url: string;
  descriptor?: string;
};

const isSrcsetSpace = (char: string) =>
  char === ' ' ||
  char === '\t' ||
  char === '\n' ||
  char === '\r' ||
  char === '\f';

/**
 * Parses a `srcset` attribute value into url/descriptor candidates.
 * Follows the WHATWG tokenizer closely enough for real-world markup: the
 * URL runs until whitespace (so commas inside a data URI survive) and a
 * trailing comma on the URL token means "no descriptor".
 */
export const parseSrcset = (srcset: string): SrcsetCandidate[] => {
  const candidates: SrcsetCandidate[] = [];
  let index = 0;

  while (index < srcset.length) {
    while (
      index < srcset.length &&
      (isSrcsetSpace(srcset[index]) || srcset[index] === ',')
    ) {
      index += 1;
    }
    if (index >= srcset.length) {
      break;
    }

    const urlStart = index;
    while (index < srcset.length && !isSrcsetSpace(srcset[index])) {
      index += 1;
    }
    let url = srcset.slice(urlStart, index);

    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
      if (url) {
        candidates.push({ url });
      }
      continue;
    }

    while (index < srcset.length && isSrcsetSpace(srcset[index])) {
      index += 1;
    }
    const descriptorStart = index;
    while (
      index < srcset.length &&
      !isSrcsetSpace(srcset[index]) &&
      srcset[index] !== ','
    ) {
      index += 1;
    }
    const descriptor = srcset.slice(descriptorStart, index);

    // Skip anything left between the descriptor and the next candidate.
    while (index < srcset.length && srcset[index] !== ',') {
      index += 1;
    }

    candidates.push(descriptor ? { url, descriptor } : { url });
    // The separating comma is consumed by the skip loop at the top.
  }

  return candidates;
};

const formatSrcset = (candidates: SrcsetCandidate[]) =>
  candidates
    .map(candidate =>
      candidate.descriptor
        ? `${candidate.url} ${candidate.descriptor}`
        : candidate.url,
    )
    .join(', ');

/**
 * Resolves an image reference found in chapter HTML to an absolute
 * http(s) URL, or `undefined` when it is not fetchable remotely
 * (data:/blob:/file: inline or local sources, empty or invalid values).
 * Protocol-relative references fall back to https when the plugin site
 * is missing or invalid, so they still resolve to a fetchable URL.
 */
export const resolveRemoteImageUrl = (
  rawUrl: string,
  site?: string,
): string | undefined => {
  const url = rawUrl.trim();
  if (!url) {
    return undefined;
  }

  try {
    if (/^https?:\/\//i.test(url)) {
      return new URL(url).href;
    }
    if (url.startsWith('//')) {
      let protocol = 'https:';
      if (site) {
        try {
          const siteProtocol = new URL(site).protocol;
          if (siteProtocol === 'http:' || siteProtocol === 'https:') {
            protocol = siteProtocol;
          }
        } catch {
          // Keep the https fallback below.
        }
      }
      return new URL(`${protocol}${url}`).href;
    }
    if (!site) {
      return undefined;
    }
    const resolved = new URL(url, site);
    return resolved.protocol === 'http:' || resolved.protocol === 'https:'
      ? resolved.href
      : undefined;
  } catch {
    return undefined;
  }
};

export type LocalizeChapterImagesOptions = {
  /** Plugin site used as the base for relative and protocol-relative URLs. */
  site?: string;
  /** Absolute chapter folder the images are downloaded into. */
  folder: string;
  /** Forwarded to the downloader, exactly like plugin cover downloads. */
  imageRequestInit?: ImageRequestInit;
  /** Injectable for tests; defaults to the native `downloadFile`. */
  downloadImage?: ImageDownloadFn;
  concurrency?: number;
};

/**
 * Downloads every remote image referenced by a chapter's HTML into the
 * chapter folder and rewrites the references to the local `file://`
 * copies, so the saved `index.html` works offline. Each unique absolute
 * URL is fetched once (same `<n>.b64.png` naming the downloader has
 * always used). A failed image keeps its original remote reference and
 * never fails the chapter download.
 */
export const localizeChapterImages = async (
  html: string,
  options: LocalizeChapterImagesOptions,
): Promise<string> => {
  const { site, folder, imageRequestInit } = options;
  const downloadImage = options.downloadImage ?? defaultDownloadFile;
  const concurrency = Math.max(
    1,
    options.concurrency ?? DEFAULT_IMAGE_DOWNLOAD_CONCURRENCY,
  );

  const loadedCheerio = cheerio.load(html);
  const elements = loadedCheerio('img, picture source').toArray();

  const uniqueUrls: string[] = [];
  const seenUrls = new Set<string>();
  const collect = (rawUrl: string | undefined) => {
    if (!rawUrl) {
      return;
    }
    const absoluteUrl = resolveRemoteImageUrl(rawUrl, site);
    if (absoluteUrl && !seenUrls.has(absoluteUrl)) {
      seenUrls.add(absoluteUrl);
      uniqueUrls.push(absoluteUrl);
    }
  };

  for (const element of elements) {
    const elem = loadedCheerio(element);
    collect(elem.attr('src'));
    const srcset = elem.attr('srcset');
    if (srcset) {
      for (const candidate of parseSrcset(srcset)) {
        collect(candidate.url);
      }
    }
    if (element.tagName === 'img') {
      for (const attr of DATA_IMAGE_ATTRS) {
        collect(elem.attr(attr));
      }
    }
  }

  const fileByUrl = new Map<string, string>();
  uniqueUrls.forEach((url, index) => {
    fileByUrl.set(url, `${folder}/${index}.b64.png`);
  });

  const downloadedUrls = new Set<string>();
  let nextJob = 0;
  const downloadNext = async () => {
    while (nextJob < uniqueUrls.length) {
      const url = uniqueUrls[nextJob++];
      try {
        await downloadImage(
          url,
          fileByUrl.get(url) as string,
          imageRequestInit,
        );
        downloadedUrls.add(url);
      } catch {
        // Tolerate per-image failures: the original reference stays put.
      }
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, uniqueUrls.length) },
      downloadNext,
    ),
  );

  const localFileFor = (rawUrl: string | undefined): string | undefined => {
    if (!rawUrl) {
      return undefined;
    }
    const absoluteUrl = resolveRemoteImageUrl(rawUrl, site);
    if (!absoluteUrl || !downloadedUrls.has(absoluteUrl)) {
      return undefined;
    }
    return `file://${fileByUrl.get(absoluteUrl)}`;
  };

  const rewriteSrcset = (
    getAttr: (name: string) => string | undefined,
    setAttr: (name: string, value: string) => void,
  ): string | undefined => {
    const srcset = getAttr('srcset');
    if (!srcset) {
      return undefined;
    }
    const candidates = parseSrcset(srcset);
    let firstLocal: string | undefined;
    let rewritten = false;
    const localized = candidates.map(candidate => {
      const local = localFileFor(candidate.url);
      if (local) {
        rewritten = true;
        firstLocal ??= local;
        return { ...candidate, url: local };
      }
      return candidate;
    });
    if (rewritten) {
      setAttr('srcset', formatSrcset(localized));
    }
    return firstLocal;
  };

  for (const element of elements) {
    const elem = loadedCheerio(element);
    const localSrc = localFileFor(elem.attr('src'));
    if (localSrc) {
      elem.attr('src', localSrc);
    }
    rewriteSrcset(
      name => elem.attr(name),
      (name, value) => {
        elem.attr(name, value);
      },
    );

    if (element.tagName === 'img') {
      let localDataSrc: string | undefined;
      for (const attr of DATA_IMAGE_ATTRS) {
        const local = localFileFor(elem.attr(attr));
        if (local) {
          elem.attr(attr, local);
          localDataSrc ??= local;
        }
      }

      // Lazy-loaded images often carry the real URL only in a data-*
      // attribute while `src` is a placeholder (or failed to download);
      // promote the localized data-* copy so the saved HTML shows the
      // image without needing the source's lazy-loader script.
      const currentSrc = elem.attr('src');
      const srcIsPlaceholder =
        !currentSrc ||
        /^(data|blob|about):/i.test(currentSrc.trim()) ||
        (resolveRemoteImageUrl(currentSrc, site) !== undefined && !localSrc);
      if (!localSrc && localDataSrc && srcIsPlaceholder) {
        elem.attr('src', localDataSrc);
      }
    }
  }

  return loadedCheerio.html();
};
