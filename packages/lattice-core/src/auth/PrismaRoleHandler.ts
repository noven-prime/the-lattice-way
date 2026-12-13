/**
 * Prisma-backed Role Handler
 *
 * Production persistence layer for `LatticeRoleManager`. Stores role
 * definitions in `lattice_role` and user-role assignments in
 * `lattice_role_assignment`. Permission arrays are serialised as JSON strings
 * since SQL Server (the reference deployment) doesn't support scalar list
 * columns.
 *
 * Apps pass their own `PrismaClient` in; this handler only depends on the
 * `lattice_role` and `lattice_role_assignment` model shapes via the
 * `PrismaRoleClient` type, matching the pattern used by `PrismaLockHandler`
 * and `PrismaConnectionStorage`.
 */

import type { ScopeContext } from '../types/data.js';
import type {
  AssignRoleParams,
  LatticeRole,
  LatticeRoleHandler,
  UserRoleAssignment,
} from './types.js';

export interface PrismaRoleRow {
  id: string;
  name: string;
  description: string | null;
  permissions: string;
  scopeType: string;
  isBuiltIn: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PrismaRoleAssignmentRow {
  id: string;
  userId: string;
  roleId: string;
  scopeId: string;
  scopeType: string;
  grantedBy: string;
  grantedAt: Date;
  expiresAt: Date | null;
}

/**
 * Minimal Prisma client shape the handler needs.
 */
export interface PrismaRoleClient {
  lattice_role: {
    findUnique(args: { where: { id: string } }): Promise<PrismaRoleRow | null>;
    findMany(args: {
      where?: Record<string, unknown>;
      orderBy?: Record<string, 'asc' | 'desc'>;
    }): Promise<PrismaRoleRow[]>;
    create(args: { data: Record<string, unknown> }): Promise<PrismaRoleRow>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<PrismaRoleRow>;
    delete(args: { where: { id: string } }): Promise<PrismaRoleRow>;
  };
  lattice_role_assignment: {
    findUnique(args: {
      where: { userId_roleId_scopeId: { userId: string; roleId: string; scopeId: string } };
    }): Promise<PrismaRoleAssignmentRow | null>;
    findMany(args: {
      where?: Record<string, unknown>;
    }): Promise<PrismaRoleAssignmentRow[]>;
    create(args: { data: Record<string, unknown> }): Promise<PrismaRoleAssignmentRow>;
    deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
  };
}

export interface PrismaRoleHandlerOptions {
  prisma: PrismaRoleClient;
}

export class PrismaRoleHandler implements LatticeRoleHandler {
  private readonly prisma: PrismaRoleClient;

  constructor(opts: PrismaRoleHandlerOptions) {
    this.prisma = opts.prisma;
  }

  // ────────────────────────────────────────────────────────────────
  // Role CRUD
  // ────────────────────────────────────────────────────────────────

  async createRole(
    role: Omit<LatticeRole, 'createdAt' | 'updatedAt'>
  ): Promise<LatticeRole> {
    const row = await this.prisma.lattice_role.create({
      data: {
        id: role.id,
        name: role.name,
        description: role.description ?? null,
        permissions: JSON.stringify(role.permissions),
        scopeType: role.scopeType,
        isBuiltIn: role.isBuiltIn ?? false,
      },
    });
    return rowToRole(row);
  }

  async getRole(roleId: string): Promise<LatticeRole | null> {
    const row = await this.prisma.lattice_role.findUnique({
      where: { id: roleId },
    });
    return row ? rowToRole(row) : null;
  }

  async updateRole(
    roleId: string,
    updates: Partial<LatticeRole>
  ): Promise<LatticeRole> {
    const data: Record<string, unknown> = {};
    if (updates.name !== undefined) data.name = updates.name;
    if (updates.description !== undefined) data.description = updates.description;
    if (updates.permissions !== undefined)
      data.permissions = JSON.stringify(updates.permissions);
    if (updates.scopeType !== undefined) data.scopeType = updates.scopeType;
    if (updates.isBuiltIn !== undefined) data.isBuiltIn = updates.isBuiltIn;

    const row = await this.prisma.lattice_role.update({
      where: { id: roleId },
      data,
    });
    return rowToRole(row);
  }

  async deleteRole(roleId: string): Promise<void> {
    const existing = await this.prisma.lattice_role.findUnique({
      where: { id: roleId },
    });
    if (existing?.isBuiltIn) {
      throw new Error(`Cannot delete built-in role "${roleId}"`);
    }
    // Assignments cascade on the FK.
    await this.prisma.lattice_role.delete({ where: { id: roleId } });
  }

  async listRoles(scopeType?: string): Promise<LatticeRole[]> {
    const rows = await this.prisma.lattice_role.findMany({
      where: scopeType ? { scopeType } : undefined,
      orderBy: { id: 'asc' },
    });
    return rows.map(rowToRole);
  }

  // ────────────────────────────────────────────────────────────────
  // Assignment CRUD
  // ────────────────────────────────────────────────────────────────

  async assignRole(params: AssignRoleParams): Promise<UserRoleAssignment> {
    const existing = await this.prisma.lattice_role_assignment.findUnique({
      where: {
        userId_roleId_scopeId: {
          userId: params.userId,
          roleId: params.roleId,
          scopeId: params.scopeId,
        },
      },
    });
    if (existing) return rowToAssignment(existing);

    const row = await this.prisma.lattice_role_assignment.create({
      data: {
        userId: params.userId,
        roleId: params.roleId,
        scopeId: params.scopeId,
        scopeType: params.scopeType,
        grantedBy: params.grantedBy,
        expiresAt: params.expiresAt ?? null,
      },
    });
    return rowToAssignment(row);
  }

  async revokeRole(
    userId: string,
    roleId: string,
    scopeId: string
  ): Promise<void> {
    await this.prisma.lattice_role_assignment.deleteMany({
      where: { userId, roleId, scopeId },
    });
  }

  async getUserRoleAssignments(
    userId: string,
    scopes: ScopeContext[]
  ): Promise<UserRoleAssignment[]> {
    if (scopes.length === 0) return [];
    const now = new Date();
    const rows = await this.prisma.lattice_role_assignment.findMany({
      where: {
        userId,
        OR: scopes.map((s) => ({ scopeType: s.type, scopeId: s.id })),
      },
    });
    return rows
      .map(rowToAssignment)
      .filter((a) => !a.expiresAt || a.expiresAt > now);
  }

  async getRoleAssignments(roleId: string): Promise<UserRoleAssignment[]> {
    const rows = await this.prisma.lattice_role_assignment.findMany({
      where: { roleId },
    });
    return rows.map(rowToAssignment);
  }
}

// ────────────────────────────────────────────────────────────────────
// Row <-> Domain mappers
// ────────────────────────────────────────────────────────────────────

function rowToRole(row: PrismaRoleRow): LatticeRole {
  let permissions: string[] = [];
  try {
    const parsed = JSON.parse(row.permissions);
    if (Array.isArray(parsed)) {
      permissions = parsed.filter((p): p is string => typeof p === 'string');
    }
  } catch {
    permissions = [];
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    permissions,
    scopeType: row.scopeType,
    isBuiltIn: row.isBuiltIn,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToAssignment(row: PrismaRoleAssignmentRow): UserRoleAssignment {
  return {
    id: row.id,
    userId: row.userId,
    roleId: row.roleId,
    scopeId: row.scopeId,
    scopeType: row.scopeType,
    grantedBy: row.grantedBy,
    grantedAt: row.grantedAt,
    expiresAt: row.expiresAt ?? undefined,
  };
}
