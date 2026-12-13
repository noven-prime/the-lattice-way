/**
 * Azure Storage Persistence Provider
 *
 * Uses Azure Blob Storage for config storage and Azure Table Storage for audit logs and analytics.
 */

import { randomUUID } from 'node:crypto';
import {
  BlobServiceClient,
  ContainerClient,
} from '@azure/storage-blob';
import {
  TableClient,
  odata,
} from '@azure/data-tables';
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
 * Configuration for Azure Storage persistence
 */
export interface AzureStorageConfig {
  /** Azure Storage connection string */
  connectionString: string;
  /** Container name for config blobs (default: 'lattice-config') */
  configContainerName?: string;
  /** Table name for audit logs (default: 'latticeauditlog') */
  auditTableName?: string;
  /** Table name for AI tool stats (default: 'latticetoolstats') */
  toolStatsTableName?: string;
  /** Optional tenant ID for multi-tenant scenarios */
  tenantId?: string;
}

/**
 * Stored config entity in blob storage
 */
interface StoredConfig<T = unknown> {
  entityType: ConfigEntityType;
  entityId: string;
  value: T;
  scope: ConfigScope;
  createdAt: string;
  updatedAt: string;
  modifiedBy?: string;
  locked?: boolean;
}

/**
 * Azure Table entity for audit logs
 */
interface AuditLogEntity {
  partitionKey: string;
  rowKey: string;
  category: string;
  action: string;
  entityType?: string;
  entityId?: string;
  userId: string;
  tenantId?: string;
  previousValue: string; // JSON serialized
  newValue: string; // JSON serialized
  metadata: string; // JSON serialized
  requestContext: string; // JSON serialized
  timestamp: Date;
}

/**
 * Azure Table entity for tool usage
 */
interface ToolUsageEntity {
  partitionKey: string;
  rowKey: string;
  toolId: string;
  capabilityId: string;
  userId: string;
  tenantId?: string;
  success: boolean;
  durationMs: number;
  errorMessage?: string;
  metadata: string; // JSON serialized
  timestamp: Date;
}

type Unsubscribe = () => void;

/**
 * Azure Storage persistence provider for Lattice
 */
export class AzureStoragePersistenceProvider implements PersistenceProvider {
  readonly id = 'azure-storage';

  private config: AzureStorageConfig | null = null;
  private blobServiceClient: BlobServiceClient | null = null;
  private configContainer: ContainerClient | null = null;
  private auditTable: TableClient | null = null;
  private toolStatsTable: TableClient | null = null;
  private ready = false;
  private readonly subscribers: Set<(change: ConfigChange) => void> = new Set();

  // ============================================================
  // Lifecycle Methods
  // ============================================================

  /**
   * Initialize the provider with configuration
   */
  async initialize(config: Record<string, unknown>): Promise<void> {
    this.config = config as unknown as AzureStorageConfig;

    if (!this.config.connectionString) {
      throw new Error('Azure Storage connection string is required');
    }

    // Set defaults
    this.config.configContainerName = this.config.configContainerName ?? 'lattice-config';
    this.config.auditTableName = this.config.auditTableName ?? 'latticeauditlog';
    this.config.toolStatsTableName = this.config.toolStatsTableName ?? 'latticetoolstats';

    // Initialize blob service client
    this.blobServiceClient = BlobServiceClient.fromConnectionString(
      this.config.connectionString
    );

    this.configContainer = this.blobServiceClient.getContainerClient(
      this.config.configContainerName
    );

    this.auditTable = TableClient.fromConnectionString(
      this.config.connectionString,
      this.config.auditTableName
    );

    this.toolStatsTable = TableClient.fromConnectionString(
      this.config.connectionString,
      this.config.toolStatsTableName
    );
  }

  /**
   * Check if provider is ready
   */
  isReady(): boolean {
    return this.ready;
  }

  /**
   * Set up required resources (containers and tables)
   */
  async setup(): Promise<SetupResult> {
    if (!this.configContainer || !this.auditTable || !this.toolStatsTable) {
      return {
        success: false,
        operations: [{
          type: 'other',
          description: 'Provider not initialized',
        }],
      };
    }

    const operations: SetupResult['operations'] = [];

    try {
      // Create config container if not exists
      const containerResult = await this.configContainer.createIfNotExists();
      operations.push({
        type: 'create-container',
        description: `Blob container: ${this.config!.configContainerName}`,
        skipped: !containerResult.succeeded,
      });

      // Create audit log table if not exists
      try {
        await this.auditTable.createTable();
        operations.push({
          type: 'create-table',
          description: `Table: ${this.config!.auditTableName}`,
        });
      } catch (error) {
        if ((error as { statusCode?: number }).statusCode === 409) {
          operations.push({
            type: 'create-table',
            description: `Table: ${this.config!.auditTableName}`,
            skipped: true,
          });
        } else {
          throw error;
        }
      }

      // Create tool stats table if not exists
      try {
        await this.toolStatsTable.createTable();
        operations.push({
          type: 'create-table',
          description: `Table: ${this.config!.toolStatsTableName}`,
        });
      } catch (error) {
        if ((error as { statusCode?: number }).statusCode === 409) {
          operations.push({
            type: 'create-table',
            description: `Table: ${this.config!.toolStatsTableName}`,
            skipped: true,
          });
        } else {
          throw error;
        }
      }

      this.ready = true;

      return {
        success: true,
        operations,
      };
    } catch (error) {
      return {
        success: false,
        operations,
        warnings: [error instanceof Error ? error.message : 'Setup failed'],
      };
    }
  }

  /**
   * Run migrations (no-op for Azure Storage)
   */
  async migrate(): Promise<MigrationResult> {
    return {
      success: true,
      toVersion: '1.0.0',
      migrationsApplied: [],
    };
  }

  /**
   * Destroy resources (clean up)
   */
  async destroy(): Promise<void> {
    this.ready = false;
    this.blobServiceClient = null;
    this.configContainer = null;
    this.auditTable = null;
    this.toolStatsTable = null;
    this.subscribers.clear();
  }

  // ============================================================
  // Config Operations
  // ============================================================

  /**
   * Get a config by params
   */
  async getConfig<T = unknown>(params: ConfigGetParams): Promise<ConfigValue<T> | null> {
    if (!this.configContainer) {
      throw new Error('Provider not initialized');
    }

    const blobName = this.buildBlobName(params.entityType, params.entityId, params.scope);
    const blobClient = this.configContainer.getBlobClient(blobName);

    try {
      const downloadResponse = await blobClient.download();
      const content = await this.streamToString(downloadResponse.readableStreamBody!);
      const stored: StoredConfig<T> = JSON.parse(content);

      return {
        value: stored.value,
        scope: stored.scope,
        locked: stored.locked,
      };
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Set a config value
   */
  async setConfig<T = unknown>(params: ConfigSetParams<T>): Promise<void> {
    if (!this.configContainer) {
      throw new Error('Provider not initialized');
    }

    const blobName = this.buildBlobName(params.entityType, params.entityId, params.scope);
    const blobClient = this.configContainer.getBlockBlobClient(blobName);

    // Try to get existing config to preserve createdAt
    let existingCreatedAt: string | undefined;
    let previousValue: unknown;
    try {
      const existingBlobClient = this.configContainer.getBlobClient(blobName);
      const existingResponse = await existingBlobClient.download();
      const existingContent = await this.streamToString(existingResponse.readableStreamBody!);
      const existing: StoredConfig = JSON.parse(existingContent);
      existingCreatedAt = existing.createdAt;
      previousValue = existing.value;
    } catch {
      // Ignore - new config
    }

    const now = new Date().toISOString();
    const stored: StoredConfig<T> = {
      entityType: params.entityType,
      entityId: params.entityId,
      value: params.value,
      scope: params.scope,
      createdAt: existingCreatedAt ?? now,
      updatedAt: now,
      modifiedBy: params.metadata?.modifiedBy,
      locked: params.locked,
    };

    const content = JSON.stringify(stored, null, 2);
    await blobClient.upload(content, content.length, {
      blobHTTPHeaders: {
        blobContentType: 'application/json',
      },
    });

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
    if (!this.configContainer) {
      throw new Error('Provider not initialized');
    }

    const blobName = this.buildBlobName(params.entityType, params.entityId, params.scope);
    const blobClient = this.configContainer.getBlobClient(blobName);

    // Get existing value for change notification
    let previousValue: unknown;
    try {
      const downloadResponse = await blobClient.download();
      const content = await this.streamToString(downloadResponse.readableStreamBody!);
      const stored: StoredConfig = JSON.parse(content);
      previousValue = stored.value;
    } catch {
      // Ignore - already deleted
    }

    try {
      await blobClient.delete();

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
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode !== 404) {
        throw error;
      }
    }
  }

  /**
   * List all configs matching criteria
   */
  async listConfigs(params: ConfigListParams): Promise<ConfigListResult> {
    if (!this.configContainer) {
      throw new Error('Provider not initialized');
    }

    const items: ConfigEntry[] = [];
    const prefix = this.getTenantPrefix();

    for await (const blob of this.configContainer.listBlobsFlat({ prefix })) {
      try {
        const blobClient = this.configContainer.getBlobClient(blob.name);
        const downloadResponse = await blobClient.download();
        const content = await this.streamToString(downloadResponse.readableStreamBody!);
        const stored: StoredConfig = JSON.parse(content);

        // Apply filters
        if (params.entityType && stored.entityType !== params.entityType) {
          continue;
        }

        if (params.entityIdPattern) {
          const pattern = params.entityIdPattern.replace(/\*/g, '.*');
          if (!new RegExp(`^${pattern}$`).test(stored.entityId)) {
            continue;
          }
        }

        if (params.scope) {
          if (params.scope.global !== stored.scope.global) continue;
          if (params.scope.tenantId && params.scope.tenantId !== stored.scope.tenantId) continue;
          if (params.scope.userId && params.scope.userId !== stored.scope.userId) continue;
        }

        items.push({
          entityType: stored.entityType,
          entityId: stored.entityId,
          value: stored.value,
          scope: stored.scope,
          createdAt: new Date(stored.createdAt),
          updatedAt: new Date(stored.updatedAt),
          modifiedBy: stored.modifiedBy,
          locked: stored.locked,
        });
      } catch {
        // Skip invalid blobs
      }
    }

    // Apply limit
    const limit = params.limit ?? 100;
    const limitedItems = items.slice(0, limit);

    return {
      items: limitedItems,
      nextCursor: items.length > limit ? String(limit) : undefined,
      total: items.length,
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
    if (!this.auditTable) {
      throw new Error('Provider not initialized');
    }

    const partitionKey = this.getAuditPartitionKey(entry.timestamp);
    const rowKey = `${entry.timestamp.toISOString()}_${entry.id ?? randomUUID()}`;

    const entity: AuditLogEntity = {
      partitionKey,
      rowKey,
      category: entry.category,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      userId: entry.userId,
      tenantId: entry.tenantId ?? this.config?.tenantId,
      previousValue: JSON.stringify(entry.previousValue ?? null),
      newValue: JSON.stringify(entry.newValue ?? null),
      metadata: JSON.stringify(entry.metadata ?? {}),
      requestContext: JSON.stringify(entry.requestContext ?? {}),
      timestamp: entry.timestamp,
    };

    await this.auditTable.createEntity(entity);
  }

  /**
   * Get audit log entries
   */
  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    if (!this.auditTable) {
      throw new Error('Provider not initialized');
    }

    const filters: string[] = [];

    if (params.startDate) {
      filters.push(odata`Timestamp ge ${params.startDate}`);
    }
    if (params.endDate) {
      filters.push(odata`Timestamp le ${params.endDate}`);
    }
    if (params.userId) {
      filters.push(odata`userId eq ${params.userId}`);
    }
    if (params.category) {
      filters.push(odata`category eq ${params.category}`);
    }
    if (params.action) {
      filters.push(odata`action eq ${params.action}`);
    }
    if (params.entityType) {
      filters.push(odata`entityType eq ${params.entityType}`);
    }
    if (params.entityId) {
      filters.push(odata`entityId eq ${params.entityId}`);
    }

    const filterString = filters.length > 0 ? filters.join(' and ') : undefined;

    const entries: AuditLogEntry[] = [];
    const limit = params.limit ?? 100;

    for await (const entity of this.auditTable.listEntities<AuditLogEntity>({
      queryOptions: filterString ? { filter: filterString } : undefined,
    })) {
      if (entries.length >= limit) {
        break;
      }

      entries.push({
        id: entity.rowKey,
        category: entity.category as AuditLogEntry['category'],
        action: entity.action,
        entityType: entity.entityType as ConfigEntityType | undefined,
        entityId: entity.entityId,
        userId: entity.userId,
        tenantId: entity.tenantId,
        previousValue: JSON.parse(entity.previousValue ?? 'null'),
        newValue: JSON.parse(entity.newValue ?? 'null'),
        metadata: JSON.parse(entity.metadata ?? '{}'),
        requestContext: JSON.parse(entity.requestContext ?? '{}'),
        timestamp: new Date(entity.timestamp),
      });
    }

    return {
      entries,
      nextCursor: entries.length >= limit ? entries[entries.length - 1]?.id : undefined,
    };
  }

  // ============================================================
  // AI Tool Stats Operations
  // ============================================================

  /**
   * Record AI tool usage
   */
  async recordAiToolUsage(usage: AiToolUsageRecord): Promise<void> {
    if (!this.toolStatsTable) {
      throw new Error('Provider not initialized');
    }

    const partitionKey = this.getToolStatsPartitionKey(usage.timestamp);
    const rowKey = `${usage.timestamp.toISOString()}_${randomUUID()}`;

    const entity: ToolUsageEntity = {
      partitionKey,
      rowKey,
      toolId: usage.toolId,
      capabilityId: usage.capabilityId,
      userId: usage.userId,
      tenantId: usage.tenantId ?? this.config?.tenantId,
      success: usage.success,
      durationMs: usage.durationMs,
      errorMessage: usage.errorMessage,
      metadata: JSON.stringify(usage.metadata ?? {}),
      timestamp: usage.timestamp,
    };

    await this.toolStatsTable.createEntity(entity);
  }

  /**
   * Get AI tool statistics
   */
  async getAiToolStats(params: GetAiToolStatsParams): Promise<AiToolStats> {
    if (!this.toolStatsTable) {
      throw new Error('Provider not initialized');
    }

    const filters: string[] = [];

    filters.push(odata`Timestamp ge ${params.startDate}`);
    filters.push(odata`Timestamp le ${params.endDate}`);

    if (params.toolId) {
      filters.push(odata`toolId eq ${params.toolId}`);
    }
    if (params.capabilityId) {
      filters.push(odata`capabilityId eq ${params.capabilityId}`);
    }
    if (params.userId) {
      filters.push(odata`userId eq ${params.userId}`);
    }

    const filterString = filters.join(' and ');

    let totalCalls = 0;
    let successfulCalls = 0;
    let failedCalls = 0;
    let totalDuration = 0;
    let lastUsed: Date | undefined;

    for await (const entity of this.toolStatsTable.listEntities<ToolUsageEntity>({
      queryOptions: { filter: filterString },
    })) {
      totalCalls++;
      if (entity.success) {
        successfulCalls++;
      } else {
        failedCalls++;
      }
      totalDuration += entity.durationMs;

      const entityTimestamp = new Date(entity.timestamp);
      if (!lastUsed || entityTimestamp > lastUsed) {
        lastUsed = entityTimestamp;
      }
    }

    return {
      totalCalls,
      successfulCalls,
      failedCalls,
      averageDuration: totalCalls > 0 ? totalDuration / totalCalls : undefined,
      lastUsed,
    };
  }

  // ============================================================
  // Helper Methods
  // ============================================================

  /**
   * Get tenant prefix for blob names
   */
  private getTenantPrefix(): string {
    return this.config?.tenantId ? `${this.config.tenantId}/` : '';
  }

  /**
   * Build blob name from entity type, id, and scope
   */
  private buildBlobName(
    entityType: ConfigEntityType,
    entityId: string,
    scope?: ConfigScope
  ): string {
    const prefix = this.getTenantPrefix();
    const scopeKey = scope
      ? `${scope.global ? 'global' : ''}:${scope.tenantId ?? ''}:${scope.userId ?? ''}`
      : 'global::';
    return `${prefix}${entityType}/${entityId}/${scopeKey}.json`;
  }

  /**
   * Get partition key for audit logs (by day)
   */
  private getAuditPartitionKey(timestamp: Date): string {
    const tenantPrefix = this.config?.tenantId ? `${this.config.tenantId}_` : '';
    return `${tenantPrefix}${timestamp.toISOString().split('T')[0]}`;
  }

  /**
   * Get partition key for tool stats (by day)
   */
  private getToolStatsPartitionKey(timestamp: Date): string {
    const tenantPrefix = this.config?.tenantId ? `${this.config.tenantId}_` : '';
    return `${tenantPrefix}${timestamp.toISOString().split('T')[0]}`;
  }

  /**
   * Convert a readable stream to string
   */
  private async streamToString(readableStream: NodeJS.ReadableStream): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of readableStream) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf-8');
  }
}
