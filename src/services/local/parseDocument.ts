import { load } from 'cheerio';

/**
 * Pure text parsers for document/ebook formats. Each returns the book as
 * blocks joined by blank lines, with headings emitted as `## Title` lines so
 * the shared chapter splitter (textChapters) can cut real chapters.
 */

export interface ParsedTextBook {
  title?: string;
  author?: string;
  text: string;
}

const decodeXmlEntities = (value: string): string =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&amp;/g, '&');

const collapseSpaces = (value: string): string =>
  value
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+\n/g, '\n')
    .trim();

const xmlTagText = (xml: string, tag: string): string | undefined => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`).exec(xml);
  const text = match ? decodeXmlEntities(match[1]).trim() : '';
  return text || undefined;
};

function* docxParagraphBlocks(
  documentXml: string,
  imageTargets?: Record<string, string>,
): Generator<string> {
  const paragraphPattern = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  let paragraph: RegExpExecArray | null;
  while ((paragraph = paragraphPattern.exec(documentXml))) {
    const inner = paragraph[1];
    const style = /<w:pStyle[^>]*w:val="([^"]+)"/.exec(inner)?.[1] ?? '';
    const withBreaks = inner
      .replace(/<w:tab[^>]*\/>/g, ' ')
      .replace(/<w:br[^>]*\/>/g, ' ');
    const parts: string[] = [];
    const runPattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let run: RegExpExecArray | null;
    while ((run = runPattern.exec(withBreaks))) {
      parts.push(decodeXmlEntities(run[1]));
    }
    const text = collapseSpaces(parts.join(''));
    const blip = /<a:blip[^>]*r:embed="([^"]+)"/.exec(inner);
    const imageTarget = blip ? imageTargets?.[blip[1]] : undefined;
    if (text) {
      yield /^Heading[1-6]$|^Title$/i.test(style) ? `## ${text}` : text;
    }
    if (imageTarget) {
      yield `[[IMAGE:${imageTarget}]]`;
    }
  }
}

const docxMetadata = (coreXml?: string) => ({
  title: coreXml
    ? xmlTagText(coreXml, 'dc:title') ?? xmlTagText(coreXml, 'title')
    : undefined,
  author: coreXml
    ? xmlTagText(coreXml, 'dc:creator') ?? xmlTagText(coreXml, 'creator')
    : undefined,
});

export const parseDocxXml = (
  documentXml: string,
  coreXml?: string,
  imageTargets?: Record<string, string>,
): ParsedTextBook => ({
  ...docxMetadata(coreXml),
  text: [...docxParagraphBlocks(documentXml, imageTargets)].join('\n\n'),
});

const yieldToEventLoop = (): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, 0);
  });

/**
 * Same result as parseDocxXml, but yields to the event loop every few
 * hundred paragraphs so importing a large DOCX does not freeze the UI
 * thread for the whole parse.
 */
export const parseDocxXmlAsync = async (
  documentXml: string,
  coreXml?: string,
  imageTargets?: Record<string, string>,
): Promise<ParsedTextBook> => {
  const blocks: string[] = [];
  let sinceYield = 0;
  for (const block of docxParagraphBlocks(documentXml, imageTargets)) {
    blocks.push(block);
    sinceYield++;
    if (sinceYield >= 500) {
      sinceYield = 0;
      await yieldToEventLoop();
    }
  }
  return { ...docxMetadata(coreXml), text: blocks.join('\n\n') };
};

export const parseOdtXml = (
  contentXml: string,
  metaXml?: string,
): ParsedTextBook => {
  const blocks: string[] = [];
  const blockPattern = /<(text:h|text:p)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g;
  let block: RegExpExecArray | null;
  while ((block = blockPattern.exec(contentXml))) {
    const tag = block[1];
    const inner = block[2]
      .replace(/<text:line-break\s*\/?>/g, ' ')
      .replace(/<text:s[^>]*\/>/g, ' ')
      .replace(/<[^>]+>/g, '');
    const text = collapseSpaces(decodeXmlEntities(inner));
    const imageMatch = /<draw:image[^>]*xlink:href="([^"]+)"/.exec(block[2]);
    if (text) {
      blocks.push(tag === 'text:h' ? `## ${text}` : text);
    }
    if (imageMatch) {
      blocks.push(`[[IMAGE:${imageMatch[1]}]]`);
    }
  }

  return {
    title: metaXml ? xmlTagText(metaXml, 'dc:title') : undefined,
    author: metaXml
      ? xmlTagText(metaXml, 'dc:creator') ??
        xmlTagText(metaXml, 'meta:initial-creator')
      : undefined,
    text: blocks.join('\n\n'),
  };
};

export const parseFb2Xml = (xml: string): ParsedTextBook => {
  const $ = load(xml, { xmlMode: true });
  const title =
    $('title-info book-title').first().text().trim() ||
    $('book-title').first().text().trim() ||
    undefined;
  const authorElement = $('title-info author').first();
  const author =
    [
      authorElement.find('first-name').first().text().trim(),
      authorElement.find('last-name').first().text().trim(),
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  const blocks: string[] = [];
  const walkSection = (element: unknown) => {
    const section = $(element as never);
    const heading = section.children('title').first().text().trim();
    if (heading) {
      blocks.push(`## ${heading}`);
    }
    section.children('p').each((_, paragraph) => {
      const text = collapseSpaces($(paragraph).text());
      if (text) {
        blocks.push(text);
      }
    });
    section.children('verse').each((_, verse) => {
      const text = collapseSpaces($(verse).text());
      if (text) {
        blocks.push(text);
      }
    });
    section.children('section').each((_, child) => walkSection(child));
  };

  $('body').each((_, body) => {
    $(body)
      .children('section')
      .each((_sectionIndex, section) => walkSection(section));
    if (!blocks.length) {
      $(body)
        .children('p')
        .each((_paragraphIndex, paragraph) => {
          const text = collapseSpaces($(paragraph).text());
          if (text) {
            blocks.push(text);
          }
        });
    }
  });

  return { title, author, text: blocks.join('\n\n') };
};

const RTF_SKIP_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'listtable',
  'listoverridetable',
  'rsidtbl',
  'generator',
]);

export const parseRtf = (rtf: string): ParsedTextBook => {
  const blocks: string[] = [];
  let current = '';
  let title: string | undefined;
  let author: string | undefined;
  let capture: 'title' | 'author' | null = null;
  let captureBuffer = '';
  let skipGroupDepth = 0;
  let skipNextFallbackChar = false;
  const modeStack: ('title' | 'author' | null)[] = [];

  const flushParagraph = () => {
    const text = collapseSpaces(current);
    if (text) {
      blocks.push(text);
    }
    current = '';
  };

  const appendText = (text: string) => {
    if (capture) {
      captureBuffer += text;
    } else {
      current += text;
    }
  };

  let index = 0;
  while (index < rtf.length) {
    const char = rtf[index];

    if (skipGroupDepth > 0) {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '{') {
        skipGroupDepth++;
      } else if (char === '}') {
        skipGroupDepth--;
      }
      index++;
      continue;
    }

    if (char === '{') {
      modeStack.push(capture);
      // {\*\destination ...} groups we do not understand are skipped.
      const destination = /^\{\\\*\\([a-z]+)/.exec(rtf.slice(index));
      const plainDestination = /^\{\\(fonttbl|colortbl|stylesheet)/.exec(
        rtf.slice(index),
      );
      const destinationName = destination?.[1] ?? plainDestination?.[1];
      if (
        destinationName &&
        (destination || RTF_SKIP_DESTINATIONS.has(destinationName)) &&
        destinationName !== 'generator'
      ) {
        skipGroupDepth = 1;
        modeStack.pop();
        index++;
        continue;
      }
      index++;
      continue;
    }

    if (char === '}') {
      if (capture) {
        const captured = collapseSpaces(captureBuffer);
        if (capture === 'title' && captured) {
          title = captured;
        }
        if (capture === 'author' && captured) {
          author = captured;
        }
      }
      capture = modeStack.pop() ?? null;
      captureBuffer = '';
      index++;
      continue;
    }

    if (char === '\\') {
      const next = rtf[index + 1] ?? '';
      if (next === "'") {
        const hex = rtf.slice(index + 2, index + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          appendText(String.fromCharCode(Number.parseInt(hex, 16)));
        }
        index += 4;
        skipNextFallbackChar = false;
        continue;
      }
      if ('\\{}'.includes(next)) {
        appendText(next);
        index += 2;
        continue;
      }
      const control = /^\\([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(index));
      if (control) {
        const word = control[1].toLowerCase();
        const parameter = control[2]
          ? Number.parseInt(control[2], 10)
          : undefined;
        index += control[0].length;

        if (skipNextFallbackChar) {
          skipNextFallbackChar = false;
          continue;
        }
        switch (word) {
          case 'par':
            flushParagraph();
            break;
          case 'line':
          case 'tab':
            appendText(' ');
            break;
          case 'u':
            if (parameter !== undefined) {
              appendText(
                String.fromCodePoint(
                  parameter < 0 ? parameter + 65536 : parameter,
                ),
              );
              skipNextFallbackChar = true;
            }
            break;
          case 'title':
            capture = 'title';
            captureBuffer = '';
            break;
          case 'author':
            capture = 'author';
            captureBuffer = '';
            break;
          default:
            break;
        }
        continue;
      }
      index += 2;
      continue;
    }

    if (char === '\r' || char === '\n') {
      index++;
      continue;
    }
    if (skipNextFallbackChar) {
      skipNextFallbackChar = false;
      index++;
      continue;
    }
    appendText(char);
    index++;
  }

  flushParagraph();
  return { title, author, text: blocks.join('\n\n') };
};

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'blockquote',
  'dd',
  'div',
  'dt',
  'figcaption',
  'footer',
  'header',
  'li',
  'p',
  'pre',
  'section',
  'td',
  'tr',
]);

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** Flattens HTML (MOBI/AZW content) into heading/paragraph blocks. */
export const htmlToTextBlocks = (html: string): string => {
  const $ = load(html);
  const blocks: string[] = [];

  const emit = (text: string) => {
    const collapsed = collapseSpaces(text);
    if (collapsed) {
      blocks.push(collapsed);
    }
  };

  const walk = (element: unknown, isRoot = false): void => {
    const node = element as {
      type?: string;
      tagName?: string;
      children?: unknown[];
      data?: string;
    };
    if (
      !node ||
      node.type === 'text' ||
      node.type === 'script' ||
      node.type === 'style'
    ) {
      return;
    }
    const tag = (node.tagName ?? '').toLowerCase();
    if (tag === 'script' || tag === 'style') {
      return;
    }
    const $element = $(node as never);
    if (HEADING_TAGS.has(tag)) {
      emit(`## ${$element.text()}`);
      return;
    }
    if (isRoot || BLOCK_TAGS.has(tag)) {
      let buffer = '';
      const flush = () => {
        emit(buffer);
        buffer = '';
      };
      $element.contents().each((_, child) => {
        const childNode = child as unknown as {
          type?: string;
          tagName?: string;
        };
        if (childNode.type === 'text') {
          buffer +=
            (childNode as { data?: string }).data ?? $(child as never).text();
          return;
        }
        const childTag = (childNode.tagName ?? '').toLowerCase();
        if (BLOCK_TAGS.has(childTag) || HEADING_TAGS.has(childTag)) {
          flush();
          walk(child, false);
        } else {
          buffer += $(child as never).text();
        }
      });
      flush();
      return;
    }
    $element.contents().each((_, child) => walk(child, true));
  };

  const body = $('body').get(0);
  if (body) {
    walk(body, true);
  } else {
    walk($.root().get(0), true);
  }
  return blocks.join('\n\n');
};

export const stripHtmlToText = htmlToTextBlocks;

/**
 * Calibre-style filename metadata: "(Series #3) Title - Author.ext"
 * extracts series, title and author when the document carries none.
 */
export const parseFilenameMetadata = (
  filename: string,
): { title?: string; author?: string; series?: string } => {
  const base = filename
    .replace(/\.[^.]+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) {
    return {};
  }

  let rest = base;
  let series: string | undefined;
  const seriesMatch =
    /\(([^()]*(?:#|no\.?|nº|núm\.?|book|libro|vol\.?)[^()]*)\)/i.exec(rest);
  if (seriesMatch) {
    series = seriesMatch[1].trim();
    rest = `${rest.slice(0, seriesMatch.index)} ${rest.slice(
      seriesMatch.index + seriesMatch[0].length,
    )}`
      .replace(/\s+/g, ' ')
      .trim();
  }

  let title = rest;
  let author: string | undefined;
  const parts = rest.split(/\s+-\s+/);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1].trim();
    const head = parts.slice(0, -1).join(' - ').trim();
    if (last && last.split(/\s+/).length <= 4 && head) {
      author = last;
      title = head;
    }
  }

  return { title: title || undefined, author, series };
};

/** Single-file HTML documents, following their own title/headings. */
export const parseHtmlDocument = (html: string): ParsedTextBook => {
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  const title = titleMatch
    ? decodeXmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() || undefined
    : undefined;
  return { title, text: htmlToTextBlocks(html) };
};
