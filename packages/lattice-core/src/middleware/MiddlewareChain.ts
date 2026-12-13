/**
 * Middleware Chain
 *
 * Executes middleware in order, handling before/after/onError hooks.
 * Provides the execution engine for service actions with middleware support.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareChainConfig,
  ExecuteOptions,
  ExecuteResult,
  MiddlewareResult,
} from './types.js';

/**
 * Middleware execution error
 */
export class MiddlewareError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly middlewareId: string,
    public readonly phase: 'before' | 'after' | 'onError',
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'MiddlewareError';
  }
}

/**
 * Middleware Chain
 *
 * Manages and executes a chain of middleware for service actions.
 * Middleware are executed in priority order (lower priority = runs first).
 *
 * @example
 * ```typescript
 * const chain = new MiddlewareChain({
 *   middleware: [authMiddleware, auditMiddleware, validationMiddleware],
 * });
 *
 * const result = await chain.execute(action, {
 *   params: { id: '123' },
 *   context: serviceContext,
 * });
 * ```
 */
export class MiddlewareChain {
  private readonly middleware: ServiceMiddleware[];
  private readonly continueOnError: boolean;

  constructor(config: MiddlewareChainConfig) {
    // Sort middleware by priority (lower = runs first)
    this.middleware = [...config.middleware].sort(
      (a, b) => (a.priority ?? 100) - (b.priority ?? 100)
    );
    this.continueOnError = config.continueOnError ?? false;
  }

  /**
   * Execute an action through the middleware chain
   */
  async execute<TParams, TResult>(
    action: ServiceAction<TParams, TResult>,
    options: ExecuteOptions<TParams>
  ): Promise<ExecuteResult<TResult>> {
    const { params, context } = options;
    const startTime = Date.now();

    // Cast action to base type for middleware calls
    const baseAction = action as ServiceAction;

    try {
      // Phase 1: Execute before hooks
      const beforeResult = await this.executeBefore(context, baseAction);
      if (!beforeResult.continue) {
        // Short-circuit: return early response or error
        if (beforeResult.error) {
          throw beforeResult.error;
        }
        return {
          success: true,
          result: beforeResult.response as TResult,
          duration: Date.now() - startTime,
        };
      }

      // Phase 2: Execute the action
      let result: TResult = await action.execute(params, context);

      // Phase 3: Execute after hooks (in reverse order)
      result = (await this.executeAfter(context, baseAction, result)) as TResult;

      return {
        success: true,
        result,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      // Phase 4: Execute onError hooks
      await this.executeOnError(context, baseAction, error as Error);

      const err = error as Error & { code?: string; details?: unknown };
      return {
        success: false,
        error: {
          code: err.code ?? 'EXECUTION_ERROR',
          message: err.message,
          details: err.details,
        },
        duration: Date.now() - startTime,
      };
    }
  }

  /**
   * Execute before hooks in order
   */
  private async executeBefore(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    for (const mw of this.middleware) {
      if (mw.before) {
        try {
          const result = await mw.before(context, action);
          if (!result.continue) {
            return result;
          }
        } catch (error) {
          if (!this.continueOnError) {
            throw new MiddlewareError(
              'MIDDLEWARE_BEFORE_ERROR',
              `Middleware ${mw.id} before hook failed: ${(error as Error).message}`,
              mw.id,
              'before',
              error as Error
            );
          }
          // Log and continue if continueOnError is true
          console.error(`[MiddlewareChain] ${mw.id} before hook error:`, error);
        }
      }
    }
    return { continue: true };
  }

  /**
   * Execute after hooks in reverse order
   */
  private async executeAfter(
    context: ServiceContext,
    action: ServiceAction,
    result: unknown
  ): Promise<unknown> {
    let currentResult = result;

    // Execute in reverse order
    for (let i = this.middleware.length - 1; i >= 0; i--) {
      const mw = this.middleware[i];
      if (mw.after) {
        try {
          currentResult = await mw.after(context, action, currentResult);
        } catch (error) {
          if (!this.continueOnError) {
            throw new MiddlewareError(
              'MIDDLEWARE_AFTER_ERROR',
              `Middleware ${mw.id} after hook failed: ${(error as Error).message}`,
              mw.id,
              'after',
              error as Error
            );
          }
          // Log and continue if continueOnError is true
          console.error(`[MiddlewareChain] ${mw.id} after hook error:`, error);
        }
      }
    }

    return currentResult;
  }

  /**
   * Execute onError hooks
   */
  private async executeOnError(
    context: ServiceContext,
    action: ServiceAction,
    error: Error
  ): Promise<void> {
    for (const mw of this.middleware) {
      if (mw.onError) {
        try {
          await mw.onError(context, action, error);
        } catch (handlerError) {
          // Log error handler errors but don't propagate
          console.error(
            `[MiddlewareChain] ${mw.id} onError hook failed:`,
            handlerError
          );
        }
      }
    }
  }

  /**
   * Add middleware to the chain
   */
  add(middleware: ServiceMiddleware): void {
    this.middleware.push(middleware);
    // Re-sort by priority
    this.middleware.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  }

  /**
   * Remove middleware from the chain by ID
   */
  remove(middlewareId: string): boolean {
    const index = this.middleware.findIndex((m) => m.id === middlewareId);
    if (index !== -1) {
      this.middleware.splice(index, 1);
      return true;
    }
    return false;
  }

  /**
   * Get all middleware in the chain
   */
  getMiddleware(): readonly ServiceMiddleware[] {
    return this.middleware;
  }

  /**
   * Check if middleware exists in the chain
   */
  has(middlewareId: string): boolean {
    return this.middleware.some((m) => m.id === middlewareId);
  }
}

/**
 * Create a middleware chain from an array of middleware
 */
export function createMiddlewareChain(
  middleware: ServiceMiddleware[],
  options?: { continueOnError?: boolean }
): MiddlewareChain {
  return new MiddlewareChain({
    middleware,
    continueOnError: options?.continueOnError,
  });
}
