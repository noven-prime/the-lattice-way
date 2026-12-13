/**
 * Cache Middleware Base
 *
 * Abstract base class for caching middleware.
 * Extend this class to implement custom caching logic.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '../types.js';

/**
 * Cache entry
 */
export interface CacheEntry<T = unknown> {
  /** Cached value */
  value: T;
  /** When the entry was created */
  createdAt: Date;
  /** When the entry expires */
  expiresAt: Date;
  /** Cache key */
  key: string;
}

/**
 * Cache middleware configuration
 */
export interface CacheMiddlewareConfig {
  /** Middleware ID (default: 'cache') */
  id?: string;
  /** Middleware name (default: 'Response Caching') */
  name?: string;
  /** Middleware priority (default: 5 - runs very early) */
  priority?: number;
  /** Default TTL in ms (default: 300000 = 5 minutes) */
  defaultTtl?: number;
  /** Actions to cache */
  cacheableActions?: string[];
  /** Per-action TTL overrides */
  actionTtl?: Record<string, number>;
}

/**
 * Abstract caching middleware
 *
 * Extend this class to implement custom caching logic.
 * The implementation must provide the storage mechanism.
 *
 * @example
 * ```typescript
 * class RedisCacheMiddleware extends CacheMiddleware {
 *   private redis: RedisClient;
 *
 *   async get<T>(key: string): Promise<CacheEntry<T> | null> {
 *     const data = await this.redis.get(key);
 *     return data ? JSON.parse(data) : null;
 *   }
 *
 *   async set<T>(key: string, value: T, ttl: number): Promise<void> {
 *     const entry: CacheEntry<T> = {
 *       value,
 *       createdAt: new Date(),
 *       expiresAt: new Date(Date.now() + ttl),
 *       key,
 *     };
 *     await this.redis.setex(key, Math.ceil(ttl / 1000), JSON.stringify(entry));
 *   }
 *
 *   async invalidate(key: string): Promise<void> {
 *     await this.redis.del(key);
 *   }
 *
 *   getCacheKey(context: ServiceContext, action: ServiceAction): string {
 *     const params = context.data.get('params');
 *     return `cache:${action.id}:${JSON.stringify(params)}`;
 *   }
 * }
 * ```
 */
export abstract class CacheMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  protected readonly config: CacheMiddlewareConfig;
  protected readonly cacheableActions: Set<string>;

  constructor(config: CacheMiddlewareConfig = {}) {
    this.id = config.id ?? 'cache';
    this.name = config.name ?? 'Response Caching';
    this.priority = config.priority ?? 5;
    this.config = {
      defaultTtl: 300000, // 5 minutes
      ...config,
    };
    this.cacheableActions = new Set(config.cacheableActions ?? []);
  }

  /**
   * Get a cached value
   */
  abstract get<T>(key: string): Promise<CacheEntry<T> | null>;

  /**
   * Set a cached value
   */
  abstract set<T>(key: string, value: T, ttl: number): Promise<void>;

  /**
   * Invalidate a cached value
   */
  abstract invalidate(key: string): Promise<void>;

  /**
   * Invalidate multiple cached values by pattern
   */
  abstract invalidatePattern?(pattern: string): Promise<void>;

  /**
   * Generate cache key for a request.
   * Override to customize key generation.
   */
  getCacheKey(context: ServiceContext, action: ServiceAction): string {
    const params = context.data.get('params');
    const paramsHash = params ? JSON.stringify(params) : '';
    return `cache:${action.id}:${paramsHash}`;
  }

  /**
   * Check if an action should be cached
   */
  protected isCacheable(action: ServiceAction): boolean {
    return this.cacheableActions.has(action.id);
  }

  /**
   * Get TTL for an action
   */
  protected getTtl(action: ServiceAction): number {
    return this.config.actionTtl?.[action.id] ?? this.config.defaultTtl!;
  }

  /**
   * Before hook - check cache for cached response
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    if (!this.isCacheable(action)) {
      return { continue: true };
    }

    const key = this.getCacheKey(context, action);
    const cached = await this.get(key);

    if (cached && cached.expiresAt > new Date()) {
      // Store cache hit info in context
      context.data.set('cacheHit', true);
      context.data.set('cacheKey', key);

      return {
        continue: false,
        response: cached.value,
      };
    }

    // Store cache key for after hook
    context.data.set('cacheKey', key);
    context.data.set('cacheHit', false);

    return { continue: true };
  }

  /**
   * After hook - cache the response
   */
  async after(
    context: ServiceContext,
    action: ServiceAction,
    result: unknown
  ): Promise<unknown> {
    if (!this.isCacheable(action)) {
      return result;
    }

    // Don't cache if we had a cache hit
    if (context.data.get('cacheHit')) {
      return result;
    }

    const key = context.data.get('cacheKey') as string;
    const ttl = this.getTtl(action);

    // Cache the result (don't await to avoid blocking response)
    this.set(key, result, ttl).catch((error) => {
      console.error('[CacheMiddleware] Failed to cache result:', error);
    });

    return result;
  }

  /**
   * Add an action to the cacheable list
   */
  addCacheableAction(actionId: string, ttl?: number): void {
    this.cacheableActions.add(actionId);
    if (ttl !== undefined) {
      if (!this.config.actionTtl) {
        this.config.actionTtl = {};
      }
      this.config.actionTtl[actionId] = ttl;
    }
  }

  /**
   * Remove an action from the cacheable list
   */
  removeCacheableAction(actionId: string): void {
    this.cacheableActions.delete(actionId);
  }
}
