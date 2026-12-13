/**
 * Azure SQL Persistence Provider
 *
 * Uses Prisma ORM for database access to Azure SQL Database.
 */

import { PrismaClient, Prisma } from '@prisma/client';
import type {
  PersistenceProvider,
  ConfigGetParams,
  ConfigSetParams,
  ConfigDeleteParams,
  ConfigListParams,
  ConfigListResult,
  ConfigEntry,
  ConfigValue,
  ConfigScope,
  ConfigChange,
  ConfigEntityType,
  SetupResult,
  MigrationResult,
  // Using persistence-specific type aliases
  PersistenceAuditLogEntry as AuditLogEntry,
  PersistenceGetAuditLogParams as GetAuditLogParams,
  PersistenceAuditLogResult as AuditLogResult,
  AiToolUsageRecord,
  PersistenceGetAiToolStatsParams as GetAiToolStatsParams,
  AiToolStats,
} from '@the-lattice-way/core';

/**
 * Configuration for Azure SQL persistence
 */
export interface AzureSqlConfig {
  /** Prisma client instance (optional - will create one if not provided) */
  prisma?: PrismaClient;
  /** Database URL (if not using existing prisma client) */
  databaseUrl?: string;
  /** Optional tenant ID for multi-tenant scenarios */
  tenantId?: string;
}

type Unsubscribe = () => void;

/**
 * Azure SQL persistence provider for Lattice using Prisma
 */
export class AzureSqlPersistenceProvider implements PersistenceProvider {
  readonly id = 'azure-sql';

  private config: AzureSqlConfig | null = null;
  private prisma: PrismaClient | null = null;
  private ownsPrisma = false;
  private ready = false;
  private readonly subscribers: Set<(change: ConfigChange) => void> = new Set();

  // ============================================================
  // Lifecycle Methods
  // ============================================================

  /**
   * Initialize the provider with configuration
   */
  async initialize(config: Record<string, unknown>): Promise<void> {
    this.config = config as unknown as AzureSqlConfig;

    if (this.config.prisma) {
      // Use provided Prisma client
      this.prisma = this.config.prisma;
      this.ownsPrisma = false;
    } else {
      // Create new Prisma client
      this.prisma = new PrismaClient({
        datasources: this.config.databaseUrl
          ? { db: { url: this.config.databaseUrl } }
          : undefined,
      });
      this.ownsPrisma = true;
    }

    // Connect to database
    await this.prisma.$connect();
    this.ready = true;
  }

  /**
   * Check if provider is ready
   */
  isReady(): boolean {
    return this.ready;
  }

  /**
   * Set up required resources (run migrations)
   */
  async setup(): Promise<SetupResult> {
    // For Prisma, setup is handled via migrations
    // This is a no-op at runtime
    return {
      success: true,
      operations: [
        {
          type: 'initialize',
          description: 'Database connection established',
        },
      ],
    };
  }

  /**
   * Run migrations
   */
  async migrate(): Promise<MigrationResult> {
    // Migrations should be run via prisma migrate deploy
    // This is informational only
    return {
      success: true,
      toVersion: '1.0.0',
      migrationsApplied: [],
      warnings: ['Run `prisma migrate deploy` for production migrations'],
    };
  }

  /**
   * Destroy resources (disconnect)
   */
  async destroy(): Promise<void> {
    if (this.prisma && this.ownsPrisma) {
      await this.prisma.$disconnect();
    }
    this.prisma = null;
    this.ready = false;
    this.subscribers.clear();
  }

  // ============================================================
  // Config Operations
  // ============================================================

  /**
   * Get a config by params
   */
  async getConfig<T = unknown>(params: ConfigGetParams): Promise<ConfigValue<T> | null> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    const record = await this.prisma.latticeConfig.findFirst({
      where: {
        entityType: params.entityType,
        entityId: params.entityId,
        ...(params.scope ? this.scopeToWhere(params.scope) : {}),
      },
    });

    if (!record) {
      return null;
    }

    return {
      value: JSON.parse(record.value) as T,
      scope: this.recordToScope(record),
      locked: record.locked,
    };
  }

  /**
   * Set a config value
   */
  async setConfig<T = unknown>(params: ConfigSetParams<T>): Promise<void> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    // Get existing for change notification
    const existing = await this.prisma.latticeConfig.findFirst({
      where: {
        entityType: params.entityType,
        entityId: params.entityId,
        ...this.scopeToWhere(params.scope),
      },
    });

    const previousValue = existing ? JSON.parse(existing.value) : undefined;

    // Use find + create/update pattern since upsert has type issues with composite unique keys
    if (existing) {
      await this.prisma.latticeConfig.update({
        where: { id: existing.id },
        data: {
          value: JSON.stringify(params.value),
          locked: params.locked ?? false,
          modifiedBy: params.metadata?.modifiedBy,
        },
      });
    } else {
      await this.prisma.latticeConfig.create({
        data: {
          entityType: params.entityType,
          entityId: params.entityId,
          value: JSON.stringify(params.value),
          scopeGlobal: params.scope.global ?? null,
          scopeTenantId: params.scope.tenantId ?? null,
          scopeUserId: params.scope.userId ?? null,
          locked: params.locked ?? false,
          modifiedBy: params.metadata?.modifiedBy,
        },
      });
    }

    // Notify subscribers
    const change: ConfigChange = {
      entityType: params.entityType,
      entityId: params.entityId,
      previousValue,
      newValue: params.value,
      scope: params.scope,
      modifiedBy: params.metadata?.modifiedBy,
      timestamp: Date.now(),
    };

    for (const callback of this.subscribers) {
      callback(change);
    }
  }

  /**
   * Delete a config
   */
  async deleteConfig(params: ConfigDeleteParams): Promise<void> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    // Get existing for change notification
    const existing = await this.prisma.latticeConfig.findFirst({
      where: {
        entityType: params.entityType,
        entityId: params.entityId,
        ...this.scopeToWhere(params.scope),
      },
    });

    if (!existing) {
      return;
    }

    const previousValue = JSON.parse(existing.value);

    // Delete the record
    await this.prisma.latticeConfig.delete({
      where: { id: existing.id },
    });

    // Notify subscribers
    const change: ConfigChange = {
      entityType: params.entityType,
      entityId: params.entityId,
      previousValue,
      newValue: undefined,
      scope: params.scope,
      timestamp: Date.now(),
    };

    for (const callback of this.subscribers) {
      callback(change);
    }
  }

  /**
   * List all configs matching criteria
   */
  async listConfigs(params: ConfigListParams): Promise<ConfigListResult> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    const where: Prisma.LatticeConfigWhereInput = {};

    if (params.entityType) {
      where.entityType = params.entityType;
    }

    if (params.entityIdPattern) {
      // Convert pattern to SQL LIKE pattern
      const likePattern = params.entityIdPattern.replace(/\*/g, '%').replace(/\?/g, '_');
      where.entityId = { contains: likePattern.replace(/%/g, '') };
    }

    if (params.scope) {
      Object.assign(where, this.scopeToWhere(params.scope));
    }

    const limit = params.limit ?? 100;
    const skip = params.cursor ? parseInt(params.cursor, 10) : 0;

    const [records, total] = await Promise.all([
      this.prisma.latticeConfig.findMany({
        where,
        take: limit,
        skip,
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.latticeConfig.count({ where }),
    ]);

    const items: ConfigEntry[] = records.map((record) => ({
      entityType: record.entityType as ConfigEntityType,
      entityId: record.entityId,
      value: JSON.parse(record.value),
      scope: this.recordToScope(record),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      modifiedBy: record.modifiedBy ?? undefined,
      locked: record.locked,
    }));

    return {
      items,
      nextCursor: skip + records.length < total ? String(skip + records.length) : undefined,
      total,
    };
  }

  /**
   * Subscribe to configuration changes
   */
  subscribe(callback: (change: ConfigChange) => void): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  /**
   * Cleanup resources (deprecated)
   */
  async cleanup(): Promise<void> {
    await this.destroy();
  }

  // ============================================================
  // Audit Log Operations
  // ============================================================

  /**
   * Create an audit log entry
   */
  async createAuditLog(entry: AuditLogEntry): Promise<void> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    await this.prisma.latticeAuditLog.create({
      data: {
        timestamp: entry.timestamp,
        userId: entry.userId,
        tenantId: entry.tenantId ?? this.config?.tenantId,
        category: entry.category,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        previousValue: entry.previousValue ? JSON.stringify(entry.previousValue) : null,
        newValue: entry.newValue ? JSON.stringify(entry.newValue) : null,
        metadata: entry.metadata ? JSON.stringify(entry.metadata) : null,
        requestContext: entry.requestContext ? JSON.stringify(entry.requestContext) : null,
      },
    });
  }

  /**
   * Get audit log entries
   */
  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    const where: Prisma.LatticeAuditLogWhereInput = {};

    if (params.startDate) {
      where.timestamp = { ...(where.timestamp as object), gte: params.startDate };
    }
    if (params.endDate) {
      where.timestamp = { ...(where.timestamp as object), lte: params.endDate };
    }
    if (params.userId) {
      where.userId = params.userId;
    }
    if (params.tenantId) {
      where.tenantId = params.tenantId;
    }
    if (params.category) {
      where.category = params.category;
    }
    if (params.action) {
      where.action = params.action;
    }
    if (params.entityType) {
      where.entityType = params.entityType;
    }
    if (params.entityId) {
      where.entityId = params.entityId;
    }

    const limit = params.limit ?? 100;
    const cursor = params.cursor;

    const records = await this.prisma.latticeAuditLog.findMany({
      where,
      take: limit,
      skip: cursor ? 1 : 0,
      cursor: cursor ? { id: cursor } : undefined,
      orderBy: { timestamp: 'desc' },
    });

    const entries: AuditLogEntry[] = records.map((record) => ({
      id: record.id,
      timestamp: record.timestamp,
      userId: record.userId,
      tenantId: record.tenantId ?? undefined,
      category: record.category as AuditLogEntry['category'],
      action: record.action,
      entityType: record.entityType as ConfigEntityType | undefined,
      entityId: record.entityId ?? undefined,
      previousValue: record.previousValue ? JSON.parse(record.previousValue) : undefined,
      newValue: record.newValue ? JSON.parse(record.newValue) : undefined,
      metadata: record.metadata ? JSON.parse(record.metadata) : undefined,
      requestContext: record.requestContext ? JSON.parse(record.requestContext) : undefined,
    }));

    return {
      entries,
      nextCursor: records.length === limit ? records[records.length - 1]?.id : undefined,
    };
  }

  // ============================================================
  // AI Tool Stats Operations
  // ============================================================

  /**
   * Record AI tool usage
   */
  async recordAiToolUsage(usage: AiToolUsageRecord): Promise<void> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    await this.prisma.latticeAiToolUsage.create({
      data: {
        timestamp: usage.timestamp,
        toolId: usage.toolId,
        capabilityId: usage.capabilityId,
        userId: usage.userId,
        tenantId: usage.tenantId ?? this.config?.tenantId,
        success: usage.success,
        durationMs: usage.durationMs,
        errorMessage: usage.errorMessage,
        metadata: usage.metadata ? JSON.stringify(usage.metadata) : null,
      },
    });
  }

  /**
   * Get AI tool statistics
   */
  async getAiToolStats(params: GetAiToolStatsParams): Promise<AiToolStats> {
    if (!this.prisma) {
      throw new Error('Provider not initialized');
    }

    const where: Prisma.LatticeAiToolUsageWhereInput = {
      timestamp: {
        gte: params.startDate,
        lte: params.endDate,
      },
    };

    if (params.toolId) {
      where.toolId = params.toolId;
    }
    if (params.capabilityId) {
      where.capabilityId = params.capabilityId;
    }
    if (params.userId) {
      where.userId = params.userId;
    }
    if (params.tenantId) {
      where.tenantId = params.tenantId;
    }

    // Aggregate stats
    const [aggregates, lastRecord] = await Promise.all([
      this.prisma.latticeAiToolUsage.aggregate({
        where,
        _count: true,
        _avg: { durationMs: true },
      }),
      this.prisma.latticeAiToolUsage.findFirst({
        where,
        orderBy: { timestamp: 'desc' },
        select: { timestamp: true },
      }),
    ]);

    // Get success/failure counts
    const successCount = await this.prisma.latticeAiToolUsage.count({
      where: { ...where, success: true },
    });

    const totalCalls = aggregates._count;
    const failedCalls = totalCalls - successCount;

    return {
      totalCalls,
      successfulCalls: successCount,
      failedCalls,
      averageDuration: aggregates._avg.durationMs ?? undefined,
      lastUsed: lastRecord?.timestamp,
    };
  }

  // ============================================================
  // Helper Methods
  // ============================================================

  /**
   * Convert scope to Prisma where clause
   */
  private scopeToWhere(scope: ConfigScope): Prisma.LatticeConfigWhereInput {
    return {
      scopeGlobal: scope.global ?? null,
      scopeTenantId: scope.tenantId ?? null,
      scopeUserId: scope.userId ?? null,
    };
  }

  /**
   * Convert database record to ConfigScope
   */
  private recordToScope(record: {
    scopeGlobal: boolean | null;
    scopeTenantId: string | null;
    scopeUserId: string | null;
  }): ConfigScope {
    return {
      global: record.scopeGlobal ?? undefined,
      tenantId: record.scopeTenantId ?? undefined,
      userId: record.scopeUserId ?? undefined,
    };
  }
}
