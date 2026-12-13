/**
 * Auth Middleware Base
 *
 * Abstract base class for authentication middleware.
 * Extend this class to implement custom authentication logic.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
  ServiceUserContext,
} from '../types.js';

/**
 * Authentication result
 */
export interface AuthResult {
  /** Whether authentication succeeded */
  authenticated: boolean;
  /** User context if authenticated */
  userContext?: ServiceUserContext;
  /** Error message if authentication failed */
  error?: string;
}

/**
 * Auth middleware configuration
 */
export interface AuthMiddlewareConfig {
  /** Middleware ID (default: 'auth') */
  id?: string;
  /** Middleware name (default: 'Authentication') */
  name?: string;
  /** Middleware priority (default: 10 - runs early) */
  priority?: number;
  /** Paths/actions that don't require authentication */
  publicActions?: string[];
}

/**
 * Abstract authentication middleware
 *
 * Extend this class to implement custom authentication logic.
 *
 * @example
 * ```typescript
 * class JwtAuthMiddleware extends AuthMiddleware {
 *   async authenticate(context: ServiceContext): Promise<AuthResult> {
 *     const token = context.data.get('authToken') as string;
 *     if (!token) {
 *       return { authenticated: false, error: 'No token provided' };
 *     }
 *
 *     try {
 *       const payload = jwt.verify(token, SECRET);
 *       return {
 *         authenticated: true,
 *         userContext: {
 *           userId: payload.sub,
 *           scope: payload.scope,
 *           tenantId: payload.tenantId,
 *           attributes: payload.attributes,
 *         },
 *       };
 *     } catch (error) {
 *       return { authenticated: false, error: 'Invalid token' };
 *     }
 *   }
 * }
 * ```
 */
export abstract class AuthMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  protected readonly publicActions: Set<string>;

  constructor(config: AuthMiddlewareConfig = {}) {
    this.id = config.id ?? 'auth';
    this.name = config.name ?? 'Authentication';
    this.priority = config.priority ?? 10;
    this.publicActions = new Set(config.publicActions ?? []);
  }

  /**
   * Implement this method to perform authentication.
   * Return the user context if authenticated, or an error if not.
   */
  abstract authenticate(context: ServiceContext): Promise<AuthResult>;

  /**
   * Before hook - performs authentication
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    // Skip auth for public actions
    if (this.publicActions.has(action.id)) {
      return { continue: true };
    }

    // Skip if action doesn't require auth
    if (action.requiresAuth === false) {
      return { continue: true };
    }

    // Perform authentication
    const result = await this.authenticate(context);

    if (!result.authenticated) {
      return {
        continue: false,
        error: new AuthenticationError(
          result.error ?? 'Authentication failed'
        ),
      };
    }

    // Update context with authenticated user
    if (result.userContext) {
      context.userContext = result.userContext;
    }

    return { continue: true };
  }

  /**
   * Add an action to the public (no-auth) list
   */
  addPublicAction(actionId: string): void {
    this.publicActions.add(actionId);
  }

  /**
   * Remove an action from the public (no-auth) list
   */
  removePublicAction(actionId: string): void {
    this.publicActions.delete(actionId);
  }

  /**
   * Check if an action is public (no-auth required)
   */
  isPublicAction(actionId: string): boolean {
    return this.publicActions.has(actionId);
  }
}

/**
 * Authentication error
 */
export class AuthenticationError extends Error {
  readonly code = 'AUTHENTICATION_ERROR';

  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}
