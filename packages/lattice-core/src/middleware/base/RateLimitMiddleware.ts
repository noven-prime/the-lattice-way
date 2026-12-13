/**
 * Rate Limit Middleware Base
 *
 * Abstract base class for rate limiting middleware.
 * Extend this class to implement custom rate limiting logic.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '../types.js';

/**
 * Rate limit check result
 */
export interface RateLimitResult {
  /** Whether the request is allowed */
  allowed: boolean;
  /** Current request count in the window */
  current: number;
  /** Maximum allowed requests in the window */
  limit: number;
  /** Time until the rate limit resets (ms) */
  resetIn: number;
  /** Time when the rate limit resets */
  resetAt: Date;
}

/**
 * Rate limit middleware configuration
 */
export interface RateLimitMiddlewareConfig {
  /** Middleware ID (default: 'rate-limit') */
  id?: string;
  /** Middleware name (default: 'Rate Limiting') */
  name?: string;
  /** Middleware priority (default: 15 - runs after auth, before validation) */
  priority?: number;
  /** Default requests per window */
  defaultLimit?: number;
  /** Default window duration in ms (default: 60000 = 1 minute) */
  defaultWindow?: number;
  /** Actions to exclude from rate limiting */
  excludeActions?: string[];
  /** Per-action rate limit overrides */
  actionLimits?: Record<string, { limit: number; window?: number }>;
}

/**
 * Abstract rate limiting middleware
 *
 * Extend this class to implement custom rate limiting logic.
 * The implementation must provide the storage mechanism for tracking requests.
 *
 * @example
 * ```typescript
 * class RedisRateLimitMiddleware extends RateLimitMiddleware {
 *   private redis: RedisClient;
 *
 *   async checkRateLimit(key: string, limit: number, window: number): Promise<RateLimitResult> {
 *     const current = await this.redis.incr(key);
 *     if (current === 1) {
 *       await this.redis.expire(key, Math.ceil(window / 1000));
 *     }
 *     const ttl = await this.redis.ttl(key);
 *
 *     return {
 *       allowed: current <= limit,
 *       current,
 *       limit,
 *       resetIn: ttl * 1000,
 *       resetAt: new Date(Date.now() + ttl * 1000),
 *     };
 *   }
 *
 *   getRateLimitKey(context: ServiceContext, action: ServiceAction): string {
 *     return `rate:${context.userContext.userId}:${action.id}`;
 *   }
 * }
 * ```
 */
export abstract class RateLimitMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  protected readonly config: RateLimitMiddlewareConfig;
  protected readonly excludeActions: Set<string>;

  constructor(config: RateLimitMiddlewareConfig = {}) {
    this.id = config.id ?? 'rate-limit';
    this.name = config.name ?? 'Rate Limiting';
    this.priority = config.priority ?? 15;
    this.config = {
      defaultLimit: 100,
      defaultWindow: 60000,
      ...config,
    };
    this.excludeActions = new Set(config.excludeActions ?? []);
  }

  /**
   * Implement this method to check and update the rate limit.
   * Should increment the counter and return the current state.
   */
  abstract checkRateLimit(
    key: string,
    limit: number,
    window: number
  ): Promise<RateLimitResult>;

  /**
   * Get the rate limit key for a request.
   * Override to customize key generation (e.g., per-user, per-tenant, per-IP).
   */
  getRateLimitKey(context: ServiceContext, action: ServiceAction): string {
    // Default: rate limit per user per action
    return `rate:${context.userContext.userId}:${action.id}`;
  }

  /**
   * Get the rate limit for an action
   */
  protected getLimit(action: ServiceAction): { limit: number; window: number } {
    const override = this.config.actionLimits?.[action.id];
    return {
      limit: override?.limit ?? this.config.defaultLimit!,
      window: override?.window ?? this.config.defaultWindow!,
    };
  }

  /**
   * Before hook - checks rate limit
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    if (this.excludeActions.has(action.id)) {
      return { continue: true };
    }

    const key = this.getRateLimitKey(context, action);
    const { limit, window } = this.getLimit(action);
    const result = await this.checkRateLimit(key, limit, window);

    // Store rate limit info in context for response headers
    context.data.set('rateLimit', result);

    if (!result.allowed) {
      return {
        continue: false,
        error: new RateLimitExceededError(
          `Rate limit exceeded. Try again in ${Math.ceil(result.resetIn / 1000)} seconds.`,
          result
        ),
      };
    }

    return { continue: true };
  }

  /**
   * After hook - can add rate limit headers to response
   */
  async after(
    context: ServiceContext,
    action: ServiceAction,
    result: unknown
  ): Promise<unknown> {
    // Rate limit info is stored in context for adapters to use
    return result;
  }

  /**
   * Set rate limit for a specific action
   */
  setActionLimit(actionId: string, limit: number, window?: number): void {
    if (!this.config.actionLimits) {
      this.config.actionLimits = {};
    }
    this.config.actionLimits[actionId] = { limit, window };
  }

  /**
   * Exclude an action from rate limiting
   */
  excludeAction(actionId: string): void {
    this.excludeActions.add(actionId);
  }
}

/**
 * Rate limit exceeded error
 */
export class RateLimitExceededError extends Error {
  readonly code = 'RATE_LIMIT_EXCEEDED';
  readonly rateLimitInfo: RateLimitResult;

  constructor(message: string, rateLimitInfo: RateLimitResult) {
    super(message);
    this.name = 'RateLimitExceededError';
    this.rateLimitInfo = rateLimitInfo;
  }
}
