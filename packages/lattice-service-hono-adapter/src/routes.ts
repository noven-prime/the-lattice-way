/**
 * Lattice Service Routes for Hono
 *
 * Creates HTTP routes from the Lattice service layer.
 */

import { Hono } from 'hono';
import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import type {
  ServiceRegistry,
  ServiceExecutor,
  ApiServiceAction,
  ServiceUserContext,
  ServiceContext,
  LatticeRuntime,
  ExecutionContext,
} from '@the-lattice-way/core';
import { GateError } from '@the-lattice-way/core';

/**
 * Configuration for creating Lattice routes
 */
export interface CreateLatticeRoutesConfig {
  /** Service registry with registered actions */
  registry: ServiceRegistry;
  /** Service executor for running actions */
  executor: ServiceExecutor;
  /** Lattice runtime instance */
  runtime: LatticeRuntime;
  /** Base path for the API routes (default: '/api/lattice') */
  basePath?: string;
  /** Custom user context extractor */
  extractUserContext?: (c: Context) => Promise<ServiceUserContext>;
  /** Custom error handler */
  onError?: (error: Error, c: Context) => globalThis.Response | Promise<globalThis.Response>;
}

/**
 * Default user context extractor
 */
async function defaultExtractUserContext(c: Context): Promise<ServiceUserContext> {
  // Try to get user info from common patterns
  const userId = c.req.header('x-user-id') ?? 'anonymous';
  const tenantId = c.req.header('x-tenant-id');
  const scope = c.req.header('x-user-scope') ?? 'guest';

  return {
    userId,
    tenantId,
    scope,
    attributes: {},
  };
}

/**
 * Default error handler
 */
function defaultErrorHandler(error: Error, c: Context): globalThis.Response {
  const errorCode = (error as { code?: string }).code ?? 'INTERNAL_ERROR';
  const statusCode = getStatusCodeForError(errorCode);

  return c.json(
    {
      success: false,
      error: {
        code: errorCode,
        message: error.message,
      },
    },
    statusCode as ErrorStatusCode
  );
}

/** HTTP statuses that error responses use. */
type ErrorStatusCode = 400 | 401 | 403 | 404 | 422 | 429 | 500;

/**
 * Map error codes to HTTP status codes
 */
function getStatusCodeForError(code: string): number {
  const statusMap: Record<string, number> = {
    ACTION_NOT_FOUND: 404,
    VALIDATION_ERROR: 400,
    ACTION_PARAMS_VALIDATION: 400,
    PARAMS_VALIDATION_ERROR: 400,
    AUTHENTICATION_ERROR: 401,
    ACCESS_DENIED: 403,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFIG_NOT_FOUND: 404,
    CAPABILITY_NOT_FOUND: 404,
    SURFACE_NOT_FOUND: 404,
    EXPERIENCE_NOT_FOUND: 404,
    AI_TOOL_NOT_FOUND: 404,
    RATE_LIMIT_EXCEEDED: 429,
    GATE_REJECTED: 422,
    GATE_NOT_REGISTERED: 500,
    GATE_INTERNAL_ERROR: 500,
  };

  return statusMap[code] ?? 500;
}

/**
 * Create Hono routes for the Lattice service layer
 */
export function createLatticeRoutes(config: CreateLatticeRoutesConfig): Hono {
  const {
    registry,
    executor,
    runtime,
    basePath = '/api/lattice',
    extractUserContext = defaultExtractUserContext,
    onError = defaultErrorHandler,
  } = config;

  const app = new Hono();

  // Get all registered actions
  const actions = registry.getAllActions();

  // Create routes for each action
  for (const action of actions) {
    const routePath = `${basePath}/${action.id.replace(/\./g, '/')}`;

    if (action.readOnly) {
      // GET for read-only actions
      app.get(routePath, async (c) => {
        return handleAction(action, c, executor, runtime, extractUserContext, onError, true);
      });
    }

    // POST for all actions (also supports read-only via POST)
    app.post(routePath, async (c) => {
      return handleAction(action, c, executor, runtime, extractUserContext, onError, false);
    });
  }

  // List all available actions
  app.get(`${basePath}/actions`, (c) => {
    const actionList = actions.map((action) => ({
      id: action.id,
      name: action.name,
      description: action.description,
      category: action.category,
      readOnly: action.readOnly,
      requiresAuth: action.requiresAuth,
      requiredScope: action.requiredScope,
    }));

    return c.json({
      success: true,
      data: {
        actions: actionList,
        total: actionList.length,
      },
    });
  });

  // Health check endpoint
  app.get(`${basePath}/health`, (c) => {
    return c.json({
      success: true,
      data: {
        status: 'ok',
        timestamp: new Date().toISOString(),
      },
    });
  });

  return app;
}

/**
 * Handle an action request
 */
async function handleAction(
  action: ApiServiceAction,
  c: Context,
  executor: ServiceExecutor,
  runtime: LatticeRuntime,
  extractUserContext: (c: Context) => Promise<ServiceUserContext>,
  onError: (error: Error, c: Context) => globalThis.Response | Promise<globalThis.Response>,
  isGet: boolean
): Promise<globalThis.Response> {
  try {
    // Extract user context
    const userContext = await extractUserContext(c);

    // Get request ID
    const requestId = c.req.header('x-request-id') ?? randomUUID();

    // Parse params
    let params: unknown;
    if (isGet) {
      // For GET requests, parse query params
      const query = c.req.query();
      params = parseQueryParams(query);
    } else {
      // For POST requests, parse JSON body
      try {
        params = await c.req.json();
      } catch {
        params = {};
      }
    }

    // Build service context
    const context: ServiceContext = {
      userContext,
      requestId,
      runtime,
      data: new Map(),
      startTime: Date.now(),
    };

    // Evaluate pre-action gates (v0.3.0). Gates run after access/ai checks
    // performed elsewhere and before the executor middleware chain runs.
    if (action.gates?.length) {
      const executionContext: ExecutionContext = {
        scope: {
          type: userContext.scope ?? 'guest',
          id: userContext.tenantId ?? userContext.userId ?? 'anonymous',
        },
        permissions: extractPermissions(userContext),
        userId: userContext.userId,
      };
      try {
        await runtime.gates.runGates(action.gates, {
          capabilityId: action.capabilityId ?? '',
          actionId: action.id,
          params,
          executionContext,
          registry: runtime,
        });
      } catch (err) {
        if (err instanceof GateError) {
          return onError(
            Object.assign(
              new Error(err.message),
              { code: 'GATE_REJECTED', gateId: err.gateId, detail: err.detail }
            ),
            c
          );
        }
        throw err;
      }
    }

    // Execute the action
    const result = await executor.execute({
      actionId: action.id,
      params,
      context,
    });

    if (result.success) {
      return c.json({
        success: true,
        data: result.data,
      });
    } else {
      // A failed action is not necessarily a server fault: map the error code
      // to the matching status (400 for bad params, 403 for access denied,
      // 404 for unknown ids, and so on) and fall back to 500 for unknown codes.
      const code = result.error?.code ?? 'EXECUTION_ERROR';
      return c.json(
        {
          success: false,
          error: {
            code,
            message: result.error?.message ?? 'Action execution failed',
            ...(result.error?.details !== undefined ? { details: result.error.details } : {}),
          },
        },
        getStatusCodeForError(code) as ErrorStatusCode
      );
    }
  } catch (error) {
    return onError(error as Error, c);
  }
}

/**
 * Extract the caller's resolved permission strings from the user context, if
 * the application's `extractUserContext` populated them (either directly on the
 * context as `permissions` or under `attributes.permissions`). Returns an empty
 * list when none were resolved.
 */
function extractPermissions(userContext: ServiceUserContext): string[] {
  const direct = (userContext as { permissions?: unknown }).permissions;
  if (Array.isArray(direct)) {
    return direct.filter((p): p is string => typeof p === 'string');
  }
  const fromAttributes = (userContext.attributes as { permissions?: unknown } | undefined)
    ?.permissions;
  if (Array.isArray(fromAttributes)) {
    return fromAttributes.filter((p): p is string => typeof p === 'string');
  }
  return [];
}

/**
 * Parse query params into an object
 */
function parseQueryParams(query: Record<string, string>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(query)) {
    // Try to parse as JSON for complex types
    try {
      result[key] = JSON.parse(value);
    } catch {
      // Keep as string if not valid JSON
      result[key] = value;
    }
  }

  return result;
}

/**
 * Create a route group for a specific category
 */
export function createCategoryRoutes(
  config: CreateLatticeRoutesConfig,
  category: string
): Hono {
  const {
    registry,
    executor,
    runtime,
    basePath = '/api/lattice',
    extractUserContext = defaultExtractUserContext,
    onError = defaultErrorHandler,
  } = config;

  const app = new Hono();

  // Get actions for this category
  const actions = registry.getActionsByCategory(category as 'config' | 'capabilities' | 'ai-tools' | 'surfaces' | 'experiences' | 'variants' | 'audit' | 'health');

  // Create routes for each action
  for (const action of actions) {
    // Use just the action name after the category prefix
    const actionName = action.id.split('.').slice(1).join('/');
    const routePath = `${basePath}/${category}/${actionName}`;

    if (action.readOnly) {
      app.get(routePath, async (c) => {
        return handleAction(action, c, executor, runtime, extractUserContext, onError, true);
      });
    }

    app.post(routePath, async (c) => {
      return handleAction(action, c, executor, runtime, extractUserContext, onError, false);
    });
  }

  return app;
}
