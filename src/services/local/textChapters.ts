/**
 * Splits plain text extracted from a local book file (PDF, TXT, DOCX, MOBI…)
 * into reading chapters.
 *
 * Real books mark their chapters with heading lines ("Capítulo 12: …",
 * "Chapter 3", an all-caps title, or a `##` heading emitted by the document
 * parsers). When at least one such heading exists the text is cut there;
 * otherwise it falls back to paragraph-sized parts so the reader never gets
 * one giant chapter. Table-of-contents pages (dot leaders, page numbers,
 * one tiny "chapter" per line) are rejected so they do not shatter the book.
 */

export interface LocalTextChapter {
  name: string;
  text: string;
}

export interface SplitTextChaptersOptions {
  partName?: (count: number) => string;
  frontMatterName?: string;
  maxCharsPerPart?: number;
}

const DEFAULT_CHARS_PER_PART = 6000;
const MIN_TEXT_LENGTH = 50;

export const EXPLICIT_HEADING =
  /^(?:cap[ií]tulo|chapter|cap|parte|part|volumen|volume|vol|libro|book|secci[oó]n|section|pr[oó]logo|ep[ií]logo|introducci[oó]n|prefacio|prologue|epilogue|ap[eé]ndice|appendix|interludio|interlude|posfacio|afterword|conclusi[oó]n|conclusion|nota del autor|nota de la autora|nota del autor|author'?s note)\b[:.\s#-]*([0-9]{1,5}|[IVXLCDM]{1,7})?\s*[:.\-]?\s*(.*)$/i;

const DOT_LEADER = /(?:\.\s*){2,}|…{2,}|\.{3,}/;

const cleanHeading = (value: string): string =>
  value.replace(/\s+/g, ' ').trim().slice(0, 120);

const isAllCapsHeading = (line: string): boolean => {
  if (line.length < 4 || line.length > 90) {
    return false;
  }
  const letters = line.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  if (letters.length < 4) {
    return false;
  }
  const upper = letters.replace(/[^A-ZÁÉÍÓÚÜÑ]/g, '');
  return upper.length / letters.length >= 0.8;
};

interface HeadingCandidate {
  lineIndex: number;
  name: string;
  dotLeader: boolean;
}

const detectHeadings = (lines: string[]): HeadingCandidate[] => {
  const candidates: HeadingCandidate[] = [];

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.length > 120) {
      return;
    }
    const previousBlank = index === 0 || lines[index - 1].trim() === '';
    const nextLine = lines[index + 1]?.trim() ?? '';
    const nextBlank = nextLine === '';

    const markdown = /^#{1,3}\s+(.+)$/.exec(line);
    if (markdown) {
      candidates.push({
        lineIndex: index,
        name: cleanHeading(markdown[1]),
        dotLeader: false,
      });
      return;
    }

    const explicit = EXPLICIT_HEADING.exec(line);
    if (explicit && (previousBlank || index === 0)) {
      // A heading line follows a paragraph break (or opens the text); a line
      // starting mid-paragraph that merely mentions "capítulo 3" is text.
      if (/[,;:]\s*$/.test(line)) {
        return;
      }
      candidates.push({
        lineIndex: index,
        name: cleanHeading(line),
        dotLeader: DOT_LEADER.test(line),
      });
      return;
    }

    if (
      previousBlank &&
      (nextBlank || nextLine.length > 60) &&
      !/[,;:]\s*$/.test(line) &&
      isAllCapsHeading(line)
    ) {
      candidates.push({
        lineIndex: index,
        name: cleanHeading(line),
        dotLeader: false,
      });
    }
  });

  return candidates;
};

/** Joins the wrapped visual lines of a paragraph back into flowing text. */
export const joinWrappedLines = (paragraph: string): string => {
  const lines = paragraph
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  let result = '';
  for (const line of lines) {
    if (!result) {
      result = line;
      continue;
    }
    // "palabra-\nque" continues the same word across lines.
    const hyphenatedWord =
      /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]-$/.test(result) && /^[a-záéíóúüñ]/.test(line);
    result = hyphenatedWord
      ? `${result.slice(0, -1)}${line}`
      : `${result} ${line}`;
  }
  return result.replace(/[ \t]+/g, ' ').trim();
};

/** Paragraphs of a text block, with wrapped lines joined into flowing text. */
export const splitTextIntoParagraphs = (text: string): string[] =>
  text
    .split(/\n{2,}/)
    .map(joinWrappedLines)
    .filter(Boolean);

const chunkByParagraphs = (
  text: string,
  partName: (count: number) => string,
  maxChars: number,
): LocalTextChapter[] => {
  const paragraphs = splitTextIntoParagraphs(text);
  const units =
    paragraphs.length >= 2
      ? paragraphs
      : text
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean);

  const chapters: LocalTextChapter[] = [];
  let current: string[] = [];
  let currentLength = 0;
  let part = 1;

  const flush = () => {
    const body = current.join('\n\n').trim();
    if (body) {
      chapters.push({ name: partName(part), text: body });
      part++;
    }
    current = [];
    currentLength = 0;
  };

  for (const unit of units) {
    if (currentLength > 0 && currentLength + unit.length > maxChars) {
      flush();
    }
    if (unit.length > maxChars * 2) {
      // A single huge unit (no paragraph breaks anywhere): cut it at the
      // last sentence/space boundary near the limit instead of emitting an
      // unreadable mega-chapter.
      let rest = unit;
      while (rest.length > maxChars) {
        let end = rest.lastIndexOf('. ', maxChars);
        if (end < maxChars / 2) {
          end = rest.lastIndexOf(' ', maxChars);
        }
        if (end < 1) {
          end = maxChars;
        }
        current.push(rest.slice(0, end + 1).trim());
        flush();
        rest = rest.slice(end + 1).trim();
      }
      if (rest) {
        current.push(rest);
        currentLength = rest.length;
      }
      continue;
    }
    current.push(unit);
    currentLength += unit.length + 2;
  }
  flush();
  return chapters;
};

export const splitTextChapters = (
  rawText: string,
  options: SplitTextChaptersOptions = {},
): LocalTextChapter[] => {
  const partName = options.partName ?? (count => `Part ${count}`);
  const text = rawText.replace(/\f/g, '\n\n').replace(/\r\n?/g, '\n').trim();
  if (text.length < MIN_TEXT_LENGTH) {
    return [];
  }

  const lines = text.split('\n');
  const candidates = detectHeadings(lines);
  const usable = candidates.filter(candidate => !candidate.dotLeader);
  const dotLeaderCount = candidates.length - usable.length;

  const buildSegments = (headingList: HeadingCandidate[]) =>
    headingList.map((candidate, index) => {
      const end =
        index + 1 < headingList.length
          ? headingList[index + 1].lineIndex
          : lines.length;
      return {
        name: candidate.name,
        body: lines
          .slice(candidate.lineIndex + 1, end)
          .join('\n')
          .trim(),
      };
    });

  let segments = usable.length ? buildSegments(usable) : [];

  // A table of contents looks like many headings in a row, each followed by
  // little more than a page number. Reject that shape instead of emitting
  // hundreds of empty "chapters".
  const tinyBodies = segments.filter(
    segment => segment.body.length < 80,
  ).length;
  const looksLikeToc =
    usable.length >= 3 &&
    (dotLeaderCount >= usable.length / 2 ||
      tinyBodies >= Math.ceil(segments.length * 0.8));

  if (!usable.length || looksLikeToc) {
    return chunkByParagraphs(
      text,
      partName,
      options.maxCharsPerPart ?? DEFAULT_CHARS_PER_PART,
    );
  }

  // Merge headings with (almost) no body into the next chapter's name:
  // "Libro I" followed by "Capítulo 1" followed by the actual text.
  const merged: { name: string; body: string }[] = [];
  let pendingNames: string[] = [];
  for (const segment of segments) {
    if (segment.body.length < 25 && segment !== segments[segments.length - 1]) {
      pendingNames.push(segment.name);
      continue;
    }
    merged.push({
      name: [...pendingNames, segment.name].join(' — ').slice(0, 160),
      body: segment.body,
    });
    pendingNames = [];
  }
  if (pendingNames.length && merged.length) {
    const last = merged[merged.length - 1];
    last.body = `${last.body}\n\n${pendingNames.join('\n')}`.trim();
  }
  segments = merged.filter(segment => segment.body.length > 0);

  const firstHeadingLine = usable[0].lineIndex;
  const frontMatter = lines.slice(0, firstHeadingLine).join('\n').trim();
  const chapters: LocalTextChapter[] = [];

  if (frontMatter.length > 400) {
    chapters.push({
      name: options.frontMatterName ?? partName(1),
      text: frontMatter,
    });
  } else if (frontMatter && segments.length) {
    segments[0] = {
      ...segments[0],
      body: `${frontMatter}\n\n${segments[0].body}`.trim(),
    };
  }

  for (const segment of segments) {
    chapters.push({ name: segment.name, text: segment.body });
  }

  return chapters.length ? chapters : chunkByParagraphs(text, partName, 6000);
};
