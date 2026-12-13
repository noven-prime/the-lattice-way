/**
 * Scope Manager
 *
 * Manages hierarchical scope types and instances.
 * Supports scope hierarchies like: root → account → tenant → user
 */

import type { ScopeContext, ScopeTypeConfig } from '../types/index.js';

/**
 * Registered scope instance with parent linkage
 */
interface ScopeInstance {
  scope: ScopeContext;
  parent?: ScopeContext;
}

/**
 * Scope Manager
 *
 * Handles registration and resolution of scope hierarchies.
 */
export class ScopeManager {
  private readonly scopeTypes: Map<string, ScopeTypeConfig> = new Map();
  private readonly scopeInstances: Map<string, ScopeInstance> = new Map();

  /**
   * Register a scope type
   *
   * @example
   * ```ts
   * manager.registerScopeType('root', { level: 0 });
   * manager.registerScopeType('account', { parent: 'root', level: 1 });
   * manager.registerScopeType('tenant', { parent: 'account', level: 2 });
   * manager.registerScopeType('user', { parent: 'tenant', level: 3 });
   * ```
   */
  registerScopeType(type: string, config: ScopeTypeConfig): void {
    if (config.parent && !this.scopeTypes.has(config.parent)) {
      throw new Error(
        `Cannot register scope type "${type}": parent "${config.parent}" is not registered`
      );
    }

    this.scopeTypes.set(type, config);
  }

  /**
   * Get a scope type configuration
   */
  getScopeType(type: string): ScopeTypeConfig | undefined {
    return this.scopeTypes.get(type);
  }

  /**
   * Check if a scope type is registered
   */
  hasScopeType(type: string): boolean {
    return this.scopeTypes.has(type);
  }

  /**
   * Get all registered scope types
   */
  getScopeTypes(): Map<string, ScopeTypeConfig> {
    return new Map(this.scopeTypes);
  }

  /**
   * Register a scope instance
   *
   * @example
   * ```ts
   * manager.registerScopeInstance({ type: 'account', id: 'acc-123' });
   * manager.registerScopeInstance(
   *   { type: 'tenant', id: 'tenant-456' },
   *   { type: 'account', id: 'acc-123' }
   * );
   * ```
   */
  registerScopeInstance(scope: ScopeContext, parent?: ScopeContext): void {
    if (!this.scopeTypes.has(scope.type)) {
      throw new Error(`Scope type "${scope.type}" is not registered`);
    }

    const typeConfig = this.scopeTypes.get(scope.type)!;

    // Validate parent relationship
    if (typeConfig.parent) {
      if (!parent) {
        throw new Error(
          `Scope type "${scope.type}" requires a parent of type "${typeConfig.parent}"`
        );
      }
      if (parent.type !== typeConfig.parent) {
        throw new Error(
          `Invalid parent type "${parent.type}" for scope type "${scope.type}". Expected "${typeConfig.parent}"`
        );
      }
    }

    const key = this.getScopeKey(scope);
    this.scopeInstances.set(key, { scope, parent });
  }

  /**
   * Get a scope instance
   */
  getScopeInstance(scope: ScopeContext): ScopeInstance | undefined {
    return this.scopeInstances.get(this.getScopeKey(scope));
  }

  /**
   * Check if a scope instance is registered
   */
  hasScopeInstance(scope: ScopeContext): boolean {
    return this.scopeInstances.has(this.getScopeKey(scope));
  }

  /**
   * List every registered scope instance of a given type (v0.3.0).
   *
   * Used by ScheduleRunner and other framework primitives that need to fan
   * out across every instance of a scope type (e.g. every 'user').
   */
  getInstancesByType(type: string): ScopeContext[] {
    const out: ScopeContext[] = [];
    for (const inst of this.scopeInstances.values()) {
      if (inst.scope.type === type) out.push(inst.scope);
    }
    return out;
  }

  /**
   * Stream scope instances of a given type in batches (v0.3.0).
   *
   * Currently backed by the in-memory map; future versions may delegate to a
   * ScopeInstanceProvider for DB-backed enumeration.
   */
  async *streamInstancesByType(
    type: string,
    batchSize = 100
  ): AsyncIterable<ScopeContext[]> {
    const all = this.getInstancesByType(type);
    for (let i = 0; i < all.length; i += batchSize) {
      yield all.slice(i, i + batchSize);
    }
  }

  /**
   * Get ancestors of a scope (from immediate parent to root)
   *
   * @returns Array of ancestor scopes, ordered from immediate parent to root
   */
  getScopeAncestors(scope: ScopeContext): ScopeContext[] {
    const ancestors: ScopeContext[] = [];
    let current = this.getScopeInstance(scope);

    while (current?.parent) {
      ancestors.push(current.parent);
      current = this.getScopeInstance(current.parent);
    }

    return ancestors;
  }

  /**
   * Get the full scope chain (from root to the given scope)
   *
   * @returns Array of scopes, ordered from root to the given scope
   */
  getScopeChain(scope: ScopeContext): ScopeContext[] {
    const ancestors = this.getScopeAncestors(scope);
    return [...ancestors.reverse(), scope];
  }

  /**
   * Check if one scope is a descendant of another
   */
  isScopeDescendant(ancestor: ScopeContext, descendant: ScopeContext): boolean {
    const ancestorKey = this.getScopeKey(ancestor);
    const descendants = this.getScopeAncestors(descendant);
    return descendants.some((s) => this.getScopeKey(s) === ancestorKey);
  }

  /**
   * Check if one scope is an ancestor of another
   */
  isScopeAncestor(ancestor: ScopeContext, descendant: ScopeContext): boolean {
    return this.isScopeDescendant(ancestor, descendant);
  }

  /**
   * Get the level of a scope type (0 for root)
   */
  getScopeLevel(type: string): number {
    const config = this.scopeTypes.get(type);
    return config?.level ?? -1;
  }

  /**
   * Compare two scope types by level
   *
   * @returns negative if a < b, 0 if equal, positive if a > b
   */
  compareScopeTypes(typeA: string, typeB: string): number {
    const levelA = this.getScopeLevel(typeA);
    const levelB = this.getScopeLevel(typeB);
    return levelA - levelB;
  }

  /**
   * Get the root scope type
   */
  getRootScopeType(): string | undefined {
    for (const [type, config] of this.scopeTypes) {
      if (config.level === 0) {
        return type;
      }
    }
    return undefined;
  }

  /**
   * Get the parent type for a scope type
   */
  getParentScopeType(type: string): string | undefined {
    return this.scopeTypes.get(type)?.parent;
  }

  /**
   * Get child scope types for a given type
   */
  getChildScopeTypes(type: string): string[] {
    const children: string[] = [];
    for (const [childType, config] of this.scopeTypes) {
      if (config.parent === type) {
        children.push(childType);
      }
    }
    return children;
  }

  /**
   * Clear all scope instances (but keep type definitions)
   */
  clearInstances(): void {
    this.scopeInstances.clear();
  }

  /**
   * Clear everything
   */
  clear(): void {
    this.scopeTypes.clear();
    this.scopeInstances.clear();
  }

  /**
   * Generate a unique key for a scope
   */
  private getScopeKey(scope: ScopeContext): string {
    return `${scope.type}:${scope.id}`;
  }
}
