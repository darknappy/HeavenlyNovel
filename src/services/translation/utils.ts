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
  retries = 3,
): Promise<Response> => {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetchWithTimeout(url, init, timeoutMs);
      if (response.ok || !RETRYABLE_STATUSES.has(response.status)) {
        return response;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < retries) {
      await sleep(Math.min(8000, 1000 * 2 ** attempt));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError));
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
