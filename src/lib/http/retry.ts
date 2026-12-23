import "server-only";

export interface RetryFetchOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
}

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Execute fetch with per-attempt AbortController timeout and bounded exponential
 * backoff + jitter on transient 429/5xx or network errors. Never retries 4xx auth/input errors.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options?: RetryFetchOptions,
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.baseDelayMs ?? 400;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (
        !response.ok &&
        RETRYABLE_STATUS_CODES.has(response.status) &&
        attempt < maxRetries
      ) {
        const delay =
          baseDelayMs * 2 ** attempt + Math.round(Math.random() * 150);
        await sleep(delay);
        continue;
      }

      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        const delay =
          baseDelayMs * 2 ** attempt + Math.round(Math.random() * 150);
        await sleep(delay);
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Upstream HTTP request failed after retries.");
}
