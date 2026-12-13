/**
 * Persistence Types
 *
 * Interface for configuration persistence providers.
 * Implementations can use Azure Storage, Azure SQL (Prisma), or custom backends.
 */

import type { ConfigScope, ConfigEntityType, ConfigChange } from '../config/types.js';

/**
 * Unsubscribe function type
 */
export type Unsubscribe = () => void;

// ============================================================================
// Lifecycle Types
// ============================================================================

/**
 * Result of setup operation
 */
export interface SetupResult {
  /** Whether setup was successful */
  success: boolean;
  /** Operations performed during setup */
  operations: SetupOperation[];
  /** Any warnings from setup */
  warnings?: string[];
}

/**
 * A setup operation performed
 */
export interface SetupOperation {
  /** Type of operation */
  type: 'create-table' | 'create-index' | 'create-container' | 'initialize' | 'other';
  /** Description of what was done */
  description: string;
  /** Whether this was already done (no-op) */
  skipped?: boolean;
}

/**
 * Result of migration operation
 */
export interface MigrationResult {
  /** Whether migration was successful */
  success: boolean;
  /** Starting version */
  fromVersion?: string;
  /** Ending version */
  toVersion: string;
  /** Migrations applied */
  migrationsApplied: MigrationRecord[];
  /** Any warnings from migration */
  warnings?: string[];
}

/**
 * Record of a migration that was applied
 */
export interface MigrationRecord {
  /** Migration identifier */
  id: string;
  /** Migration name/description */
  name: string;
  /** When it was applied */
  appliedAt: Date;
}

// ============================================================================
// Audit Types
// ============================================================================

/**
 * An audit log entry
 */
export interface AuditLogEntry {
  /** Unique entry ID (generated if not provided) */
  id?: string;
  /** Timestamp of the action */
  timestamp: Date;
  /** User who performed the action */
  userId: string;
  /** Tenant context (if applicable) */
  tenantId?: string;
  /** Action category */
  category: 'config' | 'capability' | 'ai-tool' | 'surface' | 'experience' | 'variant' | 'system';
  /** Action performed */
  action: string;
  /** Entity type affected */
  entityType?: ConfigEntityType;
  /** Entity ID affected */
  entityId?: string;
  /** Previous value (for changes) */
  previousValue?: unknown;
  /** New value (for changes) */
  newValue?: unknown;
  /** Additional metadata */
  metadata?: Record<string, unknown>;
  /** Request context (IP, user agent, etc.) */
  requestContext?: {
    requestId?: string;
    ipAddress?: string;
    userAgent?: string;
  };
}

/**
 * Parameters for querying audit log
 */
export interface GetAuditLogParams {
  /** Filter by user */
  userId?: string;
  /** Filter by tenant */
  tenantId?: string;
  /** Filter by category */
  category?: AuditLogEntry['category'];
  /** Filter by action */
  action?: string;
  /** Filter by entity type */
  entityType?: ConfigEntityType;
  /** Filter by entity ID */
  entityId?: string;
  /** Start date (inclusive) */
  startDate?: Date;
  /** End date (inclusive) */
  endDate?: Date;
  /** Maximum results */
  limit?: number;
  /** Pagination cursor */
  cursor?: string;
}

/**
 * Result of audit log query
 */
export interface AuditLogResult {
  /** Audit entries */
  entries: AuditLogEntry[];
  /** Pagination cursor for next page */
  nextCursor?: string;
  /** Total count (if available) */
  total?: number;
}

// ============================================================================
// AI Tool Analytics Types
// ============================================================================

/**
 * AI tool usage record
 */
export interface AiToolUsageRecord {
  /** Timestamp of usage */
  timestamp: Date;
  /** Tool ID */
  toolId: string;
  /** Capability ID that provides the tool */
  capabilityId: string;
  /** User who invoked the tool */
  userId: string;
  /** Tenant context */
  tenantId?: string;
  /** Whether the invocation succeeded */
  success: boolean;
  /** Duration in milliseconds */
  durationMs: number;
  /** Error message if failed */
  errorMessage?: string;
  /** Additional metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Parameters for AI tool stats query
 */
export interface GetAiToolStatsParams {
  /** Filter by tool ID */
  toolId?: string;
  /** Filter by capability ID */
  capabilityId?: string;
  /** Filter by user */
  userId?: string;
  /** Filter by tenant */
  tenantId?: string;
  /** Start date */
  startDate: Date;
  /** End date */
  endDate: Date;
}

/**
 * AI tool statistics result
 */
export interface AiToolStats {
  /** Total number of calls */
  totalCalls: number;
  /** Number of successful calls */
  successfulCalls: number;
  /** Number of failed calls */
  failedCalls: number;
  /** Average duration in milliseconds */
  averageDuration?: number;
  /** Last usage timestamp */
  lastUsed?: Date;
}

/**
 * Persistence Provider Interface
 *
 * Implementations provide storage for persisted configuration values.
 *
 * @example
 * ```typescript
 * class AzureSqlPersistenceProvider implements PersistenceProvider {
 *   id = 'azure-sql';
 *
 *   async initialize(config: Record<string, unknown>): Promise<void> {
 *     // Initialize Prisma client
 *   }
 *
 *   async getConfig(params: ConfigGetParams): Promise<ConfigValue | null> {
 *     // Query from database
 *   }
 *
 *   // ... other methods
 * }
 * ```
 */
export interface PersistenceProvider {
  /** Unique provider identifier */
  id: string;

  // ==========================================================================
  // Lifecycle Methods
  // ==========================================================================

  /**
   * Initialize the persistence provider.
   * Called once when the runtime starts.
   */
  initialize(config: Record<string, unknown>): Promise<void>;

  /**
   * Check if the provider is ready to handle requests.
   * Returns true after successful initialization.
   */
  isReady(): boolean;

  /**
   * Perform initial setup (create tables, containers, etc.).
   * Idempotent - safe to call multiple times.
   */
  setup?(): Promise<SetupResult>;

  /**
   * Run any pending migrations.
   * Updates schema/data to the latest version.
   */
  migrate?(): Promise<MigrationResult>;

  /**
   * Destroy the provider and clean up all resources.
   * Called when the runtime shuts down.
   */
  destroy?(): Promise<void>;

  // ==========================================================================
  // Core Configuration Methods
  // ==========================================================================

  /**
   * Get a configuration value.
   */
  getConfig<T = unknown>(params: ConfigGetParams): Promise<ConfigValue<T> | null>;

  /**
   * Set a configuration value.
   */
  setConfig<T = unknown>(params: ConfigSetParams<T>): Promise<void>;

  /**
   * Delete a configuration value.
   */
  deleteConfig(params: ConfigDeleteParams): Promise<void>;

  /**
   * List configuration values.
   */
  listConfigs(params: ConfigListParams): Promise<ConfigListResult>;

  /**
   * Subscribe to configuration changes.
   */
  subscribe(callback: (change: ConfigChange) => void): Unsubscribe;

  /**
   * Cleanup resources (deprecated, use destroy instead).
   * @deprecated Use destroy() for cleanup
   */
  cleanup?(): Promise<void>;

  // ==========================================================================
  // Optional Audit Methods
  // ==========================================================================

  /**
   * Create an audit log entry.
   * Optional - only implemented by providers with audit support.
   */
  createAuditLog?(entry: AuditLogEntry): Promise<void>;

  /**
   * Query audit log entries.
   * Optional - only implemented by providers with audit support.
   */
  getAuditLog?(params: GetAuditLogParams): Promise<AuditLogResult>;

  // ==========================================================================
  // Optional AI Tool Analytics Methods
  // ==========================================================================

  /**
   * Record AI tool usage.
   * Optional - only implemented by providers with analytics support.
   */
  recordAiToolUsage?(usage: AiToolUsageRecord): Promise<void>;

  /**
   * Get AI tool usage statistics.
   * Optional - only implemented by providers with analytics support.
   */
  getAiToolStats?(params: GetAiToolStatsParams): Promise<AiToolStats>;
}

/**
 * Parameters for getting a configuration value
 */
export interface ConfigGetParams {
  /** Type of entity */
  entityType: ConfigEntityType;
  /** Entity identifier */
  entityId: string;
  /** Scope to retrieve from */
  scope?: ConfigScope;
}

/**
 * Parameters for setting a configuration value
 */
export interface ConfigSetParams<T = unknown> {
  /** Type of entity */
  entityType: ConfigEntityType;
  /** Entity identifier */
  entityId: string;
  /** Value to set */
  value: T;
  /** Scope to set at */
  scope: ConfigScope;
  /** Metadata about the change */
  metadata?: {
    /** Who made the change */
    modifiedBy: string;
    /** Reason for the change */
    reason?: string;
  };
  /** Lock this value from overrides at lower scopes */
  locked?: boolean;
}

/**
 * Parameters for deleting a configuration value
 */
export interface ConfigDeleteParams {
  /** Type of entity */
  entityType: ConfigEntityType;
  /** Entity identifier */
  entityId: string;
  /** Scope to delete from */
  scope: ConfigScope;
}

/**
 * Parameters for listing configuration values
 */
export interface ConfigListParams {
  /** Filter by entity type */
  entityType?: ConfigEntityType;
  /** Filter by entity ID pattern (supports wildcards) */
  entityIdPattern?: string;
  /** Filter by scope */
  scope?: ConfigScope;
  /** Maximum number of results */
  limit?: number;
  /** Pagination cursor */
  cursor?: string;
}

/**
 * Result of listing configuration values
 */
export interface ConfigListResult {
  /** Configuration entries */
  items: ConfigEntry[];
  /** Pagination cursor for next page */
  nextCursor?: string;
  /** Total count (if available) */
  total?: number;
}

/**
 * A configuration entry
 */
export interface ConfigEntry<T = unknown> {
  /** Type of entity */
  entityType: ConfigEntityType;
  /** Entity identifier */
  entityId: string;
  /** The value */
  value: T;
  /** Scope the value is set at */
  scope: ConfigScope;
  /** When the value was created */
  createdAt: Date;
  /** When the value was last updated */
  updatedAt: Date;
  /** Who last modified the value */
  modifiedBy?: string;
  /** Whether this value is locked */
  locked?: boolean;
}

/**
 * A configuration value with metadata
 */
export interface ConfigValue<T = unknown> {
  /** The value */
  value: T;
  /** Scope the value was found at */
  scope: ConfigScope;
  /** Whether this value is locked */
  locked?: boolean;
  /** Variant this value is for (if applicable) */
  variant?: string;
}

/**
 * In-memory persistence provider for testing
 */
export class InMemoryPersistenceProvider implements PersistenceProvider {
  readonly id = 'in-memory';
  private readonly store: Map<string, ConfigEntry> = new Map();
  private readonly subscribers: Set<(change: ConfigChange) => void> = new Set();
  private readonly auditLog: AuditLogEntry[] = [];
  private auditSequence = 0;
  private ready = false;

  // ==========================================================================
  // Lifecycle Methods
  // ==========================================================================

  async initialize(): Promise<void> {
    this.ready = true;
  }

  isReady(): boolean {
    return this.ready;
  }

  async setup(): Promise<SetupResult> {
    return {
      success: true,
      operations: [
        {
          type: 'initialize',
          description: 'In-memory store initialized',
          skipped: this.ready,
        },
      ],
    };
  }

  async migrate(): Promise<MigrationResult> {
    return {
      success: true,
      toVersion: '1.0.0',
      migrationsApplied: [],
    };
  }

  async destroy(): Promise<void> {
    this.store.clear();
    this.subscribers.clear();
    this.auditLog.length = 0;
    this.ready = false;
  }

  // ==========================================================================
  // Core Configuration Methods
  // ==========================================================================

  async getConfig<T>(params: ConfigGetParams): Promise<ConfigValue<T> | null> {
    const key = this.buildKey(params.entityType, params.entityId, params.scope);
    const entry = this.store.get(key);

    if (!entry) {
      return null;
    }

    return {
      value: entry.value as T,
      scope: entry.scope,
      locked: entry.locked,
    };
  }

  async setConfig<T>(params: ConfigSetParams<T>): Promise<void> {
    const key = this.buildKey(params.entityType, params.entityId, params.scope);
    const existing = this.store.get(key);
    const now = new Date();

    const entry: ConfigEntry<T> = {
      entityType: params.entityType,
      entityId: params.entityId,
      value: params.value,
      scope: params.scope,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      modifiedBy: params.metadata?.modifiedBy,
      locked: params.locked,
    };

    this.store.set(key, entry as ConfigEntry);

    // Notify subscribers
    const change: ConfigChange = {
      entityType: params.entityType,
      entityId: params.entityId,
      previousValue: existing?.value,
      newValue: params.value,
      scope: params.scope,
      modifiedBy: params.metadata?.modifiedBy,
      timestamp: now.getTime(),
    };

    for (const callback of this.subscribers) {
      callback(change);
    }
  }

  async deleteConfig(params: ConfigDeleteParams): Promise<void> {
    const key = this.buildKey(params.entityType, params.entityId, params.scope);
    const existing = this.store.get(key);

    if (existing) {
      this.store.delete(key);

      // Notify subscribers
      const change: ConfigChange = {
        entityType: params.entityType,
        entityId: params.entityId,
        previousValue: existing.value,
        newValue: undefined,
        scope: params.scope,
        timestamp: Date.now(),
      };

      for (const callback of this.subscribers) {
        callback(change);
      }
    }
  }

  async listConfigs(params: ConfigListParams): Promise<ConfigListResult> {
    const items: ConfigEntry[] = [];

    for (const entry of this.store.values()) {
      // Filter by entity type
      if (params.entityType && entry.entityType !== params.entityType) {
        continue;
      }

      // Filter by entity ID pattern
      if (params.entityIdPattern) {
        const pattern = params.entityIdPattern.replace(/\*/g, '.*');
        if (!new RegExp(`^${pattern}$`).test(entry.entityId)) {
          continue;
        }
      }

      // Filter by scope
      if (params.scope) {
        if (params.scope.global !== entry.scope.global) continue;
        if (params.scope.tenantId && params.scope.tenantId !== entry.scope.tenantId) continue;
        if (params.scope.userId && params.scope.userId !== entry.scope.userId) continue;
      }

      items.push(entry);
    }

    // Apply pagination (the cursor is an offset)
    const limit = params.limit ?? 100;
    const offset = params.cursor ? parseInt(params.cursor, 10) || 0 : 0;
    const limitedItems = items.slice(offset, offset + limit);

    return {
      items: limitedItems,
      nextCursor: offset + limit < items.length ? String(offset + limit) : undefined,
      total: items.length,
    };
  }

  subscribe(callback: (change: ConfigChange) => void): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  async cleanup(): Promise<void> {
    this.store.clear();
    this.subscribers.clear();
  }

  // ==========================================================================
  // Audit Methods
  // ==========================================================================

  async createAuditLog(entry: AuditLogEntry): Promise<void> {
    this.auditLog.push({
      ...entry,
      id: entry.id ?? `audit-${++this.auditSequence}`,
      timestamp: entry.timestamp ?? new Date(),
    });
  }

  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    const matches = this.auditLog
      .filter((entry) => {
        if (params.userId && entry.userId !== params.userId) return false;
        if (params.tenantId && entry.tenantId !== params.tenantId) return false;
        if (params.category && entry.category !== params.category) return false;
        if (params.action && entry.action !== params.action) return false;
        if (params.entityType && entry.entityType !== params.entityType) return false;
        if (params.entityId && entry.entityId !== params.entityId) return false;
        if (params.startDate && entry.timestamp < params.startDate) return false;
        if (params.endDate && entry.timestamp > params.endDate) return false;
        return true;
      })
      // Newest first; entries written in the same millisecond keep reverse insertion order.
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => b.entry.timestamp.getTime() - a.entry.timestamp.getTime() || b.index - a.index)
      .map(({ entry }) => entry);

    const limit = params.limit ?? 100;
    const offset = params.cursor ? parseInt(params.cursor, 10) || 0 : 0;

    return {
      entries: matches.slice(offset, offset + limit),
      nextCursor: offset + limit < matches.length ? String(offset + limit) : undefined,
      total: matches.length,
    };
  }

  private buildKey(
    entityType: ConfigEntityType,
    entityId: string,
    scope?: ConfigScope
  ): string {
    const scopeKey = scope
      ? `${scope.global ? 'global' : ''}:${scope.tenantId ?? ''}:${scope.userId ?? ''}`
      : 'global::';
    return `${entityType}:${entityId}:${scopeKey}`;
  }
}
