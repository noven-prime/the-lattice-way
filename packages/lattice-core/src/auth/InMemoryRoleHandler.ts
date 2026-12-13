/**
 * In-Memory Role Handler
 *
 * Map-based implementation of LatticeRoleHandler for development and testing.
 */

import type { ScopeContext } from '../types/data.js';
import type {
  LatticeRole,
  UserRoleAssignment,
  AssignRoleParams,
  LatticeRoleHandler,
} from './types.js';

/**
 * In-memory implementation of LatticeRoleHandler.
 * Suitable for development, testing, and applications that don't need persistence.
 */
export class InMemoryRoleHandler implements LatticeRoleHandler {
  private readonly roles: Map<string, LatticeRole> = new Map();
  private readonly assignments: Map<string, UserRoleAssignment> = new Map();
  private nextAssignmentId = 1;

  async createRole(role: Omit<LatticeRole, 'createdAt' | 'updatedAt'>): Promise<LatticeRole> {
    if (this.roles.has(role.id)) {
      throw new Error(`Role "${role.id}" already exists`);
    }

    const now = new Date();
    const fullRole: LatticeRole = {
      ...role,
      createdAt: now,
      updatedAt: now,
    };

    this.roles.set(role.id, fullRole);
    return fullRole;
  }

  async getRole(roleId: string): Promise<LatticeRole | null> {
    return this.roles.get(roleId) ?? null;
  }

  async updateRole(roleId: string, updates: Partial<LatticeRole>): Promise<LatticeRole> {
    const existing = this.roles.get(roleId);
    if (!existing) {
      throw new Error(`Role "${roleId}" not found`);
    }

    const updated: LatticeRole = {
      ...existing,
      ...updates,
      id: roleId, // Never allow ID change
      updatedAt: new Date(),
    };

    this.roles.set(roleId, updated);
    return updated;
  }

  async deleteRole(roleId: string): Promise<void> {
    const role = this.roles.get(roleId);
    if (role?.isBuiltIn) {
      throw new Error(`Cannot delete built-in role "${roleId}"`);
    }

    this.roles.delete(roleId);

    // Remove all assignments for this role
    for (const [key, assignment] of this.assignments) {
      if (assignment.roleId === roleId) {
        this.assignments.delete(key);
      }
    }
  }

  async listRoles(scopeType?: string): Promise<LatticeRole[]> {
    const roles = Array.from(this.roles.values());
    if (scopeType) {
      return roles.filter((r) => r.scopeType === scopeType);
    }
    return roles;
  }

  async assignRole(params: AssignRoleParams): Promise<UserRoleAssignment> {
    const role = this.roles.get(params.roleId);
    if (!role) {
      throw new Error(`Role "${params.roleId}" not found`);
    }

    // Check for existing assignment
    const existingKey = `${params.userId}:${params.roleId}:${params.scopeId}`;
    if (this.assignments.has(existingKey)) {
      return this.assignments.get(existingKey)!;
    }

    const assignment: UserRoleAssignment = {
      id: String(this.nextAssignmentId++),
      userId: params.userId,
      roleId: params.roleId,
      scopeId: params.scopeId,
      scopeType: params.scopeType,
      grantedBy: params.grantedBy,
      grantedAt: new Date(),
      expiresAt: params.expiresAt,
    };

    this.assignments.set(existingKey, assignment);
    return assignment;
  }

  async revokeRole(userId: string, roleId: string, scopeId: string): Promise<void> {
    const key = `${userId}:${roleId}:${scopeId}`;
    this.assignments.delete(key);
  }

  async getUserRoleAssignments(
    userId: string,
    scopes: ScopeContext[]
  ): Promise<UserRoleAssignment[]> {
    const now = new Date();
    const scopeSet = new Set(scopes.map((s) => `${s.type}:${s.id}`));

    return Array.from(this.assignments.values()).filter((a) => {
      if (a.userId !== userId) return false;
      if (!scopeSet.has(`${a.scopeType}:${a.scopeId}`)) return false;
      // Filter out expired assignments
      if (a.expiresAt && a.expiresAt < now) return false;
      return true;
    });
  }

  async getRoleAssignments(roleId: string): Promise<UserRoleAssignment[]> {
    return Array.from(this.assignments.values()).filter(
      (a) => a.roleId === roleId
    );
  }
}
