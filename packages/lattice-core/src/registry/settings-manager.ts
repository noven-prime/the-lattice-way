/**
 * Settings Manager
 *
 * Manages capability settings with cascading scope resolution.
 * Settings can be set at any scope level and cascade down to children.
 * Settings can be locked to prevent child scope overrides.
 *
 * Supports optional persistence via SettingsHandler injection.
 * When a handler is provided, settings are persisted to the database.
 * Without a handler, settings are stored in-memory (for testing or ephemeral use).
 */

import type {
  ScopeContext,
  SettingDefinition,
  ResolvedSetting,
  LatticeCapabilityDefinition,
  SettingsHandler,
  StoredSetting,
} from '../types/index.js';
import type { ScopeManager } from './scope-manager.js';

/**
 * Parameters for setting a setting value
 */
export interface SetSettingParams {
  capabilityId: string;
  key: string;
  scope: ScopeContext;
  value: unknown;
  locked?: boolean;
}

/**
 * Configuration for SettingsManager
 */
export interface SettingsManagerConfig {
  /** Scope manager for hierarchy resolution */
  scopeManager: ScopeManager;
  /** Optional handler for persistent storage */
  handler?: SettingsHandler;
}

/**
 * Settings Manager
 *
 * Handles cascading settings resolution across scope hierarchy.
 * Supports both in-memory and persistent storage via handlers.
 */
export class SettingsManager {
  private readonly scopeManager: ScopeManager;
  private readonly handler: SettingsHandler | null;
  private readonly definitions: Map<string, Map<string, SettingDefinition>> = new Map();
  // In-memory cache (used when no handler, or as cache layer)
  private readonly cache: Map<string, StoredSetting> = new Map();

  constructor(config: SettingsManagerConfig);
  /** @deprecated Use config object instead */
  constructor(scopeManager: ScopeManager);
  constructor(configOrScopeManager: SettingsManagerConfig | ScopeManager) {
    if ('scopeManager' in configOrScopeManager) {
      // New config object format
      this.scopeManager = configOrScopeManager.scopeManager;
      this.handler = configOrScopeManager.handler ?? null;
    } else {
      // Legacy: direct ScopeManager (backward compatible)
      this.scopeManager = configOrScopeManager;
      this.handler = null;
    }
  }

  /**
   * Register setting definitions for a capability
   */
  registerCapabilitySettings(definition: LatticeCapabilityDefinition): void {
    const settings = new Map<string, SettingDefinition>();

    // Capability-level settings
    if (definition.settings) {
      for (const setting of definition.settings) {
        settings.set(setting.key, setting);
      }
    }

    // Feature-level settings
    for (const feature of definition.features) {
      if (feature.settings) {
        for (const setting of feature.settings) {
          // Prefix feature settings with feature ID
          settings.set(`${feature.id}:${setting.key}`, setting);
        }
      }
    }

    this.definitions.set(definition.id, settings);
  }

  /**
   * Unregister settings for a capability
   */
  unregisterCapabilitySettings(capabilityId: string): void {
    this.definitions.delete(capabilityId);

    // Remove from cache
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${capabilityId}:`)) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Get a setting definition
   */
  getSettingDefinition(
    capabilityId: string,
    key: string
  ): SettingDefinition | undefined {
    return this.definitions.get(capabilityId)?.get(key);
  }

  /**
   * Set a setting value at a specific scope
   */
  async setSetting(params: SetSettingParams): Promise<void> {
    const { capabilityId, key, scope, value, locked = false } = params;

    const definition = this.getSettingDefinition(capabilityId, key);
    if (!definition) {
      throw new Error(
        `Setting "${key}" not found for capability "${capabilityId}"`
      );
    }

    // Check if setting is locked at a parent scope
    if (await this.isSettingLocked(capabilityId, key, scope)) {
      throw new Error(
        `Setting "${key}" is locked at a parent scope and cannot be overridden`
      );
    }

    // Check minimum scope level
    if (definition.scope?.minScope) {
      const minLevel = this.scopeManager.getScopeLevel(definition.scope.minScope);
      const currentLevel = this.scopeManager.getScopeLevel(scope.type);
      if (currentLevel < minLevel) {
        throw new Error(
          `Setting "${key}" requires minimum scope level "${definition.scope.minScope}"`
        );
      }
    }

    // Validate the value
    this.validateSettingValue(definition, value);

    // Build the storage key and stored value
    const storageKey = this.getStorageKey(capabilityId, key, scope);
    const stored: StoredSetting = { value, scope, isLocked: locked };

    // Persist to handler if available
    if (this.handler) {
      await this.handler.setSetting(storageKey, stored);
    }

    // Always update cache
    this.cache.set(storageKey, stored);
  }

  /**
   * Synchronous version for backward compatibility
   * @deprecated Use async setSetting instead
   */
  setSettingSync(params: SetSettingParams): void {
    const { capabilityId, key, scope, value, locked = false } = params;

    const definition = this.getSettingDefinition(capabilityId, key);
    if (!definition) {
      throw new Error(
        `Setting "${key}" not found for capability "${capabilityId}"`
      );
    }

    // Validate the value
    this.validateSettingValue(definition, value);

    // Build the storage key and stored value
    const storageKey = this.getStorageKey(capabilityId, key, scope);
    const stored: StoredSetting = { value, scope, isLocked: locked };

    // Update cache only (no persistence)
    this.cache.set(storageKey, stored);

    // If handler exists, fire-and-forget persist
    if (this.handler) {
      this.handler.setSetting(storageKey, stored).catch((err) => {
        console.error('Failed to persist setting:', err);
      });
    }
  }

  /**
   * Get a setting value, resolving through the scope chain
   *
   * Resolution order:
   * 1. Check current scope
   * 2. Walk up to parent scopes
   * 3. Return default from definition
   */
  async getSetting<T = unknown>(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): Promise<ResolvedSetting<T>> {
    const definition = this.getSettingDefinition(capabilityId, key);
    if (!definition) {
      throw new Error(
        `Setting "${key}" not found for capability "${capabilityId}"`
      );
    }

    // Get scope chain from current to root
    const scopeChain = [scope, ...this.scopeManager.getScopeAncestors(scope)];

    // Check each scope in the chain
    for (const checkScope of scopeChain) {
      const storageKey = this.getStorageKey(capabilityId, key, checkScope);

      // Check cache first
      let stored = this.cache.get(storageKey);

      // If not in cache and handler exists, try loading from handler
      if (!stored && this.handler) {
        stored = await this.handler.getSetting(storageKey, checkScope) ?? undefined;
        if (stored) {
          // Populate cache
          this.cache.set(storageKey, stored);
        }
      }

      if (stored) {
        return {
          value: stored.value as T,
          sourceScope: checkScope.type,
          isLocked: stored.isLocked,
          defaultValue: definition.default as T,
        };
      }
    }

    // Return default
    return {
      value: definition.default as T,
      sourceScope: 'default',
      isLocked: false,
      defaultValue: definition.default as T,
    };
  }

  /**
   * Synchronous version that only uses cache
   * @deprecated Use async getSetting instead
   */
  getSettingSync<T = unknown>(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): ResolvedSetting<T> {
    const definition = this.getSettingDefinition(capabilityId, key);
    if (!definition) {
      throw new Error(
        `Setting "${key}" not found for capability "${capabilityId}"`
      );
    }

    // Get scope chain from current to root
    const scopeChain = [scope, ...this.scopeManager.getScopeAncestors(scope)];

    // Check each scope in the chain (cache only)
    for (const checkScope of scopeChain) {
      const storageKey = this.getStorageKey(capabilityId, key, checkScope);
      const stored = this.cache.get(storageKey);

      if (stored) {
        return {
          value: stored.value as T,
          sourceScope: checkScope.type,
          isLocked: stored.isLocked,
          defaultValue: definition.default as T,
        };
      }
    }

    // Return default
    return {
      value: definition.default as T,
      sourceScope: 'default',
      isLocked: false,
      defaultValue: definition.default as T,
    };
  }

  /**
   * Get just the value without metadata
   */
  async getSettingValue<T = unknown>(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): Promise<T> {
    return (await this.getSetting<T>(capabilityId, key, scope)).value;
  }

  /**
   * Synchronous version that only uses cache
   * @deprecated Use async getSettingValue instead
   */
  getSettingValueSync<T = unknown>(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): T {
    return this.getSettingSync<T>(capabilityId, key, scope).value;
  }

  /**
   * Check if a setting is locked at a parent scope
   */
  async isSettingLocked(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): Promise<boolean> {
    // Check all parent scopes (not including current)
    const ancestors = this.scopeManager.getScopeAncestors(scope);

    for (const ancestorScope of ancestors) {
      const storageKey = this.getStorageKey(capabilityId, key, ancestorScope);

      // Check cache first
      let stored = this.cache.get(storageKey);

      // If not in cache and handler exists, try loading
      if (!stored && this.handler) {
        stored = await this.handler.getSetting(storageKey, ancestorScope) ?? undefined;
        if (stored) {
          this.cache.set(storageKey, stored);
        }
      }

      if (stored?.isLocked) {
        return true;
      }
    }

    return false;
  }

  /**
   * Delete a setting value at a specific scope
   */
  async deleteSetting(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): Promise<boolean> {
    const storageKey = this.getStorageKey(capabilityId, key, scope);

    // Delete from handler if available
    if (this.handler) {
      await this.handler.deleteSetting(storageKey, scope);
    }

    // Delete from cache
    return this.cache.delete(storageKey);
  }

  /**
   * Get all settings for a capability at a scope
   */
  async getAllSettings(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<Map<string, ResolvedSetting>> {
    const capabilitySettings = this.definitions.get(capabilityId);
    if (!capabilitySettings) {
      return new Map();
    }

    const result = new Map<string, ResolvedSetting>();
    for (const key of capabilitySettings.keys()) {
      result.set(key, await this.getSetting(capabilityId, key, scope));
    }

    return result;
  }

  /**
   * Load settings from handler into cache for a scope
   * Call this on startup to pre-populate the cache
   */
  async loadSettingsForScope(scope: ScopeContext): Promise<void> {
    if (!this.handler) return;

    const settings = await this.handler.getSettingsForScope(scope);
    for (const [key, value] of settings) {
      this.cache.set(key, value);
    }
  }

  /**
   * Load settings for a specific capability at a scope
   */
  async loadCapabilitySettings(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<void> {
    if (!this.handler) return;

    const prefix = `${capabilityId}:`;
    const settings = await this.handler.getSettingsByPrefix(prefix, scope);
    for (const [key, value] of settings) {
      this.cache.set(key, value);
    }
  }

  /**
   * Clear the in-memory cache (but keep definitions)
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Clear all setting values (but keep definitions)
   * @deprecated Use clearCache instead
   */
  clearValues(): void {
    this.cache.clear();
  }

  /**
   * Clear everything
   */
  clear(): void {
    this.definitions.clear();
    this.cache.clear();
  }

  /**
   * Check if a handler is configured for persistence
   */
  hasPersistence(): boolean {
    return this.handler !== null;
  }

  /**
   * Validate a setting value against its definition
   */
  private validateSettingValue(
    definition: SettingDefinition,
    value: unknown
  ): void {
    const { validation, type } = definition;

    // Type checking
    switch (type) {
      case 'string':
        if (typeof value !== 'string') {
          throw new Error(`Setting value must be a string`);
        }
        break;
      case 'number':
        if (typeof value !== 'number') {
          throw new Error(`Setting value must be a number`);
        }
        break;
      case 'boolean':
        if (typeof value !== 'boolean') {
          throw new Error(`Setting value must be a boolean`);
        }
        break;
      case 'select':
        if (typeof value !== 'string' && typeof value !== 'number') {
          throw new Error(`Setting value must be a string or number`);
        }
        break;
      case 'multiselect':
        if (!Array.isArray(value)) {
          throw new Error(`Setting value must be an array`);
        }
        break;
      case 'json':
        // JSON can be any value
        break;
    }

    if (!validation) return;

    // Required check
    if (validation.required && (value === null || value === undefined)) {
      throw new Error(`Setting is required`);
    }

    // Min/max for numbers
    if (typeof value === 'number') {
      if (validation.min !== undefined && value < validation.min) {
        throw new Error(`Setting value must be at least ${validation.min}`);
      }
      if (validation.max !== undefined && value > validation.max) {
        throw new Error(`Setting value must be at most ${validation.max}`);
      }
    }

    // Min/max for strings (length)
    if (typeof value === 'string') {
      if (validation.min !== undefined && value.length < validation.min) {
        throw new Error(
          `Setting value must be at least ${validation.min} characters`
        );
      }
      if (validation.max !== undefined && value.length > validation.max) {
        throw new Error(
          `Setting value must be at most ${validation.max} characters`
        );
      }
      // Pattern matching
      if (validation.pattern) {
        const regex = new RegExp(validation.pattern);
        if (!regex.test(value)) {
          throw new Error(`Setting value does not match required pattern`);
        }
      }
    }

    // Options validation for select/multiselect
    if (validation.options && validation.options.length > 0) {
      const validValues = validation.options.map((o) => o.value);

      if (type === 'select') {
        if (!validValues.includes(value as string | number)) {
          throw new Error(`Setting value must be one of: ${validValues.join(', ')}`);
        }
      } else if (type === 'multiselect' && Array.isArray(value)) {
        for (const v of value) {
          if (!validValues.includes(v)) {
            throw new Error(`Setting value "${v}" is not valid`);
          }
        }
      }
    }
  }

  /**
   * Generate a storage key for a setting
   */
  private getStorageKey(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): string {
    return `${capabilityId}:${key}:${scope.type}:${scope.id}`;
  }
}
