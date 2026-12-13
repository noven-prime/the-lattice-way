/**
 * Access Layer Types
 *
 * Types for scope hierarchy and attribute-based access control (ABAC).
 */

/**
 * Scope hierarchy configuration
 */
export interface ScopeHierarchy {
  /**
   * Ordered list of scopes from highest to lowest privilege
   * @example ['system-admin', 'account-admin', 'tenant-admin', 'user', 'guest']
   */
  hierarchy: string[];

  /**
   * Parent-child relationships between scopes
   * Each parent maps to its direct children
   * @example { 'system-admin': ['account-admin'], 'account-admin': ['tenant-admin'] }
   */
  relationships: Record<string, string[]>;

  /**
   * Custom scopes that inherit from and are granted by other scopes
   */
  custom?: CustomScopeDefinition[];
}

/**
 * Custom scope definition
 */
export interface CustomScopeDefinition {
  /** The custom scope identifier */
  scope: string;
  /** Scopes this custom scope inherits permissions from */
  inherits: string[];
  /** Scopes that can grant this custom scope */
  grantedBy: string[];
}

/**
 * Permission authority ladder (coarse → fine) within a resource.
 * Mirrors the read/write/full model proven in downstream consumers and is
 * encoded as an optional `:level` suffix on a permission string.
 */
export type PermissionLevel = 'none' | 'read' | 'write' | 'full';

/**
 * Legacy flat attribute condition. A list of these is evaluated with AND
 * semantics. Retained for backward compatibility — prefer the recursive
 * {@link AccessCondition} form for new code.
 */
export interface AttributeCondition {
  /** Dot notation path to the attribute (e.g., 'tenant.plan', 'user.mfaEnabled') */
  attribute: string;
  /** Comparison operator */
  operator: AttributeOperator;
  /** Expected value to compare against */
  value: unknown;
}

/**
 * Supported attribute comparison operators (legacy flat form)
 */
export type AttributeOperator =
  | 'equals'
  | 'not_equals'
  | 'in'
  | 'not_in'
  | 'contains'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'matches';

/**
 * Comparison operators usable on an ABAC condition leaf.
 * Multiple operators present on one leaf are AND-ed together.
 */
export interface AccessConditionOperators {
  /** Strict equality. */
  eq?: unknown;
  /** Strict inequality. */
  ne?: unknown;
  /** Membership in a set. */
  in?: unknown[];
  /** Absence from a set. */
  nin?: unknown[];
  /** Substring (string actual) or membership (array actual). */
  contains?: unknown;
  gt?: number;
  gte?: number;
  lt?: number;
  lte?: number;
  /** Regular expression source string, tested against the stringified value. */
  matches?: string;
}

/**
 * A single ABAC condition leaf naming the attribute category + attribute.
 *
 * Operator values may use a `{{token}}` template, resolved at evaluation time
 * from the `resource` attribute bag (falling back to `custom`). This enables
 * resource-ownership checks such as `{ userAttr: 'id', eq: '{{ownerId}}' }`.
 */
export type AccessConditionLeaf =
  | ({ userAttr: string } & AccessConditionOperators)
  | ({ tenantAttr: string } & AccessConditionOperators)
  | ({ sessionAttr: string } & AccessConditionOperators)
  | ({ customAttr: string } & AccessConditionOperators);

/**
 * Recursive ABAC condition supporting boolean composition (and/or/not).
 * This is the shape documented in the implementation guide.
 */
export type AccessCondition =
  | { and: AccessCondition[] }
  | { or: AccessCondition[] }
  | { not: AccessCondition }
  | AccessConditionLeaf;

/**
 * Access requirement combining scopes, permissions, and attribute conditions.
 *
 * Evaluation: `public` short-circuits to allow. Otherwise every *present*
 * check must pass — `scopes` (OR within), `permissions` (OR within), and
 * `conditions`. An empty requirement (`{}`) is permissive unless the registry
 * runs in default-deny mode.
 */
export interface AccessRequirement {
  /** Scopes that satisfy access (OR logic). Omit for no scope restriction. */
  scopes?: string[];
  /**
   * Permission strings that satisfy access (OR logic). Format:
   * `capability:action`, `capability:*`, or `*`, with an optional `:level`
   * suffix (e.g. `billing:invoices:write`). The caller's granted/denied
   * permissions are supplied via {@link AccessContext}.
   */
  permissions?: string[];
  /**
   * Attribute conditions. Either the legacy flat array (AND semantics) or the
   * recursive {@link AccessCondition} tree (and/or/not).
   */
  conditions?: AttributeCondition[] | AccessCondition;
  /**
   * Explicitly mark this action as open: skips all checks. Under a default-deny
   * registry this is the supported way to expose a public action.
   */
  public?: boolean;
}

/**
 * Context for access evaluation
 */
export interface AccessContext {
  /** The user's current scope */
  userScope: string;
  /** Permission strings granted to the caller (allow list). */
  permissions?: string[];
  /** Permission strings explicitly denied to the caller (deny always wins). */
  deniedPermissions?: string[];
  /** Attributes for condition evaluation */
  attributes: {
    /** User-specific attributes */
    user: Record<string, unknown>;
    /** Tenant-specific attributes */
    tenant: Record<string, unknown>;
    /** Session-specific attributes */
    session: Record<string, unknown>;
    /** Custom/application-specific attributes */
    custom: Record<string, unknown>;
    /** The resource being acted on; also the source for `{{token}}` templates. */
    resource?: Record<string, unknown>;
  };
}

/**
 * Result of an access check
 */
export interface AccessResult {
  /** Whether access was granted */
  allowed: boolean;
  /** Reason for the result */
  reason:
    | 'access_granted'
    | 'scope_denied'
    | 'permission_denied'
    | 'condition_denied'
    | 'no_access_policy';
  /** How access was granted (if allowed) */
  grantedVia?: 'direct' | 'inherited' | 'custom';
  /** Additional details about the decision */
  details?: string;
}

/**
 * Result of scope evaluation
 */
export interface ScopeResult {
  allowed: boolean;
  grantedVia?: 'direct' | 'inherited' | 'custom';
  details?: string;
}

/**
 * Result of condition evaluation
 */
export interface ConditionResult {
  allowed: boolean;
  details?: string;
}
