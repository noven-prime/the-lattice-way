/**
 * Lattice Role Manager
 *
 * Framework-level role management. Wraps a LatticeRoleHandler
 * and provides permission resolution, role seeding, and CRUD operations.
 */

import type { ScopeContext } from '../types/data.js';
import type {
  LatticeRole,
  UserRoleAssignment,
  AssignRoleParams,
  LatticeRoleHandler,
  PermissionGrants,
} from './types.js';

/**
 * Scope manager interface (to avoid circular dependency with registry)
 */
interface ScopeManagerLike {
  getScopeAncestors?(scope: ScopeContext): ScopeContext[];
}

/**
 * Configuration for the LatticeRoleManager.
 */
export interface LatticeRoleManagerConfig {
  /** Pluggable persistence handler */
  handler: LatticeRoleHandler;
  /** Optional scope manager for ancestor resolution */
  scopeManager?: ScopeManagerLike;
}

/**
 * LatticeRoleManager
 *
 * Provides role CRUD, assignment management, and permission resolution.
 * Roles are named bundles of permission strings. Users are assigned roles
 * at specific scopes. The manager resolves the union of permissions across
 * all assigned roles for a user at a given scope (including ancestor scopes).
 */
export class LatticeRoleManager {
  private readonly handler: LatticeRoleHandler;
  private readonly scopeManager?: ScopeManagerLike;

  constructor(config: LatticeRoleManagerConfig) {
    this.handler = config.handler;
    this.scopeManager = config.scopeManager;
  }

  // ─────────────────────────────────────────────────────────────
  // Role CRUD
  // ─────────────────────────────────────────────────────────────

  async createRole(role: Omit<LatticeRole, 'createdAt' | 'updatedAt'>): Promise<LatticeRole> {
    return this.handler.createRole(role);
  }

  async getRole(roleId: string): Promise<LatticeRole | null> {
    return this.handler.getRole(roleId);
  }

  async updateRole(roleId: string, updates: Partial<LatticeRole>): Promise<LatticeRole> {
    return this.handler.updateRole(roleId, updates);
  }

  async deleteRole(roleId: string): Promise<void> {
    return this.handler.deleteRole(roleId);
  }

  async listRoles(scopeType?: string): Promise<LatticeRole[]> {
    return this.handler.listRoles(scopeType);
  }

  // ─────────────────────────────────────────────────────────────
  // Assignment Management
  // ─────────────────────────────────────────────────────────────

  async assignRole(params: AssignRoleParams): Promise<UserRoleAssignment> {
    return this.handler.assignRole(params);
  }

  async revokeRole(userId: string, roleId: string, scopeId: string): Promise<void> {
    return this.handler.revokeRole(userId, roleId, scopeId);
  }

  async getUserRoles(userId: string, scope: ScopeContext): Promise<LatticeRole[]> {
    const scopes = this.getScopesWithAncestors(scope);
    const assignments = await this.handler.getUserRoleAssignments(userId, scopes);

    const roles = await Promise.all(
      assignments.map((a) => this.handler.getRole(a.roleId))
    );

    return roles.filter((r): r is LatticeRole => r !== null);
  }

  // ─────────────────────────────────────────────────────────────
  // Permission Resolution
  // ─────────────────────────────────────────────────────────────

  /**
   * Resolve the effective allow-list permissions for a user at a given scope.
   *
   * Loads all role assignments for the user at the current scope and its ancestors,
   * then takes the union of permissions across all assigned roles.
   *
   * NOTE: this is allow-only and is NOT deny-aware (it early-returns on '*').
   * Use {@link resolveGrants} when roles may carry explicit `deny` rules.
   */
  async resolvePermissions(userId: string, scope: ScopeContext): Promise<string[]> {
    const scopes = this.getScopesWithAncestors(scope);
    const assignments = await this.handler.getUserRoleAssignments(userId, scopes);

    const roles = await Promise.all(
      assignments.map((a) => this.handler.getRole(a.roleId))
    );

    const permissions = new Set<string>();
    for (const role of roles) {
      if (!role) continue;
      for (const perm of role.permissions) {
        if (perm === '*') return ['*']; // Platform admin shortcut
        permissions.add(perm);
      }
    }

    return [...permissions];
  }

  /**
   * Resolve the effective permission grants for a user at a given scope,
   * separating allow from deny. Unlike {@link resolvePermissions}, this is
   * deny-aware and does not collapse on '*', so "grant everything except X"
   * roles resolve correctly. Pass the result to the access layer
   * (`permissions` / `deniedPermissions`).
   */
  async resolveGrants(userId: string, scope: ScopeContext): Promise<PermissionGrants> {
    const scopes = this.getScopesWithAncestors(scope);
    const assignments = await this.handler.getUserRoleAssignments(userId, scopes);

    const roles = await Promise.all(
      assignments.map((a) => this.handler.getRole(a.roleId))
    );

    const allow = new Set<string>();
    const deny = new Set<string>();
    for (const role of roles) {
      if (!role) continue;
      for (const perm of role.permissions) allow.add(perm);
      for (const perm of role.deny ?? []) deny.add(perm);
    }

    return { allow: [...allow], deny: [...deny] };
  }

  // ─────────────────────────────────────────────────────────────
  // Seeding
  // ─────────────────────────────────────────────────────────────

  /**
   * Seed built-in roles. Creates roles that don't exist yet,
   * updates permissions for existing built-in roles.
   */
  async seedBuiltInRoles(roles: Omit<LatticeRole, 'createdAt' | 'updatedAt'>[]): Promise<void> {
    for (const role of roles) {
      const existing = await this.handler.getRole(role.id);
      if (existing) {
        // Update permissions if changed
        if (
          JSON.stringify(existing.permissions.sort()) !==
          JSON.stringify(role.permissions.sort())
        ) {
          await this.handler.updateRole(role.id, {
            permissions: role.permissions,
            isBuiltIn: true,
          });
        }
      } else {
        await this.handler.createRole({
          ...role,
          isBuiltIn: true,
        });
      }
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Internal
  // ─────────────────────────────────────────────────────────────

  /**
   * Get the scope and all its ancestors for role resolution.
   */
  private getScopesWithAncestors(scope: ScopeContext): ScopeContext[] {
    const scopes = [scope];
    if (this.scopeManager?.getScopeAncestors) {
      scopes.push(...this.scopeManager.getScopeAncestors(scope));
    }
    return scopes;
  }
}
