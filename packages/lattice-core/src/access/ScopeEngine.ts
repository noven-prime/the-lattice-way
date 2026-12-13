/**
 * Scope Engine
 *
 * Manages hierarchical scope evaluation with support for custom scopes.
 * Scopes are ordered from highest privilege to lowest (e.g., system-admin → guest).
 *
 * Key features:
 * - Hierarchical scope checking (higher scopes can access lower scope resources)
 * - Custom scopes with inheritance and granting rules
 * - Scope relationship queries
 */

import type {
  ScopeHierarchy,
  CustomScopeDefinition,
} from './types.js';

/**
 * Scope Engine
 *
 * Evaluates scope access based on a configured hierarchy.
 *
 * @example
 * ```typescript
 * const engine = new ScopeEngine({
 *   hierarchy: ['system-admin', 'account-admin', 'tenant-admin', 'user', 'guest'],
 *   relationships: {
 *     'system-admin': ['account-admin'],
 *     'account-admin': ['tenant-admin'],
 *     'tenant-admin': ['user'],
 *     'user': ['guest'],
 *   },
 *   custom: [
 *     { scope: 'billing-admin', inherits: ['user'], grantedBy: ['account-admin'] },
 *   ],
 * });
 *
 * engine.hasScope('system-admin', 'user'); // true - system-admin can access user resources
 * engine.hasScope('user', 'system-admin'); // false - user cannot access admin resources
 * ```
 */
export class ScopeEngine {
  private readonly hierarchy: string[];
  private readonly relationships: Record<string, string[]>;
  private readonly customScopes: Map<string, CustomScopeDefinition>;
  private readonly scopeIndex: Map<string, number>;

  constructor(config: ScopeHierarchy) {
    this.hierarchy = config.hierarchy;
    this.relationships = config.relationships;
    this.customScopes = new Map();
    this.scopeIndex = new Map();

    // Build scope index for O(1) level lookups
    this.hierarchy.forEach((scope, index) => {
      this.scopeIndex.set(scope, index);
    });

    // Register custom scopes
    if (config.custom) {
      for (const custom of config.custom) {
        this.customScopes.set(custom.scope, custom);
      }
    }
  }

  /**
   * Check if a user's scope satisfies a required scope.
   *
   * A scope satisfies another if:
   * 1. They are the same scope (direct match)
   * 2. The user's scope is higher in the hierarchy (inherited)
   * 3. The user's scope inherits from a scope that satisfies (custom scope inheritance)
   *
   * @param userScope - The user's current scope
   * @param requiredScope - The scope required for access
   * @returns true if userScope satisfies requiredScope
   */
  hasScope(userScope: string, requiredScope: string): boolean {
    // Direct match
    if (userScope === requiredScope) {
      return true;
    }

    // Check hierarchy (lower index = higher privilege)
    const userLevel = this.getScopeLevel(userScope);
    const requiredLevel = this.getScopeLevel(requiredScope);

    // If both are in the standard hierarchy, compare levels
    if (userLevel >= 0 && requiredLevel >= 0) {
      return userLevel <= requiredLevel;
    }

    // Check if userScope is a custom scope
    const customScope = this.customScopes.get(userScope);
    if (customScope) {
      // Custom scope inherits from other scopes
      for (const inherited of customScope.inherits) {
        if (this.hasScope(inherited, requiredScope)) {
          return true;
        }
      }
    }

    // Check if requiredScope is a custom scope and userScope can grant it
    const requiredCustom = this.customScopes.get(requiredScope);
    if (requiredCustom) {
      // Check if userScope can grant this custom scope
      for (const grantor of requiredCustom.grantedBy) {
        if (this.hasScope(userScope, grantor)) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Get the level of a scope in the hierarchy.
   *
   * @param scope - The scope to look up
   * @returns The level (0 = highest privilege), or -1 if not in hierarchy
   */
  getScopeLevel(scope: string): number {
    return this.scopeIndex.get(scope) ?? -1;
  }

  /**
   * Check if a scope exists in the hierarchy or as a custom scope.
   */
  isValidScope(scope: string): boolean {
    return this.scopeIndex.has(scope) || this.customScopes.has(scope);
  }

  /**
   * Get the direct children of a scope.
   */
  getChildren(scope: string): string[] {
    return this.relationships[scope] ?? [];
  }

  /**
   * Get all descendants of a scope (recursive children).
   */
  getDescendants(scope: string): string[] {
    const descendants: string[] = [];
    const visited = new Set<string>();

    const visit = (current: string) => {
      if (visited.has(current)) return;
      visited.add(current);

      const children = this.getChildren(current);
      for (const child of children) {
        descendants.push(child);
        visit(child);
      }
    };

    visit(scope);
    return descendants;
  }

  /**
   * Get all ancestors of a scope (scopes higher in hierarchy).
   */
  getAncestors(scope: string): string[] {
    const level = this.getScopeLevel(scope);
    if (level < 0) {
      // Check if it's a custom scope
      const custom = this.customScopes.get(scope);
      if (custom) {
        // Return scopes that can grant this custom scope
        return [...custom.grantedBy];
      }
      return [];
    }

    // Return all scopes with lower index (higher privilege)
    return this.hierarchy.slice(0, level);
  }

  /**
   * Get the root (highest privilege) scope.
   */
  getRootScope(): string | undefined {
    return this.hierarchy[0];
  }

  /**
   * Get all scopes that can grant a custom scope.
   */
  getGrantors(customScope: string): string[] {
    const custom = this.customScopes.get(customScope);
    return custom?.grantedBy ?? [];
  }

  /**
   * Get all scopes that a custom scope inherits from.
   */
  getInheritedScopes(customScope: string): string[] {
    const custom = this.customScopes.get(customScope);
    return custom?.inherits ?? [];
  }

  /**
   * Get the full hierarchy as an ordered array.
   */
  getHierarchy(): readonly string[] {
    return this.hierarchy;
  }

  /**
   * Get all custom scopes.
   */
  getCustomScopes(): CustomScopeDefinition[] {
    return Array.from(this.customScopes.values());
  }

  /**
   * Compare two scopes by privilege level.
   *
   * @returns negative if a > b (higher privilege), 0 if equal, positive if a < b (lower privilege)
   */
  compareScopes(scopeA: string, scopeB: string): number {
    const levelA = this.getScopeLevel(scopeA);
    const levelB = this.getScopeLevel(scopeB);
    return levelA - levelB;
  }
}
