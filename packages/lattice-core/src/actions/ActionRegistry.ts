/**
 * Action Registry
 *
 * Central registry for managing actions across capabilities.
 * Replaces the handler-based pattern with a unified action system
 * that supports both UI invocation and AI tool integration.
 */

import type { AccessContext, AccessRequirement } from '../access/types.js';
import type { AccessEngine } from '../access/AccessEngine.js';
import type {
  ActionDefinition,
  ActionContext,
  ActionExecutionParams,
  ActionExecutionResult,
  RegisteredAction,
  ActionError,
  ActionDataHandler,
} from './types.js';

/**
 * Action registry configuration
 */
export interface ActionRegistryConfig {
  /**
   * Access engine for permission checks
   */
  accessEngine: AccessEngine;

  /**
   * Whether to validate parameters against schema
   */
  validateParams?: boolean;

  /**
   * Default-deny mode. When true, an action with no `access` requirement is
   * rejected (fail-closed) instead of being allowed for any caller. Actions
   * intended to be open must declare `access: { public: true }`.
   * Defaults to false to preserve backward-compatible (permissive) behavior.
   */
  defaultDeny?: boolean;

  /**
   * Custom error handler
   */
  onError?: (error: ActionError, actionId: string) => void;

  /**
   * Data handler for action data access
   */
  dataHandler?: ActionDataHandler;
}

/**
 * Action subscription callback
 */
export type ActionSubscriptionCallback = (event: ActionRegistryEvent) => void;

/**
 * Action registry events
 */
export type ActionRegistryEvent =
  | { type: 'action_registered'; action: RegisteredAction }
  | { type: 'action_unregistered'; actionId: string; capabilityId: string }
  | { type: 'action_executed'; actionId: string; duration: number; success: boolean }
  | { type: 'action_error'; actionId: string; error: ActionError }
  | {
      type: 'access_decision';
      actionId: string;
      allowed: boolean;
      reason: string;
      userId: string;
    };

/**
 * Unsubscribe function
 */
export type Unsubscribe = () => void;

/**
 * Action filter options
 */
export interface ActionFilterOptions {
  /**
   * Filter by capability ID
   */
  capabilityId?: string;

  /**
   * Filter by feature ID
   */
  featureId?: string;

  /**
   * Filter by AI enablement
   */
  aiEnabled?: boolean;

  /**
   * Filter by read-only status
   */
  readOnly?: boolean;

  /**
   * Access context for filtering by permissions
   */
  accessContext?: AccessContext;
}

/**
 * Action Registry
 *
 * Manages action registration, lookup, and execution.
 *
 * @example
 * ```typescript
 * const registry = new ActionRegistry({ accessEngine });
 *
 * // Register actions from a capability
 * registry.register('user-management', [
 *   {
 *     id: 'listUsers',
 *     name: 'List Users',
 *     description: 'List all users with filtering',
 *     params: { type: 'object', properties: { ... } },
 *     execute: async (params, context) => { ... },
 *   },
 * ]);
 *
 * // Execute an action
 * const result = await registry.execute({
 *   actionId: 'user-management:listUsers',
 *   params: { limit: 10 },
 *   user: { id: 'user-1', scope: 'admin', attributes: {} },
 * });
 * ```
 */
export class ActionRegistry {
  private readonly actions = new Map<string, RegisteredAction>();
  private readonly capabilityActions = new Map<string, Set<string>>();
  private readonly subscribers = new Set<ActionSubscriptionCallback>();
  private readonly accessEngine: AccessEngine;
  private readonly validateParams: boolean;
  private readonly defaultDeny: boolean;
  private readonly onError?: (error: ActionError, actionId: string) => void;
  private readonly dataHandler?: ActionDataHandler;

  constructor(config: ActionRegistryConfig) {
    this.accessEngine = config.accessEngine;
    this.validateParams = config.validateParams ?? true;
    this.defaultDeny = config.defaultDeny ?? false;
    this.onError = config.onError;
    this.dataHandler = config.dataHandler;
  }

  /**
   * Register actions for a capability.
   *
   * @param capabilityId - The capability ID
   * @param actions - Array of action definitions
   * @param featureId - Optional feature ID for feature-specific actions
   */
  register(
    capabilityId: string,
    actions: ActionDefinition<unknown, unknown>[],
    featureId?: string
  ): void {
    // Initialize capability action set if needed
    if (!this.capabilityActions.has(capabilityId)) {
      this.capabilityActions.set(capabilityId, new Set());
    }

    const capabilityActionSet = this.capabilityActions.get(capabilityId)!;

    for (const action of actions) {
      // Create fully qualified action ID
      const fullActionId = this.getFullActionId(capabilityId, action.id, featureId);

      // Check for duplicate registration
      if (this.actions.has(fullActionId)) {
        console.warn(
          `Action "${fullActionId}" is already registered. Overwriting.`
        );
      }

      // Create registered action with capability context
      const registeredAction: RegisteredAction = {
        ...action,
        capabilityId,
        featureId,
      };

      // Store the action
      this.actions.set(fullActionId, registeredAction);
      capabilityActionSet.add(fullActionId);

      // Notify subscribers
      this.notify({ type: 'action_registered', action: registeredAction });
    }
  }

  /**
   * Unregister all actions for a capability.
   *
   * @param capabilityId - The capability ID
   */
  unregister(capabilityId: string): void {
    const actionIds = this.capabilityActions.get(capabilityId);
    if (!actionIds) return;

    for (const actionId of actionIds) {
      this.actions.delete(actionId);
      this.notify({
        type: 'action_unregistered',
        actionId,
        capabilityId,
      });
    }

    this.capabilityActions.delete(capabilityId);
  }

  /**
   * Execute an action.
   *
   * @param params - Execution parameters
   * @returns Execution result
   */
  async execute<TParams = unknown, TResult = unknown>(
    params: ActionExecutionParams<TParams>
  ): Promise<ActionExecutionResult<TResult>> {
    const startTime = performance.now();

    try {
      // Get the action
      const action = this.actions.get(params.actionId);
      if (!action) {
        return {
          success: false,
          error: {
            code: 'ACTION_NOT_FOUND',
            message: `Action "${params.actionId}" not found`,
          },
          duration: performance.now() - startTime,
        };
      }

      // Access control decision.
      if (action.access) {
        const accessContext: AccessContext = {
          userScope: params.user.scope,
          permissions: params.user.permissions ?? [],
          deniedPermissions: params.user.deniedPermissions,
          attributes: {
            user: params.user.attributes,
            tenant: {},
            session: {},
            custom: {},
          },
        };

        const accessResult = this.accessEngine.checkAccess(
          accessContext,
          action.access
        );

        this.notify({
          type: 'access_decision',
          actionId: params.actionId,
          allowed: accessResult.allowed,
          reason: accessResult.reason,
          userId: params.user.id,
        });

        if (!accessResult.allowed) {
          return {
            success: false,
            error: {
              code: 'ACCESS_DENIED',
              message: `Access denied: ${accessResult.reason}`,
              details: accessResult.details,
            },
            duration: performance.now() - startTime,
          };
        }
      } else if (this.defaultDeny) {
        // Fail-closed: an action with no access policy is denied.
        this.notify({
          type: 'access_decision',
          actionId: params.actionId,
          allowed: false,
          reason: 'no_access_policy',
          userId: params.user.id,
        });

        return {
          success: false,
          error: {
            code: 'ACCESS_DENIED',
            message: 'Access denied: no_access_policy',
            details: `Action "${params.actionId}" has no access requirement and the registry is in default-deny mode. Declare an \`access\` policy (use \`{ public: true }\` for intentionally open actions).`,
          },
          duration: performance.now() - startTime,
        };
      }

      // Validate parameters if enabled and schema exists
      if (this.validateParams && action.params) {
        const validationResult = this.validateActionParams(
          params.params,
          action.params
        );
        if (!validationResult.valid) {
          return {
            success: false,
            error: {
              code: 'INVALID_PARAMS',
              message: 'Invalid action parameters',
              details: validationResult.errors,
            },
            duration: performance.now() - startTime,
          };
        }
      }

      // Build action context
      const context: ActionContext = {
        user: params.user,
        state: undefined, // Will be set by capability controller if available
        isAiInvocation: params.isAiInvocation ?? false,
        emit: (event, payload) => {
          // Event emission will be wired up by the runtime
          console.debug(`Action emitted event: ${event}`, payload);
        },
        getAction: <T extends ActionDefinition>(id: string) => {
          const targetAction = this.actions.get(id);
          return targetAction?.execute as T['execute'] | undefined;
        },
        data: this.dataHandler,
      };

      // Execute the action
      const result = await action.execute(params.params, context);

      const duration = performance.now() - startTime;

      // Notify subscribers of successful execution
      this.notify({
        type: 'action_executed',
        actionId: params.actionId,
        duration,
        success: true,
      });

      return {
        success: true,
        result: result as TResult,
        duration,
      };
    } catch (error) {
      const duration = performance.now() - startTime;

      // Handle ActionError specifically
      if (error instanceof Error && error.name === 'ActionError') {
        const actionError = error as unknown as {
          code: string;
          message: string;
          details?: unknown;
        };

        this.notify({
          type: 'action_error',
          actionId: params.actionId,
          error: actionError as ActionError,
        });

        if (this.onError) {
          this.onError(actionError as ActionError, params.actionId);
        }

        return {
          success: false,
          error: {
            code: actionError.code,
            message: actionError.message,
            details: actionError.details,
          },
          duration,
        };
      }

      // Handle generic errors
      const genericError = {
        code: 'EXECUTION_ERROR',
        message: error instanceof Error ? error.message : 'Unknown error',
        details: error,
      };

      this.notify({
        type: 'action_error',
        actionId: params.actionId,
        error: genericError as ActionError,
      });

      if (this.onError) {
        this.onError(genericError as ActionError, params.actionId);
      }

      return {
        success: false,
        error: genericError,
        duration,
      };
    }
  }

  /**
   * Get an action by ID.
   *
   * @param actionId - The full action ID
   * @returns The registered action or undefined
   */
  getAction(actionId: string): RegisteredAction | undefined {
    return this.actions.get(actionId);
  }

  /**
   * Get all actions matching filter criteria.
   *
   * @param options - Filter options
   * @returns Array of matching actions
   */
  getActions(options?: ActionFilterOptions): RegisteredAction[] {
    let actions = Array.from(this.actions.values());

    if (!options) {
      return actions;
    }

    // Filter by capability
    if (options.capabilityId) {
      actions = actions.filter(
        (a) => a.capabilityId === options.capabilityId
      );
    }

    // Filter by feature
    if (options.featureId) {
      actions = actions.filter((a) => a.featureId === options.featureId);
    }

    // Filter by AI enablement
    if (options.aiEnabled !== undefined) {
      actions = actions.filter(
        (a) => (a.ai?.enabled ?? true) === options.aiEnabled
      );
    }

    // Filter by read-only status
    if (options.readOnly !== undefined) {
      actions = actions.filter(
        (a) => (a.ai?.readOnly ?? false) === options.readOnly
      );
    }

    // Filter by access permissions
    if (options.accessContext) {
      actions = actions.filter((a) => {
        if (!a.access) return true;
        const result = this.accessEngine.checkAccess(
          options.accessContext!,
          a.access
        );
        return result.allowed;
      });
    }

    return actions;
  }

  /**
   * Get all actions available as AI tools.
   *
   * @param accessContext - Access context for permission filtering
   * @returns Array of AI-enabled actions
   */
  getAITools(accessContext: AccessContext): RegisteredAction[] {
    return this.getActions({
      aiEnabled: true,
      accessContext,
    });
  }

  /**
   * Get all registered capability IDs.
   */
  getCapabilities(): string[] {
    return Array.from(this.capabilityActions.keys());
  }

  /**
   * Subscribe to registry events.
   *
   * @param callback - Event callback
   * @returns Unsubscribe function
   */
  subscribe(callback: ActionSubscriptionCallback): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  /**
   * Create a fully qualified action ID.
   */
  private getFullActionId(
    capabilityId: string,
    actionId: string,
    featureId?: string
  ): string {
    if (featureId) {
      return `${capabilityId}:${featureId}:${actionId}`;
    }
    return `${capabilityId}:${actionId}`;
  }

  /**
   * Validate action parameters against schema.
   * Basic validation - can be extended with a full JSON Schema validator.
   */
  private validateActionParams(
    params: unknown,
    schema: { type: 'object'; properties: Record<string, unknown>; required?: unknown[] }
  ): { valid: boolean; errors?: string[] } {
    const errors: string[] = [];

    // Check if params is an object
    if (typeof params !== 'object' || params === null) {
      if (schema.required && schema.required.length > 0) {
        errors.push('Parameters must be an object');
        return { valid: false, errors };
      }
      return { valid: true };
    }

    const paramObj = params as Record<string, unknown>;

    // Check required fields
    if (schema.required) {
      for (const required of schema.required) {
        if (!(required as string in paramObj)) {
          errors.push(`Missing required parameter: ${required}`);
        }
      }
    }

    // Basic type validation for properties
    for (const [key, value] of Object.entries(paramObj)) {
      const propSchema = schema.properties[key] as
        | { type: string; minimum?: number; maximum?: number }
        | undefined;
      if (!propSchema) continue;

      const actualType = Array.isArray(value) ? 'array' : typeof value;
      if (
        propSchema.type !== actualType &&
        !(propSchema.type === 'null' && value === null)
      ) {
        errors.push(
          `Parameter "${key}" expected type "${propSchema.type}" but got "${actualType}"`
        );
      }

      // Numeric constraints
      if (propSchema.type === 'number' && typeof value === 'number') {
        if (propSchema.minimum !== undefined && value < propSchema.minimum) {
          errors.push(
            `Parameter "${key}" must be >= ${propSchema.minimum}`
          );
        }
        if (propSchema.maximum !== undefined && value > propSchema.maximum) {
          errors.push(
            `Parameter "${key}" must be <= ${propSchema.maximum}`
          );
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  /**
   * Notify all subscribers of an event.
   */
  private notify(event: ActionRegistryEvent): void {
    for (const callback of this.subscribers) {
      try {
        callback(event);
      } catch (error) {
        console.error('Error in action registry subscriber:', error);
      }
    }
  }
}
