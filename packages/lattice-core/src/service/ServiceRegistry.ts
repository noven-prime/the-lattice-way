/**
 * Service Registry
 *
 * Central registry for API service actions.
 * Actions are registered and retrieved by ID or category.
 */

import type {
  ApiServiceAction,
  ApiActionCategory,
  ServiceRegistry as IServiceRegistry,
  ServiceRegistryConfig,
} from './types.js';
import type { LatticeRuntime } from '../runtime/index.js';

/**
 * Service Registry
 *
 * Manages registration and retrieval of API service actions.
 * Actions are organized by ID and category for efficient lookup.
 *
 * @example
 * ```typescript
 * const registry = new ServiceRegistry({ runtime });
 *
 * // Register an action
 * registry.registerAction(getConfigAction);
 *
 * // Get action by ID
 * const action = registry.getAction('config.get');
 *
 * // Get all config actions
 * const configActions = registry.getActionsByCategory('config');
 * ```
 */
export class ServiceRegistry implements IServiceRegistry {
  private readonly runtime: LatticeRuntime;
  private readonly actions: Map<string, ApiServiceAction>;
  private readonly categoryIndex: Map<ApiActionCategory, Set<string>>;
  private readonly defaultAdminScope?: string;

  constructor(config: ServiceRegistryConfig) {
    this.runtime = config.runtime;
    this.defaultAdminScope = config.defaultAdminScope;
    this.actions = new Map();
    this.categoryIndex = new Map();
  }

  /**
   * Get the runtime instance
   */
  getRuntime(): LatticeRuntime {
    return this.runtime;
  }

  /**
   * Register a service action
   */
  registerAction(action: ApiServiceAction): void {
    if (this.actions.has(action.id)) {
      throw new Error(`Action '${action.id}' is already registered`);
    }

    // Apply default admin scope if action requires auth but has no scope
    if (action.requiresAuth !== false && !action.requiredScope && this.defaultAdminScope) {
      (action as ApiServiceAction).requiredScope = this.defaultAdminScope;
    }

    this.actions.set(action.id, action);

    // Add to category index
    if (!this.categoryIndex.has(action.category)) {
      this.categoryIndex.set(action.category, new Set());
    }
    this.categoryIndex.get(action.category)!.add(action.id);
  }

  /**
   * Register multiple actions at once
   */
  registerActions(actions: ApiServiceAction[]): void {
    for (const action of actions) {
      this.registerAction(action);
    }
  }

  /**
   * Get an action by ID
   */
  getAction(actionId: string): ApiServiceAction | undefined {
    return this.actions.get(actionId);
  }

  /**
   * Get all registered actions
   */
  getAllActions(): ApiServiceAction[] {
    return Array.from(this.actions.values());
  }

  /**
   * Get actions by category
   */
  getActionsByCategory(category: ApiActionCategory): ApiServiceAction[] {
    const actionIds = this.categoryIndex.get(category);
    if (!actionIds) {
      return [];
    }
    return Array.from(actionIds)
      .map((id) => this.actions.get(id)!)
      .filter(Boolean);
  }

  /**
   * Check if an action exists
   */
  hasAction(actionId: string): boolean {
    return this.actions.has(actionId);
  }

  /**
   * Unregister an action by ID
   */
  unregisterAction(actionId: string): boolean {
    const action = this.actions.get(actionId);
    if (!action) {
      return false;
    }

    this.actions.delete(actionId);

    // Remove from category index
    const categoryActions = this.categoryIndex.get(action.category);
    if (categoryActions) {
      categoryActions.delete(actionId);
      if (categoryActions.size === 0) {
        this.categoryIndex.delete(action.category);
      }
    }

    return true;
  }

  /**
   * Get all categories with registered actions
   */
  getCategories(): ApiActionCategory[] {
    return Array.from(this.categoryIndex.keys());
  }

  /**
   * Get action count
   */
  getActionCount(): number {
    return this.actions.size;
  }

  /**
   * Clear all registered actions
   */
  clear(): void {
    this.actions.clear();
    this.categoryIndex.clear();
  }
}

/**
 * Create a service registry
 */
export function createServiceRegistry(config: ServiceRegistryConfig): ServiceRegistry {
  return new ServiceRegistry(config);
}
