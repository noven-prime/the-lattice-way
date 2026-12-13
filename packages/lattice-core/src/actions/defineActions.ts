/**
 * Define Actions API
 *
 * Type-safe API for defining actions within capabilities.
 * Actions are the primary interface for both UI components and AI tools.
 */

import type {
  ActionDefinition,
  ActionParamsSchema,
  ActionResultSchema,
  ActionAIConfig,
  ActionContext,
} from './types.js';
import type { AccessRequirement } from '../access/types.js';

/**
 * Action builder for fluent API
 */
export class ActionBuilder<TParams = void, TResult = void> {
  private definition: Partial<ActionDefinition<TParams, TResult>> = {};

  constructor(id: string) {
    this.definition.id = id;
  }

  /**
   * Set the action name
   */
  name(name: string): this {
    this.definition.name = name;
    return this;
  }

  /**
   * Set the action description
   */
  description(description: string): this {
    this.definition.description = description;
    return this;
  }

  /**
   * Set the parameter schema
   */
  params<T>(schema: ActionParamsSchema<T>): ActionBuilder<T, TResult> {
    (this.definition as Partial<ActionDefinition<T, TResult>>).params = schema;
    return this as unknown as ActionBuilder<T, TResult>;
  }

  /**
   * Set the result schema
   */
  result<T>(schema: ActionResultSchema<T>): ActionBuilder<TParams, T> {
    (this.definition as Partial<ActionDefinition<TParams, T>>).result = schema;
    return this as unknown as ActionBuilder<TParams, T>;
  }

  /**
   * Set access requirements
   */
  access(requirement: AccessRequirement): this {
    this.definition.access = requirement;
    return this;
  }

  /**
   * Configure AI tool settings
   */
  ai(config: ActionAIConfig<TParams, TResult>): this {
    this.definition.ai = config;
    return this;
  }

  /**
   * Attach pre-execution gates. Gate IDs are resolved by the registry's
   * GateRegistry at invocation time; a rejected gate aborts the action
   * before `execute` runs.
   */
  gates(ids: string[]): this {
    this.definition.gates = ids;
    return this;
  }

  /**
   * Set the execute function
   */
  execute(
    fn: (params: TParams, context: ActionContext) => Promise<TResult>
  ): ActionDefinition<TParams, TResult> {
    if (!this.definition.id) {
      throw new Error('Action ID is required');
    }
    if (!this.definition.name) {
      throw new Error('Action name is required');
    }
    if (!this.definition.description) {
      throw new Error('Action description is required');
    }

    return {
      id: this.definition.id,
      name: this.definition.name,
      description: this.definition.description,
      params: this.definition.params,
      result: this.definition.result,
      access: this.definition.access,
      ai: this.definition.ai,
      gates: this.definition.gates,
      execute: fn,
    } as ActionDefinition<TParams, TResult>;
  }
}

/**
 * Create a new action builder
 *
 * @example
 * ```typescript
 * const listUsers = action('listUsers')
 *   .name('List Users')
 *   .description('List users with filtering and pagination')
 *   .params({
 *     type: 'object',
 *     properties: {
 *       limit: { type: 'number', default: 10 },
 *       offset: { type: 'number', default: 0 },
 *       search: { type: 'string' },
 *     },
 *   })
 *   .result({
 *     type: 'object',
 *     properties: {
 *       users: { type: 'array', items: { type: 'object' } },
 *       total: { type: 'number' },
 *     },
 *   })
 *   .access({ scopes: ['admin', 'user-manager'] })
 *   .ai({ enabled: true, readOnly: true })
 *   .execute(async (params, context) => {
 *     // Implementation
 *     return { users: [], total: 0 };
 *   });
 * ```
 */
export function action(id: string): ActionBuilder {
  return new ActionBuilder(id);
}

/**
 * Define multiple actions at once
 *
 * Takes an object of action definitions and returns a type-safe
 * record of actions that can be registered with the ActionRegistry.
 *
 * @example
 * ```typescript
 * const userActions = defineActions({
 *   listUsers: {
 *     id: 'listUsers',
 *     name: 'List Users',
 *     description: 'List all users with optional filtering',
 *     params: {
 *       type: 'object',
 *       properties: {
 *         limit: { type: 'number', description: 'Max results', default: 10 },
 *         offset: { type: 'number', description: 'Skip results', default: 0 },
 *       },
 *     },
 *     result: {
 *       type: 'object',
 *       properties: {
 *         users: { type: 'array' },
 *         total: { type: 'number' },
 *       },
 *     },
 *     access: { scopes: ['admin', 'user-manager'] },
 *     ai: {
 *       enabled: true,
 *       readOnly: true,
 *       description: 'Retrieves a list of users. Use for queries about users.',
 *     },
 *     execute: async (params, context) => {
 *       // Implementation here
 *       return { users: [], total: 0 };
 *     },
 *   },
 *
 *   createUser: {
 *     id: 'createUser',
 *     name: 'Create User',
 *     description: 'Create a new user account',
 *     params: {
 *       type: 'object',
 *       properties: {
 *         email: { type: 'string' },
 *         name: { type: 'string' },
 *       },
 *       required: ['email', 'name'],
 *     },
 *     access: { scopes: ['admin'] },
 *     ai: {
 *       enabled: true,
 *       requiresConfirmation: true,
 *       readOnly: false,
 *     },
 *     execute: async (params, context) => {
 *       // Implementation here
 *     },
 *   },
 * });
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function defineActions<T extends Record<string, ActionDefinition<any, any>>>(
  actions: T
): T {
  // Validate each action
  for (const [key, action] of Object.entries(actions)) {
    validateActionDefinition(key, action);
  }

  return actions;
}

/**
 * Validate an action definition
 */
function validateActionDefinition(
  key: string,
  action: ActionDefinition<unknown, unknown>
): void {
  if (!action.id) {
    throw new Error(`Action "${key}" is missing required "id" field`);
  }

  if (!action.name) {
    throw new Error(`Action "${key}" is missing required "name" field`);
  }

  if (!action.description) {
    throw new Error(`Action "${key}" is missing required "description" field`);
  }

  if (!action.execute || typeof action.execute !== 'function') {
    throw new Error(`Action "${key}" is missing required "execute" function`);
  }

  // Validate params schema if provided
  if (action.params) {
    if (action.params.type !== 'object') {
      throw new Error(`Action "${key}" params schema must have type "object"`);
    }
    if (!action.params.properties || typeof action.params.properties !== 'object') {
      throw new Error(`Action "${key}" params schema must have "properties" object`);
    }
  }

  // Validate access if provided
  if (action.access) {
    if (!Array.isArray(action.access.scopes) || action.access.scopes.length === 0) {
      throw new Error(`Action "${key}" access must have non-empty "scopes" array`);
    }
  }
}

/**
 * Helper to create a params schema
 *
 * @example
 * ```typescript
 * const params = paramsSchema({
 *   properties: {
 *     name: { type: 'string', description: 'User name' },
 *     age: { type: 'number', minimum: 0 },
 *   },
 *   required: ['name'],
 * });
 * ```
 */
export function paramsSchema<T>(
  config: Omit<ActionParamsSchema<T>, 'type'>
): ActionParamsSchema<T> {
  return {
    type: 'object',
    ...config,
  };
}

/**
 * Helper to create a result schema
 *
 * @example
 * ```typescript
 * const result = resultSchema({
 *   type: 'object',
 *   properties: {
 *     id: { type: 'string' },
 *     created: { type: 'boolean' },
 *   },
 * });
 * ```
 */
export function resultSchema<T>(
  config: ActionResultSchema<T>
): ActionResultSchema<T> {
  return config;
}

/**
 * Convert actions to array format for registration
 *
 * @example
 * ```typescript
 * const actions = defineActions({ ... });
 * registry.register('capability-id', actionsToArray(actions));
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function actionsToArray<T extends Record<string, ActionDefinition<any, any>>>(
  actions: T
): ActionDefinition<unknown, unknown>[] {
  return Object.values(actions);
}

/**
 * Merge multiple action sets
 *
 * @example
 * ```typescript
 * const allActions = mergeActions(
 *   readActions,
 *   writeActions,
 *   adminActions,
 * );
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mergeActions<T extends Record<string, ActionDefinition<any, any>>[]>(
  ...actionSets: T
): Record<string, ActionDefinition<unknown, unknown>> {
  const merged: Record<string, ActionDefinition<unknown, unknown>> = {};

  for (const actions of actionSets) {
    for (const [key, action] of Object.entries(actions)) {
      if (merged[key]) {
        throw new Error(`Duplicate action key "${key}" when merging actions`);
      }
      merged[key] = action;
    }
  }

  return merged;
}
