/**
 * Access Control Middleware
 *
 * Built-in middleware that enforces access control using the AccessEngine.
 * Checks user scope and ABAC conditions before allowing action execution.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '../types.js';
import type { AccessEngine, AccessRequirement } from '../../access/index.js';

/**
 * Access control middleware configuration
 */
export interface AccessControlMiddlewareConfig {
  /** Middleware ID (default: 'access-control') */
  id?: string;
  /** Middleware name (default: 'Access Control') */
  name?: string;
  /** Middleware priority (default: 12 - runs after auth) */
  priority?: number;
  /** Default required scope (if action doesn't specify) */
  defaultScope?: string;
  /** Actions that bypass access control */
  bypassActions?: string[];
}

/**
 * Access control middleware
 *
 * Uses the Lattice AccessEngine to enforce scope-based and attribute-based
 * access control for service actions.
 *
 * @example
 * ```typescript
 * const accessControl = new AccessControlMiddleware({
 *   accessEngine: runtime.getAccessEngine(),
 *   defaultScope: 'user',
 * });
 * ```
 */
export class AccessControlMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  private readonly accessEngine: AccessEngine;
  private readonly config: AccessControlMiddlewareConfig;
  private readonly bypassActions: Set<string>;
  private readonly actionRequirements: Map<string, AccessRequirement>;

  constructor(
    accessEngine: AccessEngine,
    config: AccessControlMiddlewareConfig = {}
  ) {
    this.id = config.id ?? 'access-control';
    this.name = config.name ?? 'Access Control';
    this.priority = config.priority ?? 12;
    this.accessEngine = accessEngine;
    this.config = config;
    this.bypassActions = new Set(config.bypassActions ?? []);
    this.actionRequirements = new Map();
  }

  /**
   * Before hook - check access control
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    // Skip access control for bypass actions
    if (this.bypassActions.has(action.id)) {
      return { continue: true };
    }

    // Get access requirement for this action
    const requirement = this.getAccessRequirement(action);
    if (!requirement) {
      return { continue: true };
    }

    // Build access context
    const accessContext = {
      userScope: context.userContext.scope,
      attributes: {
        user: {
          id: context.userContext.userId,
          ...context.userContext.attributes,
        },
        tenant: context.userContext.tenantId
          ? { id: context.userContext.tenantId }
          : {},
        session: {},
        custom: {},
      },
    };

    // Check access
    const result = this.accessEngine.checkAccess(accessContext, requirement);

    if (!result.allowed) {
      return {
        continue: false,
        error: new AccessDeniedError(
          result.details ?? 'Access denied',
          action.id,
          context.userContext.scope
        ),
      };
    }

    return { continue: true };
  }

  /**
   * Get access requirement for an action
   */
  private getAccessRequirement(action: ServiceAction): AccessRequirement | null {
    // Check for registered requirement
    const registered = this.actionRequirements.get(action.id);
    if (registered) {
      return registered;
    }

    // Check action's required scope
    if (action.requiredScope) {
      return { scopes: [action.requiredScope] };
    }

    // Use default scope if configured
    if (this.config.defaultScope) {
      return { scopes: [this.config.defaultScope] };
    }

    return null;
  }

  /**
   * Register access requirement for an action
   */
  setActionRequirement(actionId: string, requirement: AccessRequirement): void {
    this.actionRequirements.set(actionId, requirement);
  }

  /**
   * Remove access requirement for an action
   */
  removeActionRequirement(actionId: string): void {
    this.actionRequirements.delete(actionId);
  }

  /**
   * Add an action to the bypass list
   */
  addBypassAction(actionId: string): void {
    this.bypassActions.add(actionId);
  }

  /**
   * Remove an action from the bypass list
   */
  removeBypassAction(actionId: string): void {
    this.bypassActions.delete(actionId);
  }
}

/**
 * Access denied error
 */
export class AccessDeniedError extends Error {
  readonly code = 'ACCESS_DENIED';
  readonly actionId: string;
  readonly userScope: string;

  constructor(message: string, actionId: string, userScope: string) {
    super(message);
    this.name = 'AccessDeniedError';
    this.actionId = actionId;
    this.userScope = userScope;
  }
}
