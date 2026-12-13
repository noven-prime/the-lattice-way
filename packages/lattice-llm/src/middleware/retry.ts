import type { LlmMiddleware } from './types.js';

export interface RetryMiddlewareOptions {
  maxAttempts?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  /** Status codes that trigger a retry. Default: 429, 500, 502, 503, 504, 529. */
  retryStatusCodes?: number[];
}

const DEFAULT_RETRY_STATUSES = [429, 500, 502, 503, 504, 529];

function isRetryable(err: unknown, codes: number[]): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { status?: number; statusCode?: number; code?: string };
  const status = anyErr.status ?? anyErr.statusCode;
  if (status && codes.includes(status)) return true;
  if (anyErr.code && ['ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH'].includes(anyErr.code)) {
    return true;
  }
  return false;
}

export function createRetryMiddleware(
  opts: RetryMiddlewareOptions = {}
): LlmMiddleware {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const initialDelayMs = opts.initialDelayMs ?? 500;
  const maxDelayMs = opts.maxDelayMs ?? 8000;
  const codes = opts.retryStatusCodes ?? DEFAULT_RETRY_STATUSES;

  return {
    id: 'retry',
    order: 70,
    async apply(ctx, next) {
      let lastErr: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          return await next(ctx.options);
        } catch (err) {
          lastErr = err;
          if (attempt === maxAttempts || !isRetryable(err, codes)) throw err;
          const base = Math.min(maxDelayMs, initialDelayMs * 2 ** (attempt - 1));
          const jitter = Math.random() * base * 0.25;
          await new Promise((r) => setTimeout(r, base + jitter));
        }
      }
      throw lastErr;
    },
  };
}
