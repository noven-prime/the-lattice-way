/**
 * Hono Auth Middleware
 *
 * Authentication middleware adapter for Hono.
 * Extends the base AuthMiddleware from lattice-core.
 */

import type { Context as HonoContext } from 'hono';
import {
  AuthMiddleware,
  type ServiceContext,
  type AuthResult,
  type AuthMiddlewareConfig,
  type ServiceUserContext,
} from '@the-lattice-way/core';

/**
 * Configuration for HonoAuthMiddleware
 */
export interface HonoAuthMiddlewareConfig extends AuthMiddlewareConfig {
  /** Extract token from request */
  extractToken?: (honoCtx: HonoContext) => string | undefined;
  /** Validate token and return user context */
  validateToken: (token: string, honoCtx: HonoContext) => Promise<ServiceUserContext | null>;
  /** Optional: Handle authentication failure */
  onAuthFailure?: (honoCtx: HonoContext, error: Error) => void;
}

/**
 * Extended context that includes Hono context
 */
interface HonoServiceContext extends ServiceContext {
  honoContext?: HonoContext;
}

/**
 * Hono-specific authentication middleware
 */
export class HonoAuthMiddleware extends AuthMiddleware {
  private honoConfig: HonoAuthMiddlewareConfig;

  constructor(config: HonoAuthMiddlewareConfig) {
    super(config);
    this.honoConfig = config;
  }

  /**
   * Authenticate the request using Hono context
   */
  async authenticate(context: ServiceContext): Promise<AuthResult> {
    const honoContext = (context as HonoServiceContext).honoContext;

    if (!honoContext) {
      // Fall back to default authentication if no Hono context
      return {
        authenticated: context.userContext.userId !== 'anonymous',
        userContext: context.userContext,
      };
    }

    // Extract token
    const token = this.extractToken(honoContext);

    if (!token) {
      return {
        authenticated: false,
        error: 'No authentication token provided',
      };
    }

    // Validate token
    const userContext = await this.honoConfig.validateToken(token, honoContext);

    if (!userContext) {
      return {
        authenticated: false,
        error: 'Invalid authentication token',
      };
    }

    return {
      authenticated: true,
      userContext,
    };
  }

  /**
   * Extract token from Hono context
   */
  private extractToken(honoCtx: HonoContext): string | undefined {
    if (this.honoConfig.extractToken) {
      return this.honoConfig.extractToken(honoCtx);
    }

    // Default: try Authorization header
    const authHeader = honoCtx.req.header('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.slice(7);
    }

    // Try cookie
    const tokenCookie = honoCtx.req.header('cookie')?.match(/token=([^;]+)/);
    if (tokenCookie) {
      return tokenCookie[1];
    }

    return undefined;
  }
}

/**
 * Create a Hono auth middleware with simple JWT-like validation
 */
export function createHonoAuthMiddleware(
  config: Omit<HonoAuthMiddlewareConfig, 'authenticate'>
): HonoAuthMiddleware {
  return new HonoAuthMiddleware(config);
}
