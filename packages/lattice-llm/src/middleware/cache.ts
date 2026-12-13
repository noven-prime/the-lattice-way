import { fastHashHex } from '../internal/hash.js';
import type { LlmChatOptions, LlmChatResult } from '../types.js';
import type { LlmMiddleware } from './types.js';

export interface LlmResponseCache {
  get(key: string): Promise<LlmChatResult | null>;
  set(key: string, value: LlmChatResult, ttlSec: number): Promise<void>;
}

export interface CacheMiddlewareOptions {
  cache: LlmResponseCache;
  ttlSec?: number;
  /** Only cache when this predicate returns true. */
  shouldCache?: (options: LlmChatOptions) => boolean;
}

export function cacheKey(options: LlmChatOptions, model: string): string {
  const payload = JSON.stringify({
    system: options.system ?? null,
    userMessage: options.userMessage ?? null,
    messages: options.messages ?? null,
    tools: options.tools ?? null,
    tier: options.tier ?? null,
    model,
    maxTokens: options.maxTokens ?? null,
    temperature: options.temperature ?? null,
  });
  return fastHashHex(payload);
}

export function createCacheMiddleware(opts: CacheMiddlewareOptions): LlmMiddleware {
  const ttlSec = opts.ttlSec ?? 300;
  return {
    id: 'cache',
    order: 50,
    async apply(ctx, next) {
      if (opts.shouldCache && !opts.shouldCache(ctx.options)) {
        return next(ctx.options);
      }
      const model = ctx.adapter.resolveModel(
        ctx.options.tier ?? 'balanced',
        ctx.options.model
      );
      const key = cacheKey(ctx.options, model);
      const cached = await opts.cache.get(key);
      if (cached) return cached;
      const result = await next(ctx.options);
      if (result.stopReason !== 'error') {
        await opts.cache.set(key, result, ttlSec);
      }
      return result;
    },
  };
}

export class InMemoryLlmResponseCache implements LlmResponseCache {
  private readonly store = new Map<string, { value: LlmChatResult; expiresAt: number }>();

  async get(key: string): Promise<LlmChatResult | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: LlmChatResult, ttlSec: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
  }
}
