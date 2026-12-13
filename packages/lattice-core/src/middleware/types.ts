/**
 * Middleware Types
 *
 * Interfaces for the service middleware framework.
 * Middleware can intercept service action execution for cross-cutting concerns
 * like authentication, audit logging, validation, rate limiting, and caching.
 */

import type { LatticeRuntime } from '../runtime/index.js';

/**
 * User context for service operations
 */
export interface ServiceUserContext {
  /** User identifier */
  userId: string;
  /** User's scope level */
  scope: string;
  /** Optional tenant identifier */
  tenantId?: string;
  /** User attributes for ABAC */
  attributes: Record<string, unknown>;
}

/**
 * Service action context passed to middleware and action handlers
 */
export interface ServiceContext {
  /** User context for the request */
  userContext: ServiceUserContext;
  /** Unique request identifier for tracing */
  requestId: string;
  /** Lattice runtime instance */
  runtime: LatticeRuntime;
  /** Additional context data (extensible) */
  data: Map<string, unknown>;
  /** Timestamp when the request started */
  startTime: number;
}

/**
 * Service action definition
 */
export interface ServiceAction<TParams = unknown, TResult = unknown> {
  /** Unique action identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Description for humans and AI */
  description: string;
  /** Action category for grouping */
  category?: string;
  /** Whether action requires authentication */
  requiresAuth?: boolean;
  /** Required scope for access */
  requiredScope?: string;
  /** The action implementation */
  execute: (params: TParams, context: ServiceContext) => Promise<TResult>;
}

/**
 * Result of middleware execution
 */
export interface MiddlewareResult {
  /** Whether to continue to the next middleware */
  continue: boolean;
  /** Optional early response (skips remaining middleware and action) */
  response?: unknown;
  /** Optional error to propagate */
  error?: Error;
}

/**
 * Service middleware interface
 *
 * Middleware can implement before, after, and onError hooks to intercept
 * service action execution. All hooks are optional.
 *
 * @example
 * ```typescript
 * class LoggingMiddleware implements ServiceMiddleware {
 *   id = 'logging';
 *   name = 'Request Logging';
 *
 *   async before(context: ServiceContext, action: ServiceAction): Promise<MiddlewareResult> {
 *     console.log(`[${context.requestId}] Executing ${action.id}`);
 *     return { continue: true };
 *   }
 *
 *   async after(context: ServiceContext, action: ServiceAction, result: unknown): Promise<unknown> {
 *     console.log(`[${context.requestId}] Completed ${action.id}`);
 *     return result;
 *   }
 * }
 * ```
 */
export interface ServiceMiddleware {
  /** Unique middleware identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Middleware priority (lower = runs first, default 100) */
  priority?: number;

  /**
   * Called before action execution.
   * Can modify context, validate request, or short-circuit execution.
   */
  before?(context: ServiceContext, action: ServiceAction): Promise<MiddlewareResult>;

  /**
   * Called after successful action execution.
   * Can transform the result or perform post-processing.
   * Returns the (potentially modified) result.
   */
  after?(context: ServiceContext, action: ServiceAction, result: unknown): Promise<unknown>;

  /**
   * Called when an error occurs during action execution.
   * Can handle, transform, or re-throw the error.
   */
  onError?(context: ServiceContext, action: ServiceAction, error: Error): Promise<void>;
}

/**
 * Middleware chain configuration
 */
export interface MiddlewareChainConfig {
  /** Middleware instances to include in the chain */
  middleware: ServiceMiddleware[];
  /** Whether to continue on middleware errors (default: false) */
  continueOnError?: boolean;
}

/**
 * Action execution options
 */
export interface ExecuteOptions<TParams = unknown> {
  /** Action parameters */
  params: TParams;
  /** Service context */
  context: ServiceContext;
}

/**
 * Action execution result
 */
export interface ExecuteResult<TResult = unknown> {
  /** Whether execution succeeded */
  success: boolean;
  /** Result data (if success) */
  result?: TResult;
  /** Error information (if failed) */
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  /** Execution duration in ms */
  duration: number;
}

/**
 * Unsubscribe function type
 */
export type Unsubscribe = () => void;
