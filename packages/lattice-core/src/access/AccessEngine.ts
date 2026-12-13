/**
 * Access Engine
 *
 * Combines hierarchical scope evaluation with attribute-based access control (ABAC).
 *
 * Access checks involve two steps:
 * 1. Scope hierarchy check - Does the user's scope satisfy any allowed scope?
 * 2. Attribute conditions check - Do all conditions evaluate to true?
 *
 * Both steps must pass for access to be granted.
 */

import { ScopeEngine } from './ScopeEngine.js';
import { isPermitted } from './permissions.js';
import type {
  ScopeHierarchy,
  AccessRequirement,
  AccessContext,
  AccessResult,
  AttributeCondition,
  AttributeOperator,
  AccessCondition,
  AccessConditionLeaf,
  AccessConditionOperators,
  ScopeResult,
  ConditionResult,
} from './types.js';

/**
 * Access Engine
 *
 * Evaluates access based on scope hierarchy and attribute conditions.
 *
 * @example
 * ```typescript
 * const engine = new AccessEngine({
 *   hierarchy: ['system-admin', 'account-admin', 'tenant-admin', 'user', 'guest'],
 *   relationships: {
 *     'system-admin': ['account-admin'],
 *     'account-admin': ['tenant-admin'],
 *     'tenant-admin': ['user'],
 *     'user': ['guest'],
 *   },
 * });
 *
 * const result = engine.checkAccess(
 *   {
 *     userScope: 'tenant-admin',
 *     attributes: {
 *       user: { mfaEnabled: true },
 *       tenant: { plan: 'enterprise', status: 'active' },
 *       session: {},
 *       custom: {},
 *     },
 *   },
 *   {
 *     scopes: ['user', 'tenant-admin'],
 *     conditions: [
 *       { attribute: 'tenant.plan', operator: 'in', value: ['business', 'enterprise'] },
 *       { attribute: 'tenant.status', operator: 'equals', value: 'active' },
 *     ],
 *   }
 * );
 *
 * // result.allowed === true
 * ```
 */
/**
 * AccessEngine configuration
 */
export interface AccessEngineConfig {
  /**
   * Scope hierarchy configuration (used to create a new ScopeEngine)
   */
  scopeHierarchy?: ScopeHierarchy;

  /**
   * Pre-configured ScopeEngine (takes precedence over scopeHierarchy)
   */
  scopeEngine?: ScopeEngine;
}

export class AccessEngine {
  private readonly scopeEngine: ScopeEngine;

  constructor(config: AccessEngineConfig) {
    if (config.scopeEngine) {
      this.scopeEngine = config.scopeEngine;
    } else if (config.scopeHierarchy) {
      this.scopeEngine = new ScopeEngine(config.scopeHierarchy);
    } else {
      throw new Error('AccessEngine requires either scopeEngine or scopeHierarchy');
    }
  }

  /**
   * Check if access should be granted based on context and requirements.
   *
   * @param context - The user's context including scope and attributes
   * @param requirement - The access requirements to check against
   * @returns AccessResult indicating whether access is granted
   */
  checkAccess(context: AccessContext, requirement: AccessRequirement): AccessResult {
    // Step 0: Explicit public access short-circuits all checks.
    if (requirement.public === true) {
      return { allowed: true, reason: 'access_granted' };
    }

    // Step 1: Scope hierarchy check (only when scopes are specified)
    let grantedVia: AccessResult['grantedVia'];
    if (requirement.scopes && requirement.scopes.length > 0) {
      const scopeResult = this.evaluateScopeAccess(context.userScope, requirement.scopes);
      if (!scopeResult.allowed) {
        return {
          allowed: false,
          reason: 'scope_denied',
          details: scopeResult.details,
        };
      }
      grantedVia = scopeResult.grantedVia;
    }

    // Step 2: Permission check (only when permissions are required).
    // The caller must hold at least one required permission (OR), and must not
    // be explicitly denied it (deny wins).
    if (requirement.permissions && requirement.permissions.length > 0) {
      const allow = context.permissions ?? [];
      const deny = context.deniedPermissions;
      const satisfied = requirement.permissions.some((required) =>
        isPermitted(allow, deny, required)
      );
      if (!satisfied) {
        return {
          allowed: false,
          reason: 'permission_denied',
          details: `Holds none of the required permissions: ${requirement.permissions.join(', ')}`,
        };
      }
    }

    // Step 3: Attribute conditions check (if any)
    if (requirement.conditions) {
      const conditionResult = this.evaluateConditions(context.attributes, requirement.conditions);
      if (!conditionResult.allowed) {
        return {
          allowed: false,
          reason: 'condition_denied',
          details: conditionResult.details,
        };
      }
    }

    return {
      allowed: true,
      reason: 'access_granted',
      grantedVia,
    };
  }

  /**
   * Evaluate if a user's scope satisfies any of the allowed scopes.
   */
  private evaluateScopeAccess(userScope: string, allowedScopes: string[]): ScopeResult {
    for (const allowed of allowedScopes) {
      if (this.scopeEngine.hasScope(userScope, allowed)) {
        return {
          allowed: true,
          grantedVia: userScope === allowed ? 'direct' : 'inherited',
        };
      }
    }
    return {
      allowed: false,
      details: `Scope '${userScope}' does not satisfy any of: ${allowedScopes.join(', ')}`,
    };
  }

  /**
   * Evaluate attribute conditions. Accepts either the legacy flat array
   * (AND semantics) or the recursive {@link AccessCondition} tree.
   */
  private evaluateConditions(
    attributes: AccessContext['attributes'],
    conditions: AttributeCondition[] | AccessCondition
  ): ConditionResult {
    // Legacy flat array — all must pass (AND).
    if (Array.isArray(conditions)) {
      for (const condition of conditions) {
        const actualValue = this.resolveAttribute(attributes, condition.attribute);
        const satisfied = this.evaluateCondition(actualValue, condition.operator, condition.value);

        if (!satisfied) {
          return {
            allowed: false,
            details: `Condition failed: ${condition.attribute} ${condition.operator} ${JSON.stringify(condition.value)} (actual: ${JSON.stringify(actualValue)})`,
          };
        }
      }
      return { allowed: true };
    }

    // Recursive and/or/not tree.
    const satisfied = this.evaluateAccessCondition(attributes, conditions);
    return satisfied
      ? { allowed: true }
      : { allowed: false, details: 'Access condition not satisfied' };
  }

  /**
   * Recursively evaluate a composable ABAC condition (and/or/not + leaves).
   */
  private evaluateAccessCondition(
    attributes: AccessContext['attributes'],
    node: AccessCondition
  ): boolean {
    if ('and' in node) {
      return node.and.every((child) => this.evaluateAccessCondition(attributes, child));
    }
    if ('or' in node) {
      return node.or.some((child) => this.evaluateAccessCondition(attributes, child));
    }
    if ('not' in node) {
      return !this.evaluateAccessCondition(attributes, node.not);
    }
    return this.evaluateLeaf(attributes, node);
  }

  /**
   * Evaluate a single condition leaf. Every operator present on the leaf must
   * pass (AND). Operator values support `{{token}}` templates resolved from the
   * `resource` (then `custom`) attribute bag.
   */
  private evaluateLeaf(
    attributes: AccessContext['attributes'],
    leaf: AccessConditionLeaf
  ): boolean {
    const { category, attrName } = this.resolveLeafTarget(leaf);
    const source = (attributes[category] ?? {}) as Record<string, unknown>;
    const actual = this.resolvePath(source, attrName);

    const ops = leaf as AccessConditionOperators;
    const checks: Array<[AttributeOperator, unknown]> = [];
    if (ops.eq !== undefined) checks.push(['equals', this.resolveTemplate(ops.eq, attributes)]);
    if (ops.ne !== undefined) checks.push(['not_equals', this.resolveTemplate(ops.ne, attributes)]);
    if (ops.in !== undefined) checks.push(['in', ops.in]);
    if (ops.nin !== undefined) checks.push(['not_in', ops.nin]);
    if (ops.contains !== undefined)
      checks.push(['contains', this.resolveTemplate(ops.contains, attributes)]);
    if (ops.gt !== undefined) checks.push(['gt', ops.gt]);
    if (ops.gte !== undefined) checks.push(['gte', ops.gte]);
    if (ops.lt !== undefined) checks.push(['lt', ops.lt]);
    if (ops.lte !== undefined) checks.push(['lte', ops.lte]);
    if (ops.matches !== undefined) checks.push(['matches', ops.matches]);

    // A leaf with no operators is a pure presence check → always passes.
    if (checks.length === 0) return true;
    return checks.every(([operator, expected]) =>
      this.evaluateCondition(actual, operator, expected)
    );
  }

  /**
   * Map a leaf's attribute-category key to a context bucket + attribute name.
   */
  private resolveLeafTarget(
    leaf: AccessConditionLeaf
  ): { category: 'user' | 'tenant' | 'session' | 'custom'; attrName: string } {
    if ('userAttr' in leaf) return { category: 'user', attrName: leaf.userAttr };
    if ('tenantAttr' in leaf) return { category: 'tenant', attrName: leaf.tenantAttr };
    if ('sessionAttr' in leaf) return { category: 'session', attrName: leaf.sessionAttr };
    return { category: 'custom', attrName: leaf.customAttr };
  }

  /**
   * Resolve a `{{token}}` template to a value from the resource (then custom)
   * attribute bag. Non-string values and non-template strings pass through.
   */
  private resolveTemplate(value: unknown, attributes: AccessContext['attributes']): unknown {
    if (typeof value !== 'string') return value;
    const match = /^\{\{\s*([^}]+?)\s*\}\}$/.exec(value);
    if (!match) return value;
    const path = match[1]!;
    const fromResource = this.resolvePath(attributes.resource ?? {}, path);
    if (fromResource !== undefined) return fromResource;
    return this.resolvePath(attributes.custom, path);
  }

  /**
   * Resolve an attribute value from the context using dot notation.
   *
   * @param attributes - The attributes context
   * @param path - Dot notation path (e.g., 'tenant.plan')
   * @returns The resolved value or undefined
   */
  private resolveAttribute(attributes: AccessContext['attributes'], path: string): unknown {
    const [category, ...rest] = path.split('.');

    // Get the appropriate attribute source
    const source =
      attributes[category as keyof typeof attributes] ?? attributes.custom;

    if (!source || rest.length === 0) {
      // If category doesn't exist or no rest, try to get from custom
      if (rest.length === 0 && source) {
        return source;
      }
      // Try looking in custom for the full path
      return this.resolvePath(attributes.custom, path);
    }

    return this.resolvePath(source, rest.join('.'));
  }

  /**
   * Resolve a path within an object.
   */
  private resolvePath(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;

    for (const part of parts) {
      if (current === null || current === undefined) {
        return undefined;
      }
      if (typeof current !== 'object') {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }

    return current;
  }

  /**
   * Evaluate a single condition.
   */
  private evaluateCondition(
    actual: unknown,
    operator: AttributeOperator,
    expected: unknown
  ): boolean {
    switch (operator) {
      case 'equals':
        return actual === expected;

      case 'not_equals':
        return actual !== expected;

      case 'in':
        return Array.isArray(expected) && expected.includes(actual);

      case 'not_in':
        return Array.isArray(expected) && !expected.includes(actual);

      case 'contains':
        if (typeof actual === 'string') {
          return actual.includes(String(expected));
        }
        if (Array.isArray(actual)) {
          return actual.includes(expected);
        }
        return false;

      case 'gt':
        return Number(actual) > Number(expected);

      case 'lt':
        return Number(actual) < Number(expected);

      case 'gte':
        return Number(actual) >= Number(expected);

      case 'lte':
        return Number(actual) <= Number(expected);

      case 'matches':
        try {
          return new RegExp(String(expected)).test(String(actual));
        } catch {
          return false;
        }

      default:
        return false;
    }
  }

  /**
   * Get the underlying scope engine for direct scope operations.
   */
  getScopeEngine(): ScopeEngine {
    return this.scopeEngine;
  }
}
