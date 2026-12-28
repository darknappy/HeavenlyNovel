const DEFAULT_TIMEOUT_MS = 30000;

export const fetchWithTimeout = async (
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
};

const sleep = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * Wraps `fetchWithTimeout` with a small number of retries for transient
 * failures (rate limits, gateway errors, timeouts). Non-retryable HTTP
 * responses are returned untouched so callers can react to them.
 */
export const fetchWithRetry = async (
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = 2,
): Promise<Response> => {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let response: Response | undefined;
    try {
      response = await fetchWithTimeout(url, init, timeoutMs);
      if (response.ok || !RETRYABLE_STATUSES.has(response.status)) {
        return response;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < retries) {
      const retryAfter = response
        ? Number(response.headers?.get?.('retry-after'))
        : Number.NaN;
      const serverWait = Number.isFinite(retryAfter)
        ? Math.min(Math.max(retryAfter, 0) * 1000, 10_000)
        : 0;
      await sleep(Math.max(Math.min(8000, 1000 * 2 ** attempt), serverWait));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
};

export const splitIntoChunks = <T>(
  items: T[],
  maxChars: number,
  getLength: (item: T) => number,
): T[][] => {
  const chunks: T[][] = [];
  let current: T[] = [];
  let currentLength = 0;

  for (const item of items) {
    const length = getLength(item);
    if (current.length > 0 && currentLength + length > maxChars) {
      chunks.push(current);
      current = [];
      currentLength = 0;
    }
    current.push(item);
    currentLength += length;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
};

export const hasTranslatableText = (text: string): boolean => {
  const trimmed = text.trim();
  if (trimmed.length < 2) {
    return false;
  }
  return /[A-Za-zÀ-ÖØ-öø-ÿ\u0400-\u04FF\u0600-\u06FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(
    trimmed,
  );
};

export const preserveWhitespace = (
  original: string,
  translated: string,
): string => {
  const leading = original.match(/^\s*/)?.[0] ?? '';
  const trailing = original.match(/\s*$/)?.[0] ?? '';
  return `${leading}${translated.trim()}${trailing}`;
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  bull: '•',
  middot: '·',
  deg: '°',
  euro: '€',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  divide: '÷',
  iexcl: '¡',
  iquest: '¿',
  ordm: 'º',
  ordf: 'ª',
  shy: '\u00ad',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  uuml: 'ü',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  Uuml: 'Ü',
};

const ENTITY_PATTERN = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi;

/**
 * Decodes the HTML entities some providers leave in their plain-text answer.
 *
 * The request is sent as plain text (cheerio already decoded the chapter), so
 * an `&quot;` in the response is an escaping artefact, not content. A single
 * pass keeps real `&amp;quot;` sequences from being decoded twice.
 */
export const decodeHtmlEntities = (text: string): string =>
  text.replace(ENTITY_PATTERN, (match, body: string) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const codePoint = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (
        !Number.isFinite(codePoint) ||
        codePoint <= 0 ||
        codePoint > 0x10ffff
      ) {
        return match;
      }
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
