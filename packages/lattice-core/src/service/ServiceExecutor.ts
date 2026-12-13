/**
 * Service Executor
 *
 * Executes service actions through the middleware chain.
 * Provides unified execution for all service adapters.
 */

import { z } from 'zod';
import type {
  ApiServiceAction,
  ServiceRegistry,
  ServiceExecutorConfig,
  ActionExecutionRequest,
  ActionExecutionResponse,
} from './types.js';
import type { ServiceContext, ServiceMiddleware } from '../middleware/types.js';
import { MiddlewareChain } from '../middleware/MiddlewareChain.js';

/**
 * Service action not found error
 */
export class ActionNotFoundError extends Error {
  readonly code = 'ACTION_NOT_FOUND';
  readonly actionId: string;

  constructor(actionId: string) {
    super(`Action '${actionId}' not found`);
    this.name = 'ActionNotFoundError';
    this.actionId = actionId;
  }
}

/**
 * Service action parameter validation error
 */
export class ActionParamsValidationError extends Error {
  readonly code = 'PARAMS_VALIDATION_ERROR';
  readonly actionId: string;
  readonly validationErrors: z.ZodIssue[];

  constructor(actionId: string, errors: z.ZodIssue[]) {
    const message = errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');
    super(`Invalid parameters for action '${actionId}': ${message}`);
    this.name = 'ActionParamsValidationError';
    this.actionId = actionId;
    this.validationErrors = errors;
  }
}

/**
 * Service Executor
 *
 * Executes service actions through middleware chain.
 * Handles parameter validation, middleware execution, and result validation.
 *
 * @example
 * ```typescript
 * const executor = new ServiceExecutor({
 *   registry,
 *   middleware: [authMiddleware, auditMiddleware],
 * });
 *
 * const result = await executor.execute({
 *   actionId: 'config.get',
 *   params: { key: 'app.name' },
 *   context: serviceContext,
 * });
 * ```
 */
export class ServiceExecutor {
  private readonly registry: ServiceRegistry;
  private readonly middlewareChain: MiddlewareChain;

  constructor(config: ServiceExecutorConfig) {
    this.registry = config.registry;
    this.middlewareChain = new MiddlewareChain({
      middleware: config.middleware ?? [],
      continueOnError: config.continueOnMiddlewareError ?? false,
    });
  }

  /**
   * Execute a service action
   */
  async execute<TParams = unknown, TResult = unknown>(
    request: ActionExecutionRequest<TParams>
  ): Promise<ActionExecutionResponse<TResult>> {
    const { actionId, params, context } = request;
    const startTime = Date.now();
    const requestId = context.requestId;

    try {
      // Get action from registry
      const action = this.registry.getAction(actionId);
      if (!action) {
        throw new ActionNotFoundError(actionId);
      }

      // Validate parameters
      const paramsResult = action.paramsSchema.safeParse(params);
      if (!paramsResult.success) {
        throw new ActionParamsValidationError(actionId, paramsResult.error.issues);
      }

      // Store validated params in context for middleware
      context.data.set('params', paramsResult.data);
      context.data.set('action', action);

      // Create service action for middleware chain
      const serviceAction = {
        id: action.id,
        name: action.name,
        description: action.description,
        requiresAuth: action.requiresAuth ?? true,
        requiredScope: action.requiredScope,
        readOnly: action.readOnly ?? false,
        execute: async (validatedParams: TParams, ctx: ServiceContext) => {
          return action.execute(validatedParams, ctx);
        },
      };

      // Execute through middleware chain
      const result = await this.middlewareChain.execute(serviceAction, {
        params: paramsResult.data as TParams,
        context,
      });

      if (!result.success) {
        return {
          success: false,
          error: result.error,
          meta: {
            duration: Date.now() - startTime,
            actionId,
            requestId,
          },
        };
      }

      // Validate result (if result schema exists)
      if (action.resultSchema) {
        const resultValidation = action.resultSchema.safeParse(result.result);
        if (!resultValidation.success) {
          console.warn(
            `[ServiceExecutor] Result validation failed for ${actionId}:`,
            resultValidation.error.issues
          );
          // Still return the result, but log warning
        }
      }

      return {
        success: true,
        data: result.result as TResult,
        meta: {
          duration: result.duration,
          actionId,
          requestId,
        },
      };
    } catch (error) {
      const err = error as Error & { code?: string; details?: unknown };
      return {
        success: false,
        error: {
          code: err.code ?? 'EXECUTION_ERROR',
          message: err.message,
          details: err.details,
        },
        meta: {
          duration: Date.now() - startTime,
          actionId,
          requestId,
        },
      };
    }
  }

  /**
   * Get all available actions for introspection
   */
  getAvailableActions(): ApiServiceAction[] {
    return this.registry.getAllActions();
  }

  /**
   * Add middleware to the chain
   */
  addMiddleware(middleware: ServiceMiddleware): void {
    this.middlewareChain.add(middleware);
  }

  /**
   * Remove middleware from the chain
   */
  removeMiddleware(middlewareId: string): boolean {
    return this.middlewareChain.remove(middlewareId);
  }

  /**
   * Check if the executor has a specific middleware
   */
  hasMiddleware(middlewareId: string): boolean {
    return this.middlewareChain.has(middlewareId);
  }

  /**
   * Get the service registry
   */
  getRegistry(): ServiceRegistry {
    return this.registry;
  }
}

/**
 * Create a service executor
 */
export function createServiceExecutor(config: ServiceExecutorConfig): ServiceExecutor {
  return new ServiceExecutor(config);
}
