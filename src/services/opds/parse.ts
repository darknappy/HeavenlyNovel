import { load } from 'cheerio';

import type { OpdsEntry, OpdsFeed, OpdsLink } from './types';

type DomNodeLike = { name?: string };

/** Tag name without its namespace prefix (`atom:link` -> `link`). */
const localName = (node: DomNodeLike): string =>
  (node.name ?? '').split(':').pop()?.toLowerCase() ?? '';

const TEMPLATE_TOKEN = /\{[^}]+\}/g;

/**
 * Resolves an OPDS href against the URL it was fetched from. Template tokens
 * such as `{searchTerms}` are preserved verbatim so search templates stay
 * usable after resolution.
 */
export const resolveOpdsUrl = (href: string, base?: string): string => {
  const trimmed = href.trim();
  if (!trimmed || !base) {
    return trimmed;
  }
  const tokens: string[] = [];
  const protectedHref = trimmed.replace(TEMPLATE_TOKEN, token => {
    tokens.push(token);
    return `__OPDS_TEMPLATE_TOKEN_${tokens.length - 1}__`;
  });
  try {
    const resolved = new URL(protectedHref, base).toString();
    return tokens.reduce(
      (acc, token, index) =>
        acc.replace(`__OPDS_TEMPLATE_TOKEN_${index}__`, token),
      resolved,
    );
  } catch {
    return trimmed;
  }
};

export type OpdsDownloadKind = 'epub' | 'pdf';

/**
 * Classifies a download link as EPUB/PDF from its MIME type first and its
 * href extension second. Other formats (CBZ/ZIP, ...) return null: only
 * EPUB and PDF can go through the local import pipeline.
 */
export const classifyOpdsDownload = (link: {
  href: string;
  type?: string;
}): OpdsDownloadKind | null => {
  const mime = link.type?.toLowerCase().split(';')[0].trim();
  if (mime === 'application/epub+zip' || mime === 'application/x-epub+zip') {
    return 'epub';
  }
  if (mime === 'application/pdf') {
    return 'pdf';
  }
  const path = link.href.split(/[?#]/)[0].toLowerCase();
  if (path.endsWith('.epub')) {
    return 'epub';
  }
  if (path.endsWith('.pdf')) {
    return 'pdf';
  }
  return null;
};

const cleanSeriesName = (value: string): string =>
  value
    .replace(/\s*[#\u2116]\s*[\d.,]+\s*$/, '')
    .replace(/\s*\(([\d.,]+)\)\s*$/, '')
    .trim();

const extractSeriesPosition = (value: string): string | undefined => {
  const match =
    /\s[#\u2116]\s*([\d.,]+)\s*$/.exec(value) ??
    /\s\(([\d.,]+)\)\s*$/.exec(value);
  return match?.[1];
};

const isDownloadLink = (link: OpdsLink): boolean => {
  const rel = link.rel.toLowerCase();
  const isAcquisition =
    rel.includes('acquisition') || rel.includes('accesspoint');
  return isAcquisition && classifyOpdsDownload(link) !== null;
};

const isNavigationLink = (link: OpdsLink): boolean => {
  const rel = link.rel.toLowerCase();
  const type = link.type?.toLowerCase() ?? '';
  if (isDownloadLink(link) || rel.includes('image')) {
    return false;
  }
  return (
    rel === 'subsection' ||
    rel === 'collection' ||
    rel.endsWith('/catalog') ||
    rel === 'alternate' ||
    type.includes('opds-catalog') ||
    type.includes('atom+xml')
  );
};

const parseLinkElement = (
  $: ReturnType<typeof load>,
  element: DomNodeLike,
  baseUrl?: string,
): OpdsLink | undefined => {
  const href = $(element as never)
    .attr('href')
    ?.trim();
  if (!href) {
    return undefined;
  }
  const type =
    $(element as never)
      .attr('type')
      ?.trim() || undefined;
  const title =
    $(element as never)
      .attr('title')
      ?.trim() || undefined;
  return {
    rel: ($(element as never).attr('rel') ?? '').trim(),
    href: resolveOpdsUrl(href, baseUrl),
    type,
    title,
  };
};

export const parseOpdsFeed = (xmlText: string, baseUrl?: string): OpdsFeed => {
  const empty: OpdsFeed = { links: [], entries: [] };
  if (!xmlText?.trim()) {
    return empty;
  }
  const $ = load(xmlText, { xml: true }, false);
  const feedElement = $.root()
    .children()
    .toArray()
    .find(element => localName(element) === 'feed');
  if (!feedElement) {
    return empty;
  }

  const childrenOf = (element: unknown) =>
    $(element as never)
      .children()
      .toArray();
  const textOfChild = (element: unknown, name: string): string | undefined => {
    const child = childrenOf(element).find(
      candidate => localName(candidate) === name,
    );
    const text = child
      ? $(child as never)
          .text()
          .trim()
      : '';
    return text || undefined;
  };

  const collectLinks = (element: unknown): OpdsLink[] =>
    childrenOf(element)
      .filter(child => localName(child) === 'link')
      .map(child => parseLinkElement($, child, baseUrl))
      .filter((link): link is OpdsLink => Boolean(link));

  const links = collectLinks(feedElement);
  const nextUrl = links.find(link => link.rel.toLowerCase() === 'next')?.href;
  const searchUrl = links.find(
    link => link.rel.toLowerCase() === 'search',
  )?.href;

  const entries: OpdsEntry[] = childrenOf(feedElement)
    .filter(child => localName(child) === 'entry')
    .map(entryElement => {
      // Some servers wrap streaming links in an opds:accesspoint element.
      const accesspointLinks: OpdsLink[] = childrenOf(entryElement)
        .filter(child => localName(child) === 'accesspoint')
        .flatMap(wrapper =>
          $(wrapper as never)
            .find('*')
            .toArray()
            .filter(node => localName(node) === 'link')
            .map(node => parseLinkElement($, node, baseUrl))
            .filter((link): link is OpdsLink => Boolean(link))
            .map(link =>
              link.rel
                ? link
                : { ...link, rel: 'http://opds-spec.org/accesspoint' },
            ),
        );
      const entryLinks = [...collectLinks(entryElement), ...accesspointLinks];

      const authors: string[] = [];
      for (const authorElement of childrenOf(entryElement).filter(
        child => localName(child) === 'author',
      )) {
        const nameElement = childrenOf(authorElement).find(
          child => localName(child) === 'name',
        );
        const name = (
          nameElement
            ? $(nameElement as never).text()
            : $(authorElement as never).text()
        ).trim();
        if (name) {
          authors.push(name);
        }
      }

      const thumbnailLink = entryLinks.find(link =>
        link.rel.toLowerCase().includes('thumbnail'),
      );
      const coverLink =
        entryLinks.find(link => link.rel.toLowerCase().endsWith('/image')) ??
        entryLinks.find(
          link =>
            !link.rel.toLowerCase().includes('thumbnail') &&
            link.type?.toLowerCase().startsWith('image/'),
        );

      const title = textOfChild(entryElement, 'title') ?? '';
      const id =
        textOfChild(entryElement, 'id') ?? entryLinks[0]?.href ?? title;

      const categories = [
        ...new Set(
          childrenOf(entryElement)
            .filter(child => localName(child) === 'category')
            .map(child => {
              const element = $(child as never);
              return (
                element.attr('label')?.trim() ||
                element.attr('term')?.trim() ||
                element.text().trim()
              );
            })
            .filter(Boolean),
        ),
      ];

      const seriesLink = entryLinks.find(link =>
        link.rel.toLowerCase().includes('series'),
      );
      const seriesName =
        textOfChild(entryElement, 'series') ??
        textOfChild(entryElement, 'seriestitle') ??
        seriesLink?.title;
      const seriesPosition =
        textOfChild(entryElement, 'seriesindex') ??
        textOfChild(entryElement, 'seriesposition') ??
        textOfChild(entryElement, 'index');
      const series: OpdsEntry['series'] = seriesName?.trim()
        ? {
            name: cleanSeriesName(seriesName),
            position:
              typeof seriesPosition === 'string' && seriesPosition.trim()
                ? seriesPosition.trim()
                : extractSeriesPosition(seriesName),
          }
        : undefined;

      const ratingElement = childrenOf(entryElement).find(child =>
        ['rating', 'averagerating', 'score'].includes(localName(child)),
      );
      let rating: OpdsEntry['rating'];
      if (ratingElement) {
        const element = $(ratingElement as never);
        const rawValue =
          element.attr('value') ??
          element.attr('rating') ??
          element.text().trim();
        const value = Number.parseFloat(rawValue.replace(',', '.'));
        const count = Number.parseInt(
          element.attr('count') ?? element.attr('votes') ?? '',
          10,
        );
        const max = Number.parseFloat(element.attr('max') ?? '');
        if (Number.isFinite(value) && value > 0) {
          rating = {
            value,
            count: Number.isFinite(count) ? count : undefined,
            max: Number.isFinite(max) && max > 0 ? max : undefined,
          };
        }
      }

      return {
        id,
        title,
        authors,
        summary: textOfChild(entryElement, 'summary'),
        coverUrl: coverLink?.href,
        thumbnailUrl: thumbnailLink?.href,
        downloads: entryLinks.filter(isDownloadLink).map(link => ({
          href: link.href,
          type: link.type,
        })),
        navigationUrl: entryLinks.find(isNavigationLink)?.href,
        links: entryLinks,
        updated: textOfChild(entryElement, 'updated'),
        published: textOfChild(entryElement, 'published'),
        categories,
        series,
        language:
          textOfChild(entryElement, 'language') ??
          textOfChild(entryElement, 'hreflang'),
        publisher: textOfChild(entryElement, 'publisher'),
        rating,
      } satisfies OpdsEntry;
    });

  return {
    title: textOfChild(feedElement, 'title'),
    links,
    entries,
    nextUrl,
    searchUrl,
  };
};
