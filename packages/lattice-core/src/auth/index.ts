/**
 * Auth Module
 *
 * Built-in roles and authentication model for Lattice v0.2.0.
 * Provides framework-level role management, permission resolution,
 * and pluggable persistence.
 */

export type {
  LatticeRole,
  UserRoleAssignment,
  AssignRoleParams,
  LatticeRoleHandler,
  PermissionGrants,
} from './types.js';
export { InMemoryRoleHandler } from './InMemoryRoleHandler.js';
export { PrismaRoleHandler } from './PrismaRoleHandler.js';
export type {
  PrismaRoleClient,
  PrismaRoleHandlerOptions,
  PrismaRoleRow,
  PrismaRoleAssignmentRow,
} from './PrismaRoleHandler.js';
export { LatticeRoleManager } from './LatticeRoleManager.js';
export type { LatticeRoleManagerConfig } from './LatticeRoleManager.js';
