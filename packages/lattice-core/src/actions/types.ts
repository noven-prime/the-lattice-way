/**
 * Action Types
 *
 * Types for the viewer/action pattern.
 * Actions are operations that can be invoked by both UI components and AI tools.
 */

import type { AccessRequirement } from '../access/types.js';

/**
 * JSON Schema property definition
 */
export interface JSONSchemaProperty {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';
  description?: string;
  enum?: unknown[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  items?: JSONSchemaProperty;
  properties?: Record<string, JSONSchemaProperty>;
  required?: string[];
}

/**
 * Action parameter schema (JSON Schema compatible)
 */
export interface ActionParamsSchema<T = unknown> {
  type: 'object';
  properties: Record<string, JSONSchemaProperty>;
  required?: string[];
  description?: string;
}

/**
 * Action result schema
 */
export interface ActionResultSchema<T = unknown> {
  type: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  properties?: Record<string, JSONSchemaProperty>;
  items?: JSONSchemaProperty;
  description?: string;
}

/**
 * AI configuration for an action
 */
export interface ActionAIConfig<TParams = unknown, TResult = unknown> {
  /**
   * Whether this action is available as an AI tool.
   * Defaults to true; can be disabled at config level.
   */
  enabled?: boolean;

  /**
   * AI-specific description (more detailed for LLM understanding)
   */
  description?: string;

  /**
   * Examples for few-shot prompting
   */
  examples?: Array<{
    params: TParams;
    result: TResult;
    description: string;
  }>;

  /**
   * Hints for the AI about when to use this action
   */
  hints?: string[];

  /**
   * Whether this action requires confirmation before execution
   */
  requiresConfirmation?: boolean;

  /**
   * Whether this action is read-only (safe for autonomous use)
   */
  readOnly?: boolean;
}

/**
 * Data handler interface for action data access
 */
export interface ActionDataHandler {
  create<T>(table: string, params: { data: Record<string, unknown> }): Promise<T>;
  findOne<T>(table: string, params: { where: Record<string, unknown> }): Promise<T | null>;
  findMany<T>(table: string, params?: {
    where?: Record<string, unknown>;
    take?: number;
    skip?: number;
    orderBy?: Record<string, 'asc' | 'desc'>;
  }): Promise<T[]>;
  update<T>(table: string, params: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<T>;
  delete(table: string, params: { where: Record<string, unknown> }): Promise<void>;
}

/**
 * Capability event for emission
 */
export interface ActionCapabilityEvent {
  capability: string;
  event: string;
  payload: unknown;
}

/**
 * Action execution context
 */
export interface ActionContext {
  /**
   * Current user context
   */
  user: {
    id: string;
    scope: string;
    attributes: Record<string, unknown>;
    /** Caller's resolved permission strings (allow list), if supplied. */
    permissions?: string[];
  };

  /**
   * Controller state (read-only snapshot)
   */
  state: unknown;

  /**
   * Whether this is being invoked by AI
   */
  isAiInvocation: boolean;

  /**
   * Emit events (simple string-based)
   */
  emit: (event: string, payload: unknown) => void;

  /**
   * Access other actions
   */
  getAction: <T extends ActionDefinition>(id: string) => T['execute'] | undefined;

  /**
   * Data access handler (optional - provided by runtime)
   * Allows actions to perform database operations
   */
  data?: ActionDataHandler;

  /**
   * Emit capability events (structured)
   */
  emitEvent?: (event: ActionCapabilityEvent) => void;

  /**
   * Get setting value
   */
  getSetting?: <T>(key: string) => T | undefined;

  /**
   * Additional context extensions
   */
  extensions?: Record<string, unknown>;
}

/**
 * Action definition
 */
export interface ActionDefinition<TParams = void, TResult = void> {
  /**
   * Unique identifier for this action
   */
  id: string;

  /**
   * Human-readable name
   */
  name: string;

  /**
   * Description for humans and AI
   */
  description: string;

  /**
   * Parameter schema (JSON Schema compatible)
   */
  params?: ActionParamsSchema<TParams>;

  /**
   * Result schema
   */
  result?: ActionResultSchema<TResult>;

  /**
   * Access requirements for this action
   */
  access?: AccessRequirement;

  /**
   * AI tool configuration
   */
  ai?: ActionAIConfig<TParams, TResult>;

  /**
   * Pre-execution gate IDs. When set, the action router resolves each gate via
   * `registry.gates` and runs them before `execute`. A thrown GateError
   * rejects the action and surfaces a standardized error shape.
   */
  gates?: string[];

  /**
   * The action implementation
   */
  execute: (params: TParams, context: ActionContext) => Promise<TResult>;
}

/**
 * Action definitions map
 */
export type ActionDefinitions = Record<string, ActionDefinition<unknown, unknown>>;

/**
 * Action execution parameters
 */
export interface ActionExecutionParams<TParams = unknown> {
  /** Action ID */
  actionId: string;
  /** Action parameters */
  params: TParams;
  /** User context */
  user: {
    id: string;
    scope: string;
    attributes: Record<string, unknown>;
    /** Caller's granted permission strings (allow list). */
    permissions?: string[];
    /** Caller's explicitly denied permission strings (deny always wins). */
    deniedPermissions?: string[];
  };
  /** Whether this is an AI invocation */
  isAiInvocation?: boolean;
}

/**
 * Action execution result
 */
export interface ActionExecutionResult<TResult = unknown> {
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
 * Registered action with capability context
 */
export interface RegisteredAction extends ActionDefinition<unknown, unknown> {
  /** Capability ID */
  capabilityId: string;
  /** Feature ID (if action belongs to a feature) */
  featureId?: string;
}

/**
 * Action error with code
 */
export class ActionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'ActionError';
  }
}
