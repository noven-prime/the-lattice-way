/**
 * Prisma Settings Handler
 *
 * SettingsHandler implementation using Prisma ORM.
 * Persists capability settings to the database with scope support.
 */

import type { SettingsHandler, StoredSetting } from '../../types/index.js';

/**
 * Prisma client interface (minimal required interface)
 */
interface PrismaClientLike {
  [key: string]: unknown;
}

/**
 * Prisma model delegate for settings
 */
interface SettingsModelDelegate {
  upsert(args: {
    where: Record<string, unknown>;
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }): Promise<unknown>;
  findUnique(args: { where: Record<string, unknown> }): Promise<SettingRecord | null>;
  findMany(args: { where: Record<string, unknown> }): Promise<SettingRecord[]>;
  delete(args: { where: Record<string, unknown> }): Promise<unknown>;
}

/**
 * Database record shape for settings
 */
interface SettingRecord {
  id: string;
  key: string;
  value: string;
  scopeType: string;
  scopeId: string;
  isLocked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Configuration for PrismaSettingsHandler
 */
export interface PrismaSettingsHandlerConfig {
  /** Prisma client instance */
  client: PrismaClientLike;
  /** Model name for settings table (default: 'lattice_setting') */
  modelName?: string;
}

/**
 * Prisma Settings Handler
 *
 * Provides persistent storage for capability settings using Prisma.
 * Settings are stored with composite key: (key, scopeType, scopeId)
 */
export class PrismaSettingsHandler implements SettingsHandler {
  readonly id = 'prisma-settings';

  private readonly client: PrismaClientLike;
  private readonly modelName: string;

  constructor(config: PrismaSettingsHandlerConfig) {
    this.client = config.client;
    this.modelName = config.modelName ?? 'lattice_setting';
  }

  /**
   * Get the Prisma model delegate for settings
   */
  private getModel(): SettingsModelDelegate {
    const delegate = this.client[this.modelName];
    if (!delegate || typeof delegate !== 'object') {
      throw new Error(
        `Prisma model "${this.modelName}" not found. ` +
          'Make sure to add the lattice_setting model to your Prisma schema.'
      );
    }
    return delegate as SettingsModelDelegate;
  }

  /**
   * Store a setting value
   */
  async setSetting(key: string, value: StoredSetting): Promise<void> {
    const model = this.getModel();

    await model.upsert({
      where: {
        key_scopeType_scopeId: {
          key,
          scopeType: value.scope.type,
          scopeId: value.scope.id,
        },
      },
      create: {
        key,
        value: JSON.stringify(value.value),
        scopeType: value.scope.type,
        scopeId: value.scope.id,
        isLocked: value.isLocked,
      },
      update: {
        value: JSON.stringify(value.value),
        isLocked: value.isLocked,
      },
    });
  }

  /**
   * Retrieve a setting value for a specific scope
   */
  async getSetting(
    key: string,
    scope: { type: string; id: string }
  ): Promise<StoredSetting | null> {
    const model = this.getModel();

    const record = await model.findUnique({
      where: {
        key_scopeType_scopeId: {
          key,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
    });

    if (!record) return null;

    return this.recordToStoredSetting(record);
  }

  /**
   * Delete a setting value at a specific scope
   */
  async deleteSetting(
    key: string,
    scope: { type: string; id: string }
  ): Promise<boolean> {
    const model = this.getModel();

    try {
      await model.delete({
        where: {
          key_scopeType_scopeId: {
            key,
            scopeType: scope.type,
            scopeId: scope.id,
          },
        },
      });
      return true;
    } catch {
      // Record not found
      return false;
    }
  }

  /**
   * Get all settings for a scope
   */
  async getSettingsForScope(
    scope: { type: string; id: string }
  ): Promise<Map<string, StoredSetting>> {
    const model = this.getModel();

    const records = await model.findMany({
      where: {
        scopeType: scope.type,
        scopeId: scope.id,
      },
    });

    const result = new Map<string, StoredSetting>();
    for (const record of records) {
      result.set(record.key, this.recordToStoredSetting(record));
    }

    return result;
  }

  /**
   * Get all settings matching a prefix (e.g., all settings for a capability)
   */
  async getSettingsByPrefix(
    prefix: string,
    scope: { type: string; id: string }
  ): Promise<Map<string, StoredSetting>> {
    const model = this.getModel();

    const records = await model.findMany({
      where: {
        key: { startsWith: prefix },
        scopeType: scope.type,
        scopeId: scope.id,
      },
    });

    const result = new Map<string, StoredSetting>();
    for (const record of records) {
      result.set(record.key, this.recordToStoredSetting(record));
    }

    return result;
  }

  /**
   * Convert a database record to StoredSetting
   */
  private recordToStoredSetting(record: SettingRecord): StoredSetting {
    return {
      value: JSON.parse(record.value),
      scope: {
        type: record.scopeType,
        id: record.scopeId,
      },
      isLocked: record.isLocked,
    };
  }
}

/**
 * In-memory settings handler for testing or when persistence is not needed
 */
export class InMemorySettingsHandler implements SettingsHandler {
  readonly id = 'in-memory-settings';

  private readonly values: Map<string, StoredSetting> = new Map();

  /**
   * Generate a storage key
   */
  private getStorageKey(key: string, scope: { type: string; id: string }): string {
    return `${key}:${scope.type}:${scope.id}`;
  }

  async setSetting(key: string, value: StoredSetting): Promise<void> {
    const storageKey = this.getStorageKey(key, value.scope);
    this.values.set(storageKey, value);
  }

  async getSetting(
    key: string,
    scope: { type: string; id: string }
  ): Promise<StoredSetting | null> {
    const storageKey = this.getStorageKey(key, scope);
    return this.values.get(storageKey) ?? null;
  }

  async deleteSetting(
    key: string,
    scope: { type: string; id: string }
  ): Promise<boolean> {
    const storageKey = this.getStorageKey(key, scope);
    return this.values.delete(storageKey);
  }

  async getSettingsForScope(
    scope: { type: string; id: string }
  ): Promise<Map<string, StoredSetting>> {
    const suffix = `:${scope.type}:${scope.id}`;
    const result = new Map<string, StoredSetting>();

    for (const [storageKey, value] of this.values.entries()) {
      if (storageKey.endsWith(suffix)) {
        // Extract the original key by removing the suffix
        const key = storageKey.slice(0, -suffix.length);
        result.set(key, value);
      }
    }

    return result;
  }

  async getSettingsByPrefix(
    prefix: string,
    scope: { type: string; id: string }
  ): Promise<Map<string, StoredSetting>> {
    const suffix = `:${scope.type}:${scope.id}`;
    const result = new Map<string, StoredSetting>();

    for (const [storageKey, value] of this.values.entries()) {
      if (storageKey.startsWith(prefix) && storageKey.endsWith(suffix)) {
        const key = storageKey.slice(0, -suffix.length);
        result.set(key, value);
      }
    }

    return result;
  }

  /**
   * Clear all settings (for testing)
   */
  clear(): void {
    this.values.clear();
  }
}
