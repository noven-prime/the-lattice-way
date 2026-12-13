/**
 * Lattice Registry
 *
 * Central orchestrator for the Lattice framework.
 * Manages capabilities, scope, settings, events, data, and API.
 */

import type {
  LatticeCapabilityDefinition,
  ExecutionContext,
  ScopeContext,
  ScopeTypeConfig,
  EventSubscription,
  RequestHandler,
  Unsubscribe,
  ResolvedTool,
  DataManagerConfig,
  FeatureDefinition,
  FeatureAvailability,
  SettingsHandler,
  ResolvedSetting,
} from '../types/index.js';
import type { LatticeService, LatticeRegistryInterface } from '../service/lattice-service.js';
import { ScopeManager } from './scope-manager.js';
import { SettingsManager, type SetSettingParams, type SettingsManagerConfig } from './settings-manager.js';
import { EventBus } from './event-bus.js';
import { DataManager, createNoopDataManager } from '../data/data-manager.js';
import type { DataContext } from '../data/data-context.js';
import type { LatticeRoleHandler } from '../auth/types.js';
import { LatticeRoleManager } from '../auth/LatticeRoleManager.js';
import { LockManager, InMemoryLockHandler, type LockHandler } from '../locks/index.js';
import { GateRegistry } from '../gates/index.js';
import {
  ConnectionManagerImpl,
  type ConnectionManager,
  type ConnectionStorage,
  type CredentialEncryption,
} from '../connections/index.js';
import {
  ScheduleRunner,
  type ScheduleRunnerConfig,
} from '../schedules/index.js';
import type { LlmRouter, LlmRouterConfig } from '@the-lattice-way/llm';
import type { SubscriptionBus } from '@the-lattice-way/subscriptions';

/**
 * Configuration for the Lattice Registry
 */
export interface LatticeConfig {
  /** Data layer configuration */
  data?: DataManagerConfig;
  /** Settings handler for persistent storage */
  settingsHandler?: SettingsHandler;
  /** Capability state handler for persistent storage */
  capabilityStateHandler?: CapabilityStateHandler;
  /** Role handler for role/permission persistence */
  roleHandler?: LatticeRoleHandler;
  /** Lock handler (default: InMemoryLockHandler) */
  locks?: { handler: LockHandler };
  /**
   * LLM router configuration. When present, `registry.llm` is populated.
   * Applications provide a pre-constructed LlmRouter instance so the registry
   * can stay decoupled from the llm package at runtime.
   */
  llm?: LlmRouter;
  /** Connection manager configuration (v0.3.0). */
  connections?: {
    storage: ConnectionStorage;
    encryption: CredentialEncryption;
  };
  /** Schedule runner configuration (v0.3.0). */
  schedules?: ScheduleRunnerConfig;
  /**
   * Subscription bus (v0.3.0). Applications instantiate a SubscriptionBus from
   * @the-lattice-way/subscriptions and pass it here.
   */
  subscriptions?: SubscriptionBus;
  /** API configuration */
  api?: {
    basePath?: string;
    middleware?: unknown[];
  };
}

/**
 * Enabled mode for capabilities
 * - 'enabled': Capability is enabled for this scope and all child scopes
 * - 'selective': Capability is enabled only for selected child scopes
 * - 'disabled': Capability is disabled for this scope and all child scopes
 */
export type CapabilityEnabledMode = 'enabled' | 'selective' | 'disabled';

/**
 * Represents a selected child scope for selective mode
 */
export interface SelectedScope {
  type: string;
  id: string;
  name?: string;
}

/**
 * Capability enabled state as stored/retrieved (different from CapabilityState which is service lifecycle state)
 */
export interface CapabilityEnabledState {
  isEnabled: boolean;
  isAiEnabled: boolean;
  enabledMode: CapabilityEnabledMode;
  selectedScopes?: SelectedScope[];
}

/**
 * Handler for capability/feature state persistence
 */
export interface CapabilityStateHandler {
  getCapabilityState(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<CapabilityEnabledState | null>;

  setCapabilityState(
    capabilityId: string,
    scope: ScopeContext,
    state: Partial<CapabilityEnabledState>
  ): Promise<void>;

  getFeatureState(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): Promise<boolean | null>;

  setFeatureState(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext,
    enabled: boolean
  ): Promise<void>;

  getAllFeatureStates(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<Map<string, boolean>>;

  // Scope selection methods for selective mode
  getSelectedScopes(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<SelectedScope[]>;

  setSelectedScopes(
    capabilityId: string,
    scope: ScopeContext,
    selectedScopes: SelectedScope[]
  ): Promise<void>;

  addSelectedScope(
    capabilityId: string,
    scope: ScopeContext,
    childScope: SelectedScope
  ): Promise<void>;

  removeSelectedScope(
    capabilityId: string,
    scope: ScopeContext,
    childScopeType: string,
    childScopeId: string
  ): Promise<void>;
}

/**
 * Internal capability record
 */
interface CapabilityRecord {
  service: LatticeService;
  definition: LatticeCapabilityDefinition;
  initialized: boolean;
}

/**
 * Lattice Registry
 *
 * The central orchestrator for the Lattice framework.
 */
export class LatticeRegistry implements LatticeRegistryInterface {
  private readonly capabilities: Map<string, CapabilityRecord> = new Map();
  private readonly scopeManager: ScopeManager = new ScopeManager();
  private readonly settingsManager: SettingsManager;
  private readonly eventBus: EventBus = new EventBus();
  private readonly dataManager: DataManager;
  private readonly capabilityStateHandler: CapabilityStateHandler | null;
  // In-memory cache for capability state when no handler is provided
  private readonly capabilityStateCache: Map<string, CapabilityEnabledState> = new Map();
  private readonly featureStateCache: Map<string, boolean> = new Map();
  private context: ExecutionContext | null = null;
  private readonly config: LatticeConfig;
  private initialized = false;
  private readonly _roles: LatticeRoleManager | null;
  public readonly locks: LockManager;
  public readonly llm: LlmRouter | null;
  public readonly gates: GateRegistry;
  public readonly connections: ConnectionManager | null;
  public readonly schedules: ScheduleRunner | null;
  public readonly subscriptions: SubscriptionBus | null;

  constructor(config: LatticeConfig = {}) {
    this.config = config;
    this.settingsManager = new SettingsManager({
      scopeManager: this.scopeManager,
      handler: config.settingsHandler,
    });
    this.dataManager = config.data
      ? new DataManager(config.data)
      : createNoopDataManager();
    this.capabilityStateHandler = config.capabilityStateHandler ?? null;
    this._roles = config.roleHandler
      ? new LatticeRoleManager({
          handler: config.roleHandler,
          scopeManager: this.scopeManager,
        })
      : null;
    this.locks = new LockManager(config.locks?.handler ?? new InMemoryLockHandler());
    this.llm = config.llm ?? null;
    this.gates = new GateRegistry();
    this.connections = config.connections
      ? new ConnectionManagerImpl({
          storage: config.connections.storage,
          encryption: config.connections.encryption,
          // Framework-level events. Best-effort — swallow if the eventBus
          // isn't set up to accept the 'lattice' pseudo-capability.
          emit: (event, payload) => {
            try {
              this.eventBus.emit({
                capability: 'lattice',
                event,
                payload,
                scope: this.context?.scope ?? { type: 'global', id: 'root' },
                timestamp: Date.now(),
              });
            } catch {
              /* ignore */
            }
          },
        })
      : null;
    this.schedules = config.schedules
      ? new ScheduleRunner(
          this.locks,
          (scopeType: string) => {
            if (scopeType === 'global') return [{ type: 'global', id: 'root' }];
            return this.scopeManager.getInstancesByType(scopeType);
          },
          config.schedules
        )
      : null;
    this.subscriptions = config.subscriptions ?? null;
  }

  /**
   * List registered scope instances of a type (v0.3.0).
   */
  getScopeInstances(type: string): ScopeContext[] {
    return this.scopeManager.getInstancesByType(type);
  }

  /**
   * Stream registered scope instances of a type in batches (v0.3.0).
   */
  streamScopeInstances(
    type: string,
    batchSize?: number
  ): AsyncIterable<ScopeContext[]> {
    return this.scopeManager.streamInstancesByType(type, batchSize);
  }

  /**
   * Access the role manager. Throws if no role handler was configured.
   */
  get roles(): LatticeRoleManager {
    if (!this._roles) {
      throw new Error(
        'Role manager is not available. Provide a roleHandler in the registry config.'
      );
    }
    return this._roles;
  }

  // ─────────────────────────────────────────────────────────────
  // Lifecycle
  // ─────────────────────────────────────────────────────────────

  /**
   * Register a capability service
   */
  register(service: LatticeService): void {
    const definition = service.definition;

    if (this.capabilities.has(definition.id)) {
      throw new Error(`Capability "${definition.id}" is already registered`);
    }

    // Validate dependencies
    if (definition.dependencies?.required) {
      for (const dep of definition.dependencies.required) {
        if (!this.capabilities.has(dep)) {
          throw new Error(
            `Capability "${definition.id}" requires "${dep}" which is not registered`
          );
        }
      }
    }

    // Register with subsystems
    this.settingsManager.registerCapabilitySettings(definition);
    this.eventBus.registerCapability(definition.id);

    if (definition.data) {
      this.dataManager.registerSchema(definition.id, definition.data);
    }

    // Initialize the service with registry reference
    service._internalInit(this);

    // Store the capability
    this.capabilities.set(definition.id, {
      service,
      definition,
      initialized: false,
    });
  }

  /**
   * Initialize all registered capabilities
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      throw new Error('Registry is already initialized');
    }

    // Initialize data manager
    await this.dataManager.initialize();

    // Initialize capabilities in dependency order
    const initOrder = this.getInitializationOrder();

    for (const capabilityId of initOrder) {
      const record = this.capabilities.get(capabilityId);
      if (!record) continue;

      try {
        record.service._internalSetState({ status: 'initializing' });
        await record.service.initialize();
        record.initialized = true;
      } catch (error) {
        record.service._internalSetState({
          status: 'error',
          error: error instanceof Error ? error : new Error(String(error)),
        });
        throw error;
      }
    }

    this.initialized = true;
  }

  /**
   * Clean up all capabilities
   */
  async cleanup(): Promise<void> {
    // Cleanup in reverse initialization order
    const cleanupOrder = this.getInitializationOrder().reverse();

    for (const capabilityId of cleanupOrder) {
      const record = this.capabilities.get(capabilityId);
      if (!record || !record.initialized) continue;

      try {
        await record.service._internalCleanup();
        await record.service.cleanup();
        record.initialized = false;
      } catch (error) {
        console.error(`Error cleaning up capability "${capabilityId}":`, error);
      }
    }

    // Cleanup data manager
    await this.dataManager.cleanup();

    // Clear event bus
    this.eventBus.clear();

    this.initialized = false;
  }

  /**
   * Get initialization order based on dependencies
   */
  private getInitializationOrder(): string[] {
    const order: string[] = [];
    const visited = new Set<string>();
    const visiting = new Set<string>();

    const visit = (id: string) => {
      if (visited.has(id)) return;
      if (visiting.has(id)) {
        throw new Error(`Circular dependency detected: ${id}`);
      }

      visiting.add(id);

      const record = this.capabilities.get(id);
      if (record?.definition.dependencies?.required) {
        for (const dep of record.definition.dependencies.required) {
          visit(dep);
        }
      }

      visiting.delete(id);
      visited.add(id);
      order.push(id);
    };

    for (const id of this.capabilities.keys()) {
      visit(id);
    }

    return order;
  }

  // ─────────────────────────────────────────────────────────────
  // Capability Access
  // ─────────────────────────────────────────────────────────────

  /**
   * Check if a capability is registered
   */
  hasCapability(id: string): boolean {
    return this.capabilities.has(id);
  }

  /**
   * Get a capability service
   */
  getCapability<T extends LatticeService>(id: string): T {
    const record = this.capabilities.get(id);
    if (!record) {
      throw new Error(`Capability "${id}" is not registered`);
    }
    return record.service as T;
  }

  /**
   * Get a capability service or null
   */
  getCapabilityOrNull<T extends LatticeService>(id: string): T | null {
    const record = this.capabilities.get(id);
    return record ? (record.service as T) : null;
  }

  /**
   * Get all registered capabilities
   */
  getAllCapabilities(): LatticeService[] {
    return Array.from(this.capabilities.values()).map((r) => r.service);
  }

  /**
   * Get all capability definitions
   */
  getAllDefinitions(): LatticeCapabilityDefinition[] {
    return Array.from(this.capabilities.values()).map((r) => r.definition);
  }

  // ─────────────────────────────────────────────────────────────
  // Context
  // ─────────────────────────────────────────────────────────────

  /**
   * Set the current execution context
   */
  setContext(context: ExecutionContext): void {
    this.context = context;
  }

  /**
   * Get the current execution context
   */
  getContext(): ExecutionContext {
    if (!this.context) {
      throw new Error('No execution context is set');
    }
    return this.context;
  }

  /**
   * Check if a context is set
   */
  hasContext(): boolean {
    return this.context !== null;
  }

  /**
   * Clear the current context
   */
  clearContext(): void {
    this.context = null;
  }

  // ─────────────────────────────────────────────────────────────
  // Scope
  // ─────────────────────────────────────────────────────────────

  /**
   * Register a scope type
   */
  registerScopeType(type: string, config: ScopeTypeConfig): void {
    this.scopeManager.registerScopeType(type, config);
  }

  /**
   * Register a scope instance
   */
  registerScopeInstance(scope: ScopeContext, parent?: ScopeContext): void {
    this.scopeManager.registerScopeInstance(scope, parent);
  }

  /**
   * Get ancestors of a scope
   */
  getScopeAncestors(scope: ScopeContext): ScopeContext[] {
    return this.scopeManager.getScopeAncestors(scope);
  }

  /**
   * Check if a scope is a descendant of another
   */
  isScopeDescendant(ancestor: ScopeContext, descendant: ScopeContext): boolean {
    return this.scopeManager.isScopeDescendant(ancestor, descendant);
  }

  // ─────────────────────────────────────────────────────────────
  // Settings
  // ─────────────────────────────────────────────────────────────

  /**
   * Get a setting value (synchronous, uses cache)
   * @deprecated Use getSettingAsync for persistence support
   */
  getSetting<T>(
    capabilityId: string,
    key: string,
    scope?: ScopeContext
  ): T {
    const effectiveScope = scope ?? this.context?.scope;
    if (!effectiveScope) {
      throw new Error('No scope available for setting resolution');
    }
    return this.settingsManager.getSettingSync<T>(
      capabilityId,
      key,
      effectiveScope
    ).value;
  }

  /**
   * Get a setting with full metadata (async, supports persistence)
   */
  async getSettingAsync<T = unknown>(
    capabilityId: string,
    key: string,
    scope?: ScopeContext
  ): Promise<ResolvedSetting<T>> {
    const effectiveScope = scope ?? this.context?.scope;
    if (!effectiveScope) {
      throw new Error('No scope available for setting resolution');
    }
    return this.settingsManager.getSetting<T>(capabilityId, key, effectiveScope);
  }

  /**
   * Set a setting value (synchronous, fire-and-forget persistence)
   * @deprecated Use setSettingAsync for reliable persistence
   */
  setSetting(params: SetSettingParams): void {
    this.settingsManager.setSettingSync(params);
  }

  /**
   * Set a setting value (async, waits for persistence)
   */
  async setSettingAsync(params: SetSettingParams): Promise<void> {
    return this.settingsManager.setSetting(params);
  }

  /**
   * Delete a setting value at a specific scope (async)
   */
  async deleteSettingAsync(
    capabilityId: string,
    key: string,
    scope: ScopeContext
  ): Promise<boolean> {
    return this.settingsManager.deleteSetting(capabilityId, key, scope);
  }

  /**
   * Get all settings for a capability at a scope (async)
   */
  async getAllSettings(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<Map<string, ResolvedSetting>> {
    return this.settingsManager.getAllSettings(capabilityId, scope);
  }

  // ─────────────────────────────────────────────────────────────
  // Capability State
  // ─────────────────────────────────────────────────────────────

  /**
   * Generate a cache key for capability state
   */
  private getCapabilityStateKey(capabilityId: string, scope: ScopeContext): string {
    return `${capabilityId}:${scope.type}:${scope.id}`;
  }

  /**
   * Generate a cache key for feature state
   */
  private getFeatureStateKey(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): string {
    return `${capabilityId}:${featureId}:${scope.type}:${scope.id}`;
  }

  /**
   * Get the ancestor scope types in order (from immediate parent to root)
   */
  private getAncestorScopeTypes(scopeType: string): string[] {
    const ancestors: string[] = [];
    let current = this.scopeManager.getParentScopeType(scopeType);
    while (current) {
      ancestors.push(current);
      current = this.scopeManager.getParentScopeType(current);
    }
    return ancestors;
  }

  /**
   * Get capability state at a specific scope (raw, without hierarchy check)
   */
  private async getCapabilityStateAtScope(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<CapabilityEnabledState | null> {
    const cacheKey = this.getCapabilityStateKey(capabilityId, scope);

    // Try handler first
    if (this.capabilityStateHandler) {
      const state = await this.capabilityStateHandler.getCapabilityState(
        capabilityId,
        scope
      );
      if (state) {
        this.capabilityStateCache.set(cacheKey, state);
        return state;
      }
    }

    // Check cache
    const cached = this.capabilityStateCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    return null;
  }

  /**
   * Get capability state (enabled, aiEnabled, enabledMode) at a scope
   * Respects hierarchy:
   * - if disabled at parent scope, returns disabled
   * - if selective at parent scope, checks if current scope is in selection
   */
  async getCapabilityStateAsync(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<CapabilityEnabledState & {
    disabledByParent?: boolean;
    disabledAtScope?: string;
    selectiveAtScope?: string;
  }> {
    // First check ancestor scopes
    const ancestorTypes = this.getAncestorScopeTypes(scope.type);

    for (const ancestorType of ancestorTypes) {
      const ancestorScope: ScopeContext = ancestorType === 'root'
        ? { type: 'root', id: 'root' }
        : { type: ancestorType, id: ancestorType };

      const ancestorState = await this.getCapabilityStateAtScope(capabilityId, ancestorScope);
      if (ancestorState) {
        // If disabled at ancestor, propagate disabled
        if (ancestorState.enabledMode === 'disabled' || !ancestorState.isEnabled) {
          return {
            isEnabled: false,
            isAiEnabled: false,
            enabledMode: 'disabled',
            disabledByParent: true,
            disabledAtScope: ancestorType,
          };
        }

        // If selective at ancestor, check if current scope is selected
        if (ancestorState.enabledMode === 'selective') {
          const isSelected = await this.isScopeSelectedForCapability(
            capabilityId,
            ancestorScope,
            scope
          );

          if (!isSelected) {
            return {
              isEnabled: false,
              isAiEnabled: false,
              enabledMode: 'disabled',
              disabledByParent: true,
              disabledAtScope: ancestorType,
              selectiveAtScope: ancestorType,
            };
          }
        }
      }
    }

    // Now get state at the current scope
    const state = await this.getCapabilityStateAtScope(capabilityId, scope);
    if (state) {
      return {
        ...state,
        enabledMode: state.enabledMode || 'enabled',
      };
    }

    // Default state
    return { isEnabled: true, isAiEnabled: false, enabledMode: 'enabled' };
  }

  /**
   * Check if a child scope is selected in a parent's selective mode
   */
  private async isScopeSelectedForCapability(
    capabilityId: string,
    parentScope: ScopeContext,
    childScope: ScopeContext
  ): Promise<boolean> {
    if (!this.capabilityStateHandler) {
      return true; // Default to enabled if no handler
    }

    const selectedScopes = await this.capabilityStateHandler.getSelectedScopes(
      capabilityId,
      parentScope
    );

    // Check if child scope matches any selection
    return selectedScopes.some((selected) => {
      // Direct match
      if (selected.type === childScope.type && selected.id === childScope.id) {
        return true;
      }

      // Check if childScope is a descendant of the selected scope
      const selectedLevel = this.scopeManager.getScopeLevel(selected.type);
      const childLevel = this.scopeManager.getScopeLevel(childScope.type);

      if (selectedLevel < childLevel) {
        // The selected scope is an ancestor type of childScope
        const childAncestors = this.getScopeAncestors(childScope);
        return childAncestors.some((a) => a.type === selected.type && a.id === selected.id);
      }

      return false;
    });
  }

  /**
   * Set capability state with enabledMode support
   */
  async setCapabilityStateAsync(
    capabilityId: string,
    state: {
      enabledMode?: CapabilityEnabledMode;
      isAiEnabled?: boolean;
      selectedScopes?: SelectedScope[];
    },
    scope: ScopeContext
  ): Promise<void> {
    const enabledMode = state.enabledMode ?? 'enabled';

    // Validation: Cannot set selective without selected scopes
    if (enabledMode === 'selective' && (!state.selectedScopes || state.selectedScopes.length === 0)) {
      throw new Error('Selective mode requires at least one selected scope');
    }

    // Validation: Cannot enable/selective if parent has it disabled
    if (enabledMode !== 'disabled') {
      const ancestorTypes = this.getAncestorScopeTypes(scope.type);
      for (const ancestorType of ancestorTypes) {
        const ancestorScope: ScopeContext = ancestorType === 'root'
          ? { type: 'root', id: 'root' }
          : { type: ancestorType, id: ancestorType };

        const ancestorState = await this.getCapabilityStateAtScope(capabilityId, ancestorScope);
        if (ancestorState?.enabledMode === 'disabled' || (ancestorState && !ancestorState.isEnabled)) {
          throw new Error(
            `Cannot set capability "${capabilityId}" to ${enabledMode} at ${scope.type} scope: ` +
            `it is disabled at ${ancestorType} scope`
          );
        }
      }
    }

    // Derive isEnabled from enabledMode for backward compatibility
    const isEnabled = enabledMode !== 'disabled';

    const cacheKey = this.getCapabilityStateKey(capabilityId, scope);
    const newState: CapabilityEnabledState = {
      isEnabled,
      isAiEnabled: state.isAiEnabled ?? false,
      enabledMode,
      selectedScopes: state.selectedScopes,
    };

    // Persist if handler available
    if (this.capabilityStateHandler) {
      await this.capabilityStateHandler.setCapabilityState(capabilityId, scope, newState);

      // Update selected scopes if in selective mode
      if (enabledMode === 'selective' && state.selectedScopes) {
        await this.capabilityStateHandler.setSelectedScopes(
          capabilityId,
          scope,
          state.selectedScopes
        );
      }
    }

    // Update cache
    this.capabilityStateCache.set(cacheKey, newState);
  }

  /**
   * Set selected scopes for a capability
   */
  async setSelectedScopes(
    capabilityId: string,
    scope: ScopeContext,
    selectedScopes: SelectedScope[]
  ): Promise<void> {
    if (!this.capabilityStateHandler) {
      throw new Error('No capability state handler configured');
    }

    await this.capabilityStateHandler.setSelectedScopes(capabilityId, scope, selectedScopes);

    // Update cache
    const cacheKey = this.getCapabilityStateKey(capabilityId, scope);
    const current = this.capabilityStateCache.get(cacheKey);
    if (current) {
      this.capabilityStateCache.set(cacheKey, { ...current, selectedScopes });
    }
  }

  /**
   * Get child scope types for a given scope type
   */
  getChildScopeTypes(scopeType: string): string[] {
    return this.scopeManager.getChildScopeTypes(scopeType);
  }

  /**
   * Set capability enabled state at a scope
   * Cannot enable if disabled at a parent scope
   */
  async setCapabilityEnabledAsync(
    capabilityId: string,
    enabled: boolean,
    scope: ScopeContext
  ): Promise<void> {
    // If trying to enable, check if parent scope has it disabled
    if (enabled) {
      const ancestorTypes = this.getAncestorScopeTypes(scope.type);
      for (const ancestorType of ancestorTypes) {
        const ancestorScope: ScopeContext = ancestorType === 'root'
          ? { type: 'root', id: 'root' }
          : { type: ancestorType, id: ancestorType };

        const ancestorState = await this.getCapabilityStateAtScope(capabilityId, ancestorScope);
        if (ancestorState && !ancestorState.isEnabled) {
          throw new Error(
            `Cannot enable capability "${capabilityId}" at ${scope.type} scope: ` +
            `it is disabled at ${ancestorType} scope`
          );
        }
      }
    }

    const cacheKey = this.getCapabilityStateKey(capabilityId, scope);
    const defaultState: CapabilityEnabledState = { isEnabled: true, isAiEnabled: false, enabledMode: 'enabled' };
    const currentState = await this.getCapabilityStateAtScope(capabilityId, scope) ?? defaultState;
    const newState: CapabilityEnabledState = { ...currentState, isEnabled: enabled };

    // Persist if handler available
    if (this.capabilityStateHandler) {
      await this.capabilityStateHandler.setCapabilityState(
        capabilityId,
        scope,
        { isEnabled: enabled }
      );
    }

    // Update cache
    this.capabilityStateCache.set(cacheKey, newState);
  }

  /**
   * Set capability AI enabled state at a scope
   */
  async setCapabilityAiEnabledAsync(
    capabilityId: string,
    enabled: boolean,
    scope: ScopeContext
  ): Promise<void> {
    const cacheKey = this.getCapabilityStateKey(capabilityId, scope);
    const currentState = await this.getCapabilityStateAsync(capabilityId, scope);
    const newState = { ...currentState, isAiEnabled: enabled };

    // Persist if handler available
    if (this.capabilityStateHandler) {
      await this.capabilityStateHandler.setCapabilityState(
        capabilityId,
        scope,
        { isAiEnabled: enabled }
      );
    }

    // Update cache
    this.capabilityStateCache.set(cacheKey, newState);
  }

  /**
   * Get feature state at a specific scope (raw, without hierarchy check)
   */
  private async getFeatureStateAtScope(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): Promise<boolean | null> {
    const cacheKey = this.getFeatureStateKey(capabilityId, featureId, scope);

    // Try handler first
    if (this.capabilityStateHandler) {
      const state = await this.capabilityStateHandler.getFeatureState(
        capabilityId,
        featureId,
        scope
      );
      if (state !== null) {
        this.featureStateCache.set(cacheKey, state);
        return state;
      }
    }

    // Check cache
    const cached = this.featureStateCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    return null;
  }

  /**
   * Get feature enabled state at a scope
   * Respects hierarchy: if disabled at parent scope, returns disabled
   */
  async getFeatureEnabledAsync(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): Promise<{ isEnabled: boolean; disabledByParent?: boolean; disabledAtScope?: string }> {
    // First check if the capability itself is disabled at any ancestor scope
    const capabilityState = await this.getCapabilityStateAsync(capabilityId, scope);
    if (!capabilityState.isEnabled) {
      return {
        isEnabled: false,
        disabledByParent: capabilityState.disabledByParent,
        disabledAtScope: capabilityState.disabledAtScope ?? scope.type,
      };
    }

    // Check ancestor scopes for feature state - if any parent has it disabled, it's disabled
    const ancestorTypes = this.getAncestorScopeTypes(scope.type);
    for (const ancestorType of ancestorTypes) {
      const ancestorScope: ScopeContext = ancestorType === 'root'
        ? { type: 'root', id: 'root' }
        : { type: ancestorType, id: ancestorType };

      const ancestorState = await this.getFeatureStateAtScope(capabilityId, featureId, ancestorScope);
      if (ancestorState === false) {
        return {
          isEnabled: false,
          disabledByParent: true,
          disabledAtScope: ancestorType,
        };
      }
    }

    // Now get state at the current scope
    const state = await this.getFeatureStateAtScope(capabilityId, featureId, scope);
    if (state !== null) {
      return { isEnabled: state };
    }

    // Default to feature definition default
    const record = this.capabilities.get(capabilityId);
    const feature = record?.definition.features.find((f) => f.id === featureId);
    return { isEnabled: feature?.defaultEnabled ?? true };
  }

  /**
   * Set feature enabled state at a scope
   * Cannot enable if disabled at a parent scope
   */
  async setFeatureEnabledAsync(
    capabilityId: string,
    featureId: string,
    enabled: boolean,
    scope: ScopeContext
  ): Promise<void> {
    // If trying to enable, check if capability is disabled at any parent scope
    if (enabled) {
      const capabilityState = await this.getCapabilityStateAsync(capabilityId, scope);
      if (!capabilityState.isEnabled) {
        throw new Error(
          `Cannot enable feature "${featureId}" at ${scope.type} scope: ` +
          `capability "${capabilityId}" is disabled${capabilityState.disabledAtScope ? ` at ${capabilityState.disabledAtScope} scope` : ''}`
        );
      }

      // Check if feature is disabled at any parent scope
      const ancestorTypes = this.getAncestorScopeTypes(scope.type);
      for (const ancestorType of ancestorTypes) {
        const ancestorScope: ScopeContext = ancestorType === 'root'
          ? { type: 'root', id: 'root' }
          : { type: ancestorType, id: ancestorType };

        const ancestorState = await this.getFeatureStateAtScope(capabilityId, featureId, ancestorScope);
        if (ancestorState === false) {
          throw new Error(
            `Cannot enable feature "${featureId}" at ${scope.type} scope: ` +
            `it is disabled at ${ancestorType} scope`
          );
        }
      }
    }

    const cacheKey = this.getFeatureStateKey(capabilityId, featureId, scope);

    // Persist if handler available
    if (this.capabilityStateHandler) {
      await this.capabilityStateHandler.setFeatureState(
        capabilityId,
        featureId,
        scope,
        enabled
      );
    }

    // Update cache
    this.featureStateCache.set(cacheKey, enabled);
  }

  /**
   * Get all feature states for a capability at a scope
   * Includes hierarchy info (disabledByParent, disabledAtScope)
   */
  async getFeatureStatesAsync(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<Map<string, { isEnabled: boolean; disabledByParent?: boolean; disabledAtScope?: string }>> {
    const record = this.capabilities.get(capabilityId);
    if (!record) {
      return new Map();
    }

    const result = new Map<string, { isEnabled: boolean; disabledByParent?: boolean; disabledAtScope?: string }>();

    // Use getFeatureEnabledAsync for each feature to get hierarchy-aware state
    for (const feature of record.definition.features) {
      const state = await this.getFeatureEnabledAsync(capabilityId, feature.id, scope);
      result.set(feature.id, state);
    }

    return result;
  }

  // ─────────────────────────────────────────────────────────────
  // Features
  // ─────────────────────────────────────────────────────────────

  /**
   * Check if a feature is enabled at a scope
   */
  isFeatureEnabled(
    capabilityId: string,
    featureId: string,
    scope?: ScopeContext
  ): boolean {
    const record = this.capabilities.get(capabilityId);
    if (!record) return false;

    const feature = record.definition.features.find((f) => f.id === featureId);
    if (!feature) return false;

    // Check if feature is disabled at scope level
    const effectiveScope = scope ?? this.context?.scope;
    if (effectiveScope) {
      try {
        const disabled = this.settingsManager.getSettingValueSync<boolean>(
          capabilityId,
          `${featureId}:disabled`,
          effectiveScope
        );
        if (disabled) return false;
      } catch {
        // Setting not found, use default
      }
    }

    return feature.defaultEnabled ?? true;
  }

  /**
   * Check if the user can access a feature based on permissions
   */
  canAccessFeature(
    capabilityId: string,
    featureId: string,
    permissions?: string[]
  ): boolean {
    const record = this.capabilities.get(capabilityId);
    if (!record) return false;

    const feature = record.definition.features.find((f) => f.id === featureId);
    if (!feature) return false;

    const userPermissions = permissions ?? this.context?.permissions ?? [];

    // Check if user has any of the required permissions
    return feature.permissions.some((p) => userPermissions.includes(p));
  }

  /**
   * Check if a feature is both enabled and accessible, including dependency checks
   */
  isFeatureAvailable(
    capabilityId: string,
    featureId: string,
    scope?: ScopeContext,
    permissions?: string[]
  ): FeatureAvailability {
    const feature = this.getFeature(capabilityId, featureId);
    if (!feature) return { available: false, reason: 'not-found' };

    // 1. Scope / enabled check
    if (!this.isFeatureEnabled(capabilityId, featureId, scope)) {
      return { available: false, reason: 'disabled' };
    }

    // 2. Permission check
    if (!this.canAccessFeature(capabilityId, featureId, permissions)) {
      return { available: false, reason: 'permission-denied' };
    }

    // 3. Capability dependency check
    if (feature.requires?.capabilities) {
      for (const depId of feature.requires.capabilities) {
        if (!this.hasCapability(depId)) {
          return { available: false, reason: 'requires-capability', missing: depId };
        }
      }
    }

    // 4. Peer feature dependency check
    if (feature.requires?.features) {
      for (const ref of feature.requires.features) {
        const [capId, featId] = ref.split(':');
        const peer = this.isFeatureAvailable(capId, featId, scope, permissions);
        if (!peer.available) {
          return { available: false, reason: 'requires-feature', missing: ref };
        }
      }
    }

    return { available: true };
  }

  /**
   * Get a feature definition
   */
  getFeature(
    capabilityId: string,
    featureId: string
  ): FeatureDefinition | undefined {
    const record = this.capabilities.get(capabilityId);
    return record?.definition.features.find((f) => f.id === featureId);
  }

  // ─────────────────────────────────────────────────────────────
  // Events
  // ─────────────────────────────────────────────────────────────

  /**
   * Get the event bus
   */
  get events(): EventBus {
    return this.eventBus;
  }

  /**
   * Emit an event (for LatticeRegistryInterface)
   */
  emit(event: string, payload: unknown, capability: string): void {
    this.eventBus.emit({
      capability,
      event,
      payload,
      scope: this.context?.scope ?? { type: 'root', id: 'system' },
      timestamp: Date.now(),
    });
  }

  /**
   * Subscribe to an event (for LatticeRegistryInterface)
   */
  onEvent(subscription: EventSubscription): Unsubscribe {
    return this.eventBus.on(subscription);
  }

  /**
   * Register a request handler (for LatticeRegistryInterface)
   */
  handleRequest(
    capability: string,
    requestId: string,
    handler: RequestHandler
  ): Unsubscribe {
    return this.eventBus.handle(capability, requestId, handler);
  }

  /**
   * Send a request (for LatticeRegistryInterface)
   */
  async request<T>(
    target: string,
    requestId: string,
    payload: unknown,
    sourceCapability: string,
    timeout?: number
  ): Promise<T> {
    return this.eventBus.request<T>(
      { target, request: requestId, payload, timeout },
      {
        sourceCapability,
        scope: this.context?.scope ?? { type: 'root', id: 'system' },
        userId: this.context?.userId,
        permissions: this.context?.permissions,
      }
    );
  }

  // ─────────────────────────────────────────────────────────────
  // AI Tools
  // ─────────────────────────────────────────────────────────────

  /**
   * Get all available tools based on scope and permissions
   */
  getAvailableTools(
    scope?: ScopeContext,
    permissions?: string[]
  ): ResolvedTool[] {
    const tools: ResolvedTool[] = [];

    for (const record of this.capabilities.values()) {
      const { service, definition } = record;

      // Check if AI is enabled for this capability
      if (!definition.ai?.hasTooling) continue;

      // Capability-level tools
      if (definition.ai.tools) {
        for (const tool of definition.ai.tools) {
          const handler = service.getHandler(tool.handler);
          if (handler) {
            tools.push({
              capability: definition.id,
              feature: null,
              tool,
              handler: handler as unknown as ResolvedTool['handler'],
            });
          }
        }
      }

      // Feature-level tools
      for (const feature of definition.features) {
        if (!feature.ai?.hasTooling) continue;

        // Check if feature is available
        if (!this.isFeatureAvailable(definition.id, feature.id, scope, permissions).available) {
          continue;
        }

        if (feature.ai.tools) {
          for (const tool of feature.ai.tools) {
            const handler = service.getHandler(tool.handler);
            if (handler) {
              tools.push({
                capability: definition.id,
                feature: feature.id,
                tool,
                handler: handler as unknown as ResolvedTool['handler'],
              });
            }
          }
        }
      }
    }

    return tools;
  }

  /**
   * Check if AI is enabled for a capability/feature
   */
  isAiEnabled(
    capabilityId: string,
    featureId: string | null,
    scope?: ScopeContext
  ): boolean {
    const record = this.capabilities.get(capabilityId);
    if (!record) return false;

    if (featureId) {
      const feature = record.definition.features.find((f) => f.id === featureId);
      return feature?.ai?.hasTooling ?? false;
    }

    return record.definition.ai?.hasTooling ?? false;
  }

  // ─────────────────────────────────────────────────────────────
  // Data
  // ─────────────────────────────────────────────────────────────

  /**
   * Get the data manager
   */
  get data(): DataManager {
    return this.dataManager;
  }

  /**
   * Get a data context for a capability (for LatticeRegistryInterface)
   */
  getDataContext(capabilityId: string): DataContext {
    return this.dataManager.createContext(capabilityId, () => {
      if (!this.context) {
        throw new Error('No execution context is set');
      }
      return this.context.scope;
    });
  }

  // ─────────────────────────────────────────────────────────────
  // API
  // ─────────────────────────────────────────────────────────────

  /**
   * Get the API base path
   */
  getApiBasePath(): string {
    return this.config.api?.basePath ?? '/api/lattice';
  }

  // ─────────────────────────────────────────────────────────────
  // Convenience Methods for API Routes
  // ─────────────────────────────────────────────────────────────

  /**
   * Get all registered capabilities with their services
   * Useful for listing capabilities in API responses
   */
  getCapabilities(): Array<{
    definition: LatticeCapabilityDefinition;
    getSetting: <T>(key: string) => T;
  }> {
    return Array.from(this.capabilities.values()).map((record) => ({
      definition: record.definition,
      getSetting: <T>(key: string): T => {
        const scope = this.context?.scope ?? { type: 'root', id: 'root' };
        return this.settingsManager.getSettingValueSync<T>(
          record.definition.id,
          key,
          scope
        );
      },
    }));
  }

  /**
   * Get all available tools in a flattened format
   * Useful for API tool listing
   */
  getTools(): Array<{
    id: string;
    name: string;
    description: string;
    capabilityId: string;
    featureId: string | null;
    parameters: unknown;
    permissions: unknown;
  }> {
    const tools: Array<{
      id: string;
      name: string;
      description: string;
      capabilityId: string;
      featureId: string | null;
      parameters: unknown;
      permissions: unknown;
    }> = [];

    for (const record of this.capabilities.values()) {
      const { definition } = record;

      // Skip if no AI tooling
      if (!definition.ai?.hasTooling) continue;

      // Capability-level tools
      if (definition.ai.tools) {
        for (const tool of definition.ai.tools) {
          tools.push({
            id: tool.id,
            name: tool.name,
            description: tool.description,
            capabilityId: definition.id,
            featureId: null,
            parameters: tool.parameters,
            permissions: tool.permissions,
          });
        }
      }

      // Feature-level tools
      for (const feature of definition.features) {
        if (!feature.ai?.hasTooling || !feature.ai.tools) continue;

        for (const tool of feature.ai.tools) {
          tools.push({
            id: tool.id,
            name: tool.name,
            description: tool.description,
            capabilityId: definition.id,
            featureId: feature.id,
            parameters: tool.parameters,
            permissions: tool.permissions,
          });
        }
      }
    }

    return tools;
  }

  /**
   * Execute a tool by capability and tool ID
   */
  async executeTool(
    capabilityId: string,
    toolId: string,
    params: Record<string, unknown>,
    context: {
      userId?: string;
      tenantId?: string;
      permissions?: string[];
    }
  ): Promise<unknown> {
    const record = this.capabilities.get(capabilityId);
    if (!record) {
      throw new Error(`Capability "${capabilityId}" not found`);
    }

    const { service, definition } = record;

    // Find the tool
    let tool: { handler: string } | undefined;

    // Check capability-level tools
    if (definition.ai?.tools) {
      tool = definition.ai.tools.find((t) => t.id === toolId);
    }

    // Check feature-level tools if not found
    if (!tool) {
      for (const feature of definition.features) {
        if (feature.ai?.tools) {
          tool = feature.ai.tools.find((t) => t.id === toolId);
          if (tool) break;
        }
      }
    }

    if (!tool) {
      throw new Error(`Tool "${toolId}" not found in capability "${capabilityId}"`);
    }

    // Get the handler
    const handler = service.getHandler(tool.handler);
    if (!handler) {
      throw new Error(`Handler "${tool.handler}" not found for tool "${toolId}"`);
    }

    // Execute the tool
    const executionContext = {
      userId: context.userId,
      tenantId: context.tenantId,
      permissions: context.permissions ?? [],
      scope: this.context?.scope ?? { type: 'root', id: 'root' },
    };

    return handler(params, executionContext);
  }
}
