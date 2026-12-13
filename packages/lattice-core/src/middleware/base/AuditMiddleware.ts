/**
 * Audit Middleware Base
 *
 * Abstract base class for audit logging middleware.
 * Extend this class to implement custom audit logging logic.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '../types.js';

/**
 * Audit log entry
 */
export interface AuditLogEntry {
  /** Unique entry ID */
  id: string;
  /** Timestamp of the action */
  timestamp: Date;
  /** Request ID for tracing */
  requestId: string;
  /** Action that was performed */
  actionId: string;
  /** Action name */
  actionName: string;
  /** User who performed the action */
  userId: string;
  /** User's scope */
  userScope: string;
  /** Tenant ID (if applicable) */
  tenantId?: string;
  /** Whether the action succeeded */
  success: boolean;
  /** Execution duration in ms */
  duration: number;
  /** Action parameters (may be redacted) */
  params?: unknown;
  /** Action result (may be redacted) */
  result?: unknown;
  /** Error message (if failed) */
  error?: string;
  /** Additional metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Audit middleware configuration
 */
export interface AuditMiddlewareConfig {
  /** Middleware ID (default: 'audit') */
  id?: string;
  /** Middleware name (default: 'Audit Logging') */
  name?: string;
  /** Middleware priority (default: 90 - runs late) */
  priority?: number;
  /** Whether to log action parameters (default: true) */
  logParams?: boolean;
  /** Whether to log action results (default: false) */
  logResults?: boolean;
  /** Actions to exclude from audit logging */
  excludeActions?: string[];
  /** Fields to redact from params/results */
  redactFields?: string[];
}

/**
 * Abstract audit logging middleware
 *
 * Extend this class to implement custom audit logging logic.
 *
 * @example
 * ```typescript
 * class DatabaseAuditMiddleware extends AuditMiddleware {
 *   async writeAuditLog(entry: AuditLogEntry): Promise<void> {
 *     await prisma.auditLog.create({ data: entry });
 *   }
 * }
 * ```
 */
export abstract class AuditMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  protected readonly config: AuditMiddlewareConfig;
  protected readonly excludeActions: Set<string>;
  protected readonly redactFields: Set<string>;

  // Store action start time for duration calculation
  private startTimes: Map<string, number> = new Map();
  private actionParams: Map<string, unknown> = new Map();

  constructor(config: AuditMiddlewareConfig = {}) {
    this.id = config.id ?? 'audit';
    this.name = config.name ?? 'Audit Logging';
    this.priority = config.priority ?? 90;
    this.config = config;
    this.excludeActions = new Set(config.excludeActions ?? []);
    this.redactFields = new Set(config.redactFields ?? ['password', 'token', 'secret', 'apiKey']);
  }

  /**
   * Implement this method to write the audit log entry.
   */
  abstract writeAuditLog(entry: AuditLogEntry): Promise<void>;

  /**
   * Before hook - capture start time and params
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    if (this.excludeActions.has(action.id)) {
      return { continue: true };
    }

    this.startTimes.set(context.requestId, Date.now());

    // Store params for later if logging is enabled
    if (this.config.logParams !== false) {
      const params = context.data.get('params');
      if (params) {
        this.actionParams.set(context.requestId, this.redactSensitive(params));
      }
    }

    return { continue: true };
  }

  /**
   * After hook - write success audit log
   */
  async after(
    context: ServiceContext,
    action: ServiceAction,
    result: unknown
  ): Promise<unknown> {
    if (this.excludeActions.has(action.id)) {
      return result;
    }

    const startTime = this.startTimes.get(context.requestId) ?? context.startTime;
    const duration = Date.now() - startTime;

    const entry: AuditLogEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date(),
      requestId: context.requestId,
      actionId: action.id,
      actionName: action.name,
      userId: context.userContext.userId,
      userScope: context.userContext.scope,
      tenantId: context.userContext.tenantId,
      success: true,
      duration,
      params: this.actionParams.get(context.requestId),
      result: this.config.logResults ? this.redactSensitive(result) : undefined,
    };

    // Clean up stored data
    this.startTimes.delete(context.requestId);
    this.actionParams.delete(context.requestId);

    // Write audit log (don't await to avoid blocking response)
    this.writeAuditLog(entry).catch((error) => {
      console.error('[AuditMiddleware] Failed to write audit log:', error);
    });

    return result;
  }

  /**
   * Error hook - write failure audit log
   */
  async onError(
    context: ServiceContext,
    action: ServiceAction,
    error: Error
  ): Promise<void> {
    if (this.excludeActions.has(action.id)) {
      return;
    }

    const startTime = this.startTimes.get(context.requestId) ?? context.startTime;
    const duration = Date.now() - startTime;

    const entry: AuditLogEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date(),
      requestId: context.requestId,
      actionId: action.id,
      actionName: action.name,
      userId: context.userContext.userId,
      userScope: context.userContext.scope,
      tenantId: context.userContext.tenantId,
      success: false,
      duration,
      params: this.actionParams.get(context.requestId),
      error: error.message,
    };

    // Clean up stored data
    this.startTimes.delete(context.requestId);
    this.actionParams.delete(context.requestId);

    // Write audit log (don't await to avoid blocking)
    this.writeAuditLog(entry).catch((err) => {
      console.error('[AuditMiddleware] Failed to write audit log:', err);
    });
  }

  /**
   * Redact sensitive fields from an object
   */
  protected redactSensitive(data: unknown): unknown {
    if (data === null || data === undefined) {
      return data;
    }

    if (Array.isArray(data)) {
      return data.map((item) => this.redactSensitive(item));
    }

    if (typeof data === 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(data)) {
        if (this.redactFields.has(key.toLowerCase())) {
          result[key] = '[REDACTED]';
        } else if (typeof value === 'object') {
          result[key] = this.redactSensitive(value);
        } else {
          result[key] = value;
        }
      }
      return result;
    }

    return data;
  }

  /**
   * Add an action to the exclusion list
   */
  excludeAction(actionId: string): void {
    this.excludeActions.add(actionId);
  }

  /**
   * Add a field to the redaction list
   */
  addRedactField(field: string): void {
    this.redactFields.add(field.toLowerCase());
  }
}
