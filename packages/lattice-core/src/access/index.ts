/**
 * Access Module
 *
 * Provides scope hierarchy and attribute-based access control (ABAC).
 */

export { ScopeEngine } from './ScopeEngine.js';
export { AccessEngine } from './AccessEngine.js';
export type { AccessEngineConfig } from './AccessEngine.js';
export {
  PERMISSION_LEVEL_HIERARCHY,
  hasPermissionLevel,
  matchesPermission,
  hasPermission,
  isPermitted,
} from './permissions.js';
export type {
  ScopeHierarchy,
  CustomScopeDefinition,
  PermissionLevel,
  AttributeCondition,
  AttributeOperator,
  AccessConditionOperators,
  AccessConditionLeaf,
  AccessCondition,
  AccessRequirement,
  AccessContext,
  AccessResult,
  ScopeResult,
  ConditionResult,
} from './types.js';
