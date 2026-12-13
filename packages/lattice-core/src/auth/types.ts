/**
 * Auth Types
 *
 * Types for the built-in roles and authentication model.
 * Roles are named, persisted bundles of feature permission strings.
 * Users are assigned roles at a specific scope.
 */

import type { ScopeContext } from '../types/data.js';

/**
 * A named bundle of permissions that can be assigned to users.
 */
export interface LatticeRole {
  /** Unique role identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Optional description */
  description?: string;
  /**
   * Feature permission strings this role grants.
   * Format: 'capabilityId:action' (optionally ':level'), 'capabilityId:*', or '*' for all.
   */
  permissions: string[];
  /**
   * Permission strings this role explicitly denies. Deny always wins over any
   * allow (including '*'), enabling "grant everything except X" roles.
   */
  deny?: string[];
  /** Which scope level this role can be assigned at (e.g. 'tenant', 'user', 'root') */
  scopeType: string;
  /** Built-in roles cannot be deleted via the admin API */
  isBuiltIn?: boolean;
  /** Timestamps */
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Assignment of a role to a user at a specific scope.
 */
export interface UserRoleAssignment {
  /** Unique assignment identifier */
  id: string;
  /** User who has been assigned the role */
  userId: string;
  /** Role that was assigned */
  roleId: string;
  /** Scope instance ID this assignment is scoped to */
  scopeId: string;
  /** Scope type (e.g. 'tenant', 'user', 'root') */
  scopeType: string;
  /** Who granted this assignment */
  grantedBy: string;
  /** When the assignment was made */
  grantedAt: Date;
  /** Optional expiry for temporary grants */
  expiresAt?: Date;
}

/**
 * Effective permission grants resolved for a user at a scope, separating the
 * allow list from explicit denies. Deny always wins over allow.
 */
export interface PermissionGrants {
  /** Granted permission strings (may include '*'). */
  allow: string[];
  /** Denied permission strings (take precedence over allow). */
  deny: string[];
}

/**
 * Parameters for assigning a role.
 */
export interface AssignRoleParams {
  userId: string;
  roleId: string;
  scopeId: string;
  scopeType: string;
  grantedBy: string;
  expiresAt?: Date;
}

/**
 * Pluggable handler for role and assignment persistence.
 * Implementations: InMemoryRoleHandler (dev), PrismaRoleHandler (production).
 */
export interface LatticeRoleHandler {
  // Role CRUD
  createRole(role: Omit<LatticeRole, 'createdAt' | 'updatedAt'>): Promise<LatticeRole>;
  getRole(roleId: string): Promise<LatticeRole | null>;
  updateRole(roleId: string, updates: Partial<LatticeRole>): Promise<LatticeRole>;
  deleteRole(roleId: string): Promise<void>;
  listRoles(scopeType?: string): Promise<LatticeRole[]>;

  // Assignment CRUD
  assignRole(params: AssignRoleParams): Promise<UserRoleAssignment>;
  revokeRole(userId: string, roleId: string, scopeId: string): Promise<void>;
  getUserRoleAssignments(userId: string, scopes: ScopeContext[]): Promise<UserRoleAssignment[]>;
  getRoleAssignments(roleId: string): Promise<UserRoleAssignment[]>;
}
