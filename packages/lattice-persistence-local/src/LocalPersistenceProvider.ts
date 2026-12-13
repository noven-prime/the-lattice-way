/**
 * Local File-Based Persistence Provider
 *
 * Provides file-based persistence for Lattice configuration.
 * Stores data in JSON files organized by entity type and scope.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  PersistenceProvider,
  ConfigGetParams,
  ConfigSetParams,
  ConfigDeleteParams,
  ConfigListParams,
  ConfigListResult,
  ConfigEntry,
  ConfigValue,
  Unsubscribe,
  SetupResult,
  MigrationResult,
  PersistenceAuditLogEntry as AuditLogEntry,
  PersistenceGetAuditLogParams as GetAuditLogParams,
  PersistenceAuditLogResult as AuditLogResult,
  AiToolUsageRecord,
  PersistenceGetAiToolStatsParams as GetAiToolStatsParams,
  AiToolStats,
  ConfigChange,
  ConfigScope,
  ConfigEntityType,
} from '@the-lattice-way/core';

/**
 * Configuration for LocalPersistenceProvider
 */
export interface LocalPersistenceConfig {
  /** Base directory for storing data */
  dataDir: string;
  /** Whether to pretty-print JSON files */
  prettyPrint?: boolean;
  /** Enable audit logging */
  enableAudit?: boolean;
  /** Enable AI tool analytics */
  enableAnalytics?: boolean;
}

/**
 * Internal data structure for stored entries
 */
interface StoredData {
  version: string;
  entries: Record<string, ConfigEntry>;
}

/**
 * Internal audit log structure
 */
interface AuditLogData {
  version: string;
  entries: AuditLogEntry[];
}

/**
 * Internal analytics structure
 */
interface AnalyticsData {
  version: string;
  toolUsage: AiToolUsageRecord[];
}

/**
 * Local file-based persistence provider
 */
export class LocalPersistenceProvider implements PersistenceProvider {
  readonly id = 'local';

  private config: LocalPersistenceConfig | null = null;
  private ready = false;
  private subscribers: Set<(change: ConfigChange) => void> = new Set();
  private dataCache: Map<string, StoredData> = new Map();

  // ==========================================================================
  // Lifecycle Methods
  // ==========================================================================

  async initialize(config: Record<string, unknown>): Promise<void> {
    this.config = config as unknown as LocalPersistenceConfig;

    if (!this.config.dataDir) {
      throw new Error('LocalPersistenceProvider requires dataDir configuration');
    }

    // Ensure data directory exists
    await fs.mkdir(this.config.dataDir, { recursive: true });

    this.ready = true;
  }

  isReady(): boolean {
    return this.ready;
  }

  async setup(): Promise<SetupResult> {
    if (!this.config) {
      throw new Error('Provider not initialized');
    }

    const operations: SetupResult['operations'] = [];

    // Create subdirectories
    const dirs = ['config', 'audit', 'analytics'];
    for (const dir of dirs) {
      const dirPath = path.join(this.config.dataDir, dir);
      try {
        await fs.mkdir(dirPath, { recursive: true });
        operations.push({
          type: 'create-container',
          description: `Created directory: ${dir}`,
        });
      } catch {
        operations.push({
          type: 'create-container',
          description: `Directory exists: ${dir}`,
          skipped: true,
        });
      }
    }

    return {
      success: true,
      operations,
    };
  }

  async migrate(): Promise<MigrationResult> {
    // No migrations needed for file-based storage
    return {
      success: true,
      toVersion: '1.0.0',
      migrationsApplied: [],
    };
  }

  async destroy(): Promise<void> {
    this.dataCache.clear();
    this.subscribers.clear();
    this.ready = false;
  }

  // ==========================================================================
  // Core Configuration Methods
  // ==========================================================================

  async getConfig<T>(params: ConfigGetParams): Promise<ConfigValue<T> | null> {
    const data = await this.loadData(params.entityType);
    const key = this.buildEntryKey(params.entityId, params.scope);
    const entry = data.entries[key];

    if (!entry) {
      // Try to find in broader scope if user-specific not found
      if (params.scope?.userId) {
        const tenantKey = this.buildEntryKey(params.entityId, {
          ...params.scope,
          userId: undefined,
        });
        const tenantEntry = data.entries[tenantKey];
        if (tenantEntry) {
          return {
            value: tenantEntry.value as T,
            scope: tenantEntry.scope,
            locked: tenantEntry.locked,
          };
        }
      }

      // Try global scope
      if (params.scope?.tenantId) {
        const globalKey = this.buildEntryKey(params.entityId, { global: true });
        const globalEntry = data.entries[globalKey];
        if (globalEntry) {
          return {
            value: globalEntry.value as T,
            scope: globalEntry.scope,
            locked: globalEntry.locked,
          };
        }
      }

      return null;
    }

    return {
      value: entry.value as T,
      scope: entry.scope,
      locked: entry.locked,
    };
  }

  async setConfig<T>(params: ConfigSetParams<T>): Promise<void> {
    const data = await this.loadData(params.entityType);
    const key = this.buildEntryKey(params.entityId, params.scope);
    const existing = data.entries[key];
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

    data.entries[key] = entry as ConfigEntry;
    await this.saveData(params.entityType, data);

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
    const data = await this.loadData(params.entityType);
    const key = this.buildEntryKey(params.entityId, params.scope);
    const existing = data.entries[key];

    if (existing) {
      delete data.entries[key];
      await this.saveData(params.entityType, data);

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

    // Load from specific entity type or all
    const entityTypes: ConfigEntityType[] = params.entityType
      ? [params.entityType]
      : ['surface', 'experience', 'capability', 'feature', 'scope', 'ai-tool', 'config', 'variant'];

    for (const entityType of entityTypes) {
      const data = await this.loadData(entityType);

      for (const entry of Object.values(data.entries)) {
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
    }

    // Sort by updatedAt descending
    items.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    // Apply pagination
    const limit = params.limit ?? 100;
    const offset = params.cursor ? parseInt(params.cursor, 10) : 0;
    const paginatedItems = items.slice(offset, offset + limit);

    return {
      items: paginatedItems,
      nextCursor: offset + limit < items.length ? String(offset + limit) : undefined,
      total: items.length,
    };
  }

  subscribe(callback: (change: ConfigChange) => void): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  async cleanup(): Promise<void> {
    await this.destroy();
  }

  // ==========================================================================
  // Optional Audit Methods
  // ==========================================================================

  async createAuditLog(entry: AuditLogEntry): Promise<void> {
    if (!this.config?.enableAudit) {
      return;
    }

    const auditData = await this.loadAuditData();

    // Generate ID if not provided
    const auditEntry: AuditLogEntry = {
      ...entry,
      id: entry.id ?? randomUUID(),
    };

    auditData.entries.push(auditEntry);

    // Keep only last 10000 entries
    if (auditData.entries.length > 10000) {
      auditData.entries = auditData.entries.slice(-10000);
    }

    await this.saveAuditData(auditData);
  }

  async getAuditLog(params: GetAuditLogParams): Promise<AuditLogResult> {
    const auditData = await this.loadAuditData();
    let entries = auditData.entries;

    // Apply filters
    if (params.userId) {
      entries = entries.filter((e) => e.userId === params.userId);
    }
    if (params.tenantId) {
      entries = entries.filter((e) => e.tenantId === params.tenantId);
    }
    if (params.category) {
      entries = entries.filter((e) => e.category === params.category);
    }
    if (params.action) {
      entries = entries.filter((e) => e.action === params.action);
    }
    if (params.entityType) {
      entries = entries.filter((e) => e.entityType === params.entityType);
    }
    if (params.entityId) {
      entries = entries.filter((e) => e.entityId === params.entityId);
    }
    if (params.startDate) {
      entries = entries.filter((e) => e.timestamp >= params.startDate!);
    }
    if (params.endDate) {
      entries = entries.filter((e) => e.timestamp <= params.endDate!);
    }

    // Sort by timestamp descending
    entries.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

    // Apply pagination
    const limit = params.limit ?? 100;
    const offset = params.cursor ? parseInt(params.cursor, 10) : 0;
    const paginatedEntries = entries.slice(offset, offset + limit);

    return {
      entries: paginatedEntries,
      nextCursor: offset + limit < entries.length ? String(offset + limit) : undefined,
      total: entries.length,
    };
  }

  // ==========================================================================
  // Optional AI Tool Analytics Methods
  // ==========================================================================

  async recordAiToolUsage(usage: AiToolUsageRecord): Promise<void> {
    if (!this.config?.enableAnalytics) {
      return;
    }

    const analyticsData = await this.loadAnalyticsData();
    analyticsData.toolUsage.push(usage);

    // Keep only last 30 days of data
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    analyticsData.toolUsage = analyticsData.toolUsage.filter(
      (u) => u.timestamp >= thirtyDaysAgo
    );

    await this.saveAnalyticsData(analyticsData);
  }

  async getAiToolStats(params: GetAiToolStatsParams): Promise<AiToolStats> {
    const analyticsData = await this.loadAnalyticsData();

    let usage = analyticsData.toolUsage.filter(
      (u) => u.timestamp >= params.startDate && u.timestamp <= params.endDate
    );

    // Apply filters
    if (params.toolId) {
      usage = usage.filter((u) => u.toolId === params.toolId);
    }
    if (params.capabilityId) {
      usage = usage.filter((u) => u.capabilityId === params.capabilityId);
    }
    if (params.userId) {
      usage = usage.filter((u) => u.userId === params.userId);
    }
    if (params.tenantId) {
      usage = usage.filter((u) => u.tenantId === params.tenantId);
    }

    const successfulCalls = usage.filter((u) => u.success).length;
    const failedCalls = usage.filter((u) => !u.success).length;
    const totalDuration = usage.reduce((sum, u) => sum + u.durationMs, 0);

    return {
      totalCalls: usage.length,
      successfulCalls,
      failedCalls,
      averageDuration: usage.length > 0 ? totalDuration / usage.length : undefined,
      lastUsed: usage.length > 0 ? usage[usage.length - 1].timestamp : undefined,
    };
  }

  // ==========================================================================
  // Private Methods
  // ==========================================================================

  private buildEntryKey(entityId: string, scope?: ConfigScope): string {
    const scopeKey = scope
      ? `${scope.global ? 'global' : ''}:${scope.tenantId ?? ''}:${scope.userId ?? ''}`
      : 'global::';
    return `${entityId}:${scopeKey}`;
  }

  private getDataFilePath(entityType: ConfigEntityType): string {
    if (!this.config) {
      throw new Error('Provider not initialized');
    }
    return path.join(this.config.dataDir, 'config', `${entityType}.json`);
  }

  private async loadData(entityType: ConfigEntityType): Promise<StoredData> {
    const cacheKey = entityType;
    const cached = this.dataCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const filePath = this.getDataFilePath(entityType);
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const data = JSON.parse(content, (key, value) => {
        // Revive Date objects
        if (key === 'createdAt' || key === 'updatedAt' || key === 'timestamp') {
          return new Date(value);
        }
        return value;
      }) as StoredData;
      this.dataCache.set(cacheKey, data);
      return data;
    } catch {
      const data: StoredData = { version: '1.0.0', entries: {} };
      this.dataCache.set(cacheKey, data);
      return data;
    }
  }

  private async saveData(entityType: ConfigEntityType, data: StoredData): Promise<void> {
    const filePath = this.getDataFilePath(entityType);
    const content = this.config?.prettyPrint
      ? JSON.stringify(data, null, 2)
      : JSON.stringify(data);
    await fs.writeFile(filePath, content, 'utf-8');
    this.dataCache.set(entityType, data);
  }

  private async loadAuditData(): Promise<AuditLogData> {
    if (!this.config) {
      throw new Error('Provider not initialized');
    }

    const filePath = path.join(this.config.dataDir, 'audit', 'audit.json');
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(content, (key, value) => {
        if (key === 'timestamp') {
          return new Date(value);
        }
        return value;
      }) as AuditLogData;
    } catch {
      return { version: '1.0.0', entries: [] };
    }
  }

  private async saveAuditData(data: AuditLogData): Promise<void> {
    if (!this.config) {
      throw new Error('Provider not initialized');
    }

    const filePath = path.join(this.config.dataDir, 'audit', 'audit.json');
    const content = this.config?.prettyPrint
      ? JSON.stringify(data, null, 2)
      : JSON.stringify(data);
    await fs.writeFile(filePath, content, 'utf-8');
  }

  private async loadAnalyticsData(): Promise<AnalyticsData> {
    if (!this.config) {
      throw new Error('Provider not initialized');
    }

    const filePath = path.join(this.config.dataDir, 'analytics', 'analytics.json');
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(content, (key, value) => {
        if (key === 'timestamp') {
          return new Date(value);
        }
        return value;
      }) as AnalyticsData;
    } catch {
      return { version: '1.0.0', toolUsage: [] };
    }
  }

  private async saveAnalyticsData(data: AnalyticsData): Promise<void> {
    if (!this.config) {
      throw new Error('Provider not initialized');
    }

    const filePath = path.join(this.config.dataDir, 'analytics', 'analytics.json');
    const content = this.config?.prettyPrint
      ? JSON.stringify(data, null, 2)
      : JSON.stringify(data);
    await fs.writeFile(filePath, content, 'utf-8');
  }
}
