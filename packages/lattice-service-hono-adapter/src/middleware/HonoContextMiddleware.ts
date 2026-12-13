/**
 * Hono Context Middleware
 *
 * Adds Hono request context to the service context.
 * This allows other middleware and actions to access Hono-specific features.
 */

import type { Context as HonoContext } from 'hono';
import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '@the-lattice-way/core';

/**
 * Extended service context with Hono context
 */
export interface HonoServiceContext extends ServiceContext {
  /** The Hono request context */
  honoContext: HonoContext;
  /** Request metadata extracted from Hono */
  requestMeta: {
    method: string;
    path: string;
    userAgent?: string;
    ipAddress?: string;
    origin?: string;
    referer?: string;
  };
}

/**
 * Configuration for HonoContextMiddleware
 */
export interface HonoContextMiddlewareConfig {
  /** Extract IP address from request (handles proxies) */
  extractIpAddress?: (honoCtx: HonoContext) => string | undefined;
}

/**
 * Middleware that enriches service context with Hono request information
 */
export class HonoContextMiddleware implements ServiceMiddleware {
  readonly id = 'hono-context';
  readonly name = 'Hono Context Middleware';
  readonly priority = 1000; // Run very early

  private config: HonoContextMiddlewareConfig;

  constructor(config: HonoContextMiddlewareConfig = {}) {
    this.config = config;
  }

  /**
   * Add Hono context to service context
   */
  async before(
    context: ServiceContext,
    _action: ServiceAction
  ): Promise<MiddlewareResult> {
    // Check if honoContext was already added
    const honoContext = (context as HonoServiceContext).honoContext;

    if (honoContext) {
      // Extract request metadata
      const requestMeta = this.extractRequestMeta(honoContext);
      (context as HonoServiceContext).requestMeta = requestMeta;
    }

    return { continue: true };
  }

  /**
   * Extract request metadata from Hono context
   */
  private extractRequestMeta(honoCtx: HonoContext): HonoServiceContext['requestMeta'] {
    return {
      method: honoCtx.req.method,
      path: honoCtx.req.path,
      userAgent: honoCtx.req.header('user-agent'),
      ipAddress: this.extractIpAddress(honoCtx),
      origin: honoCtx.req.header('origin'),
      referer: honoCtx.req.header('referer'),
    };
  }

  /**
   * Extract IP address, handling common proxy headers
   */
  private extractIpAddress(honoCtx: HonoContext): string | undefined {
    if (this.config.extractIpAddress) {
      return this.config.extractIpAddress(honoCtx);
    }

    // Check common proxy headers
    const xForwardedFor = honoCtx.req.header('x-forwarded-for');
    if (xForwardedFor) {
      // Take the first IP in the chain (original client)
      return xForwardedFor.split(',')[0].trim();
    }

    const xRealIp = honoCtx.req.header('x-real-ip');
    if (xRealIp) {
      return xRealIp;
    }

    // Hono doesn't directly expose the connection IP
    // In production, this should come from proxy headers
    return undefined;
  }
}

/**
 * Create Hono context middleware
 */
export function createHonoContextMiddleware(
  config?: HonoContextMiddlewareConfig
): HonoContextMiddleware {
  return new HonoContextMiddleware(config);
}

/**
 * Helper to wrap service context with Hono context
 */
export function withHonoContext(
  context: ServiceContext,
  honoContext: HonoContext
): HonoServiceContext {
  return {
    ...context,
    honoContext,
    requestMeta: {
      method: honoContext.req.method,
      path: honoContext.req.path,
      userAgent: honoContext.req.header('user-agent'),
      origin: honoContext.req.header('origin'),
      referer: honoContext.req.header('referer'),
    },
  };
}
