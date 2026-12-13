/**
 * Service Layer Types
 *
 * Types for the API service layer that provides administrative
 * actions for managing lattice configuration, capabilities, and more.
 */

import type { z } from 'zod';
import type { LatticeRuntime } from '../runtime/index.js';
import type { ServiceMiddleware, ServiceContext } from '../middleware/types.js';

/**
 * Re-export ServiceContext and ServiceUserContext from middleware
 */
export type { ServiceContext, ServiceUserContext } from '../middleware/types.js';

/**
 * API service action definition
 *
 * Actions are the building blocks of the service layer.
 * Each action has an ID, metadata, schema validation, and execute function.
 */
export interface ApiServiceAction<
  // Defaults are intentionally `any` (not `unknown`): the bare `ApiServiceAction`
  // form is used for heterogeneous collections (`ApiServiceAction[]`,
  // `registerActions`). With `unknown` + invariant Zod schema params, concretely
  // typed actions are not assignable to the bare form, which breaks every
  // consumer that builds arrays of typed actions. `any` keeps the bare form
  // permissive while per-action generic instantiation preserves call-site safety.
  TParams = any,
  TResult = any,
  TParamsSchema extends z.ZodType = z.ZodType<TParams>,
  TResultSchema extends z.ZodType = z.ZodType<TResult>
> {
  /** Unique action identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Description for humans and AI */
  description: string;
  /** Action category for grouping */
  category: ApiActionCategory;
  /** Zod schema for parameter validation */
  paramsSchema: TParamsSchema;
  /** Zod schema for result validation */
  resultSchema: TResultSchema;
  /** Whether action requires authentication (default: true) */
  requiresAuth?: boolean;
  /** Required scope for access (e.g., 'admin', 'tenant-admin') */
  requiredScope?: string;
  /** Whether this action is read-only (safe for caching, AI autonomous use) */
  readOnly?: boolean;
  /** Owning capability id (for gate context). */
  capabilityId?: string;
  /**
   * Pre-execution gate IDs (v0.3.0). Adapters resolve each against
   * `registry.gates` and run them before `execute`.
   */
  gates?: string[];
  /** The action implementation */
  execute: (params: TParams, context: ServiceContext) => Promise<TResult>;
}

/**
 * Action categories for grouping and organization
 */
export type ApiActionCategory =
  | 'config'
  | 'capabilities'
  | 'ai-tools'
  | 'surfaces'
  | 'experiences'
  | 'variants'
  | 'audit'
  | 'health'
  // Allow consumer-defined categories (e.g. an app's own 'jobs', 'leads')
  // while preserving autocomplete for the built-in categories above.
  | (string & {});

/**
 * Service registry configuration
 */
export interface ServiceRegistryConfig {
  /** Lattice runtime instance */
  runtime: LatticeRuntime;
  /** Default required scope for admin actions */
  defaultAdminScope?: string;
}

/**
 * Service executor configuration
 */
export interface ServiceExecutorConfig {
  /** Service registry */
  registry: ServiceRegistry;
  /** Middleware chain */
  middleware?: ServiceMiddleware[];
  /** Whether to continue on middleware errors */
  continueOnMiddlewareError?: boolean;
}

/**
 * Service registry interface
 */
export interface ServiceRegistry {
  /** Get the runtime instance */
  getRuntime(): LatticeRuntime;
  /** Register an action */
  registerAction(action: ApiServiceAction): void;
  /** Get an action by ID */
  getAction(actionId: string): ApiServiceAction | undefined;
  /** Get all actions */
  getAllActions(): ApiServiceAction[];
  /** Get actions by category */
  getActionsByCategory(category: ApiActionCategory): ApiServiceAction[];
  /** Check if an action exists */
  hasAction(actionId: string): boolean;
}

/**
 * Action execution request
 */
export interface ActionExecutionRequest<TParams = unknown> {
  /** Action ID to execute */
  actionId: string;
  /** Action parameters */
  params: TParams;
  /** Request context */
  context: ServiceContext;
}

/**
 * Action execution response
 */
export interface ActionExecutionResponse<TResult = unknown> {
  /** Whether execution succeeded */
  success: boolean;
  /** Result data (if success) */
  data?: TResult;
  /** Error information (if failed) */
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  /** Execution metadata */
  meta?: {
    /** Execution duration in ms */
    duration: number;
    /** Action ID */
    actionId: string;
    /** Request ID */
    requestId: string;
  };
}
