/**
 * Prisma Capability State Handler
 *
 * Handler for persisting capability and feature enabled/disabled states using Prisma.
 */

import type { ScopeContext } from '../../types/index.js';
import type {
  CapabilityStateHandler,
  CapabilityEnabledState,
  CapabilityEnabledMode,
  SelectedScope,
} from '../../registry/registry.js';

/**
 * Prisma client interface (minimal required interface)
 */
interface PrismaClientLike {
  [key: string]: unknown;
  $transaction?: (operations: unknown[]) => Promise<unknown[]>;
}

/**
 * Prisma model delegate for capability state
 */
interface CapabilityStateModelDelegate {
  upsert(args: {
    where: Record<string, unknown>;
    create: Record<string, unknown>;
    update: Record<string, unknown>;
    include?: Record<string, unknown>;
  }): Promise<CapabilityStateRecord>;
  findUnique(args: {
    where: Record<string, unknown>;
    include?: Record<string, unknown>;
  }): Promise<CapabilityStateRecord | null>;
  findMany(args: { where: Record<string, unknown> }): Promise<CapabilityStateRecord[]>;
}

/**
 * Prisma model delegate for feature state
 */
interface FeatureStateModelDelegate {
  upsert(args: {
    where: Record<string, unknown>;
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }): Promise<unknown>;
  findUnique(args: { where: Record<string, unknown> }): Promise<FeatureStateRecord | null>;
  findMany(args: { where: Record<string, unknown> }): Promise<FeatureStateRecord[]>;
}

/**
 * Prisma model delegate for scope selection
 */
interface ScopeSelectionModelDelegate {
  createMany(args: { data: ScopeSelectionCreateInput[] }): Promise<{ count: number }>;
  deleteMany(args: { where: Record<string, unknown> }): Promise<{ count: number }>;
  findMany(args: { where: Record<string, unknown> }): Promise<ScopeSelectionRecord[]>;
  upsert(args: {
    where: Record<string, unknown>;
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }): Promise<unknown>;
}

interface ScopeSelectionCreateInput {
  capabilityStateId: string;
  childScopeType: string;
  childScopeId: string;
  childScopeName?: string | null;
}

/**
 * Database record shape for scope selection
 */
interface ScopeSelectionRecord {
  id: string;
  capabilityStateId: string;
  childScopeType: string;
  childScopeId: string;
  childScopeName: string | null;
  createdAt: Date;
}

/**
 * Database record shape for capability state
 */
interface CapabilityStateRecord {
  id: string;
  capabilityId: string;
  scopeType: string;
  scopeId: string;
  enabledMode: string;
  isEnabled: boolean;
  isAiEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  scopeSelections?: ScopeSelectionRecord[];
}

/**
 * Database record shape for feature state
 */
interface FeatureStateRecord {
  id: string;
  capabilityId: string;
  featureId: string;
  scopeType: string;
  scopeId: string;
  isEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Configuration for PrismaCapabilityStateHandler
 */
export interface PrismaCapabilityStateHandlerConfig {
  /** Prisma client instance */
  client: PrismaClientLike;
  /** Model name for capability state table (default: 'lattice_capability_state') */
  capabilityStateModelName?: string;
  /** Model name for feature state table (default: 'lattice_feature_state') */
  featureStateModelName?: string;
  /** Model name for scope selection table (default: 'lattice_capability_scope_selection') */
  scopeSelectionModelName?: string;
}

/**
 * Prisma Capability State Handler
 *
 * Provides persistent storage for capability and feature enabled states using Prisma.
 */
export class PrismaCapabilityStateHandler implements CapabilityStateHandler {
  private readonly client: PrismaClientLike;
  private readonly capabilityStateModelName: string;
  private readonly featureStateModelName: string;
  private readonly scopeSelectionModelName: string;

  constructor(config: PrismaCapabilityStateHandlerConfig) {
    this.client = config.client;
    this.capabilityStateModelName = config.capabilityStateModelName ?? 'lattice_capability_state';
    this.featureStateModelName = config.featureStateModelName ?? 'lattice_feature_state';
    this.scopeSelectionModelName = config.scopeSelectionModelName ?? 'lattice_capability_scope_selection';
  }

  /**
   * Get the Prisma model delegate for capability state
   */
  private getCapabilityStateModel(): CapabilityStateModelDelegate {
    const delegate = this.client[this.capabilityStateModelName];
    if (!delegate || typeof delegate !== 'object') {
      throw new Error(
        `Prisma model "${this.capabilityStateModelName}" not found. ` +
          'Make sure to add the lattice_capability_state model to your Prisma schema.'
      );
    }
    return delegate as CapabilityStateModelDelegate;
  }

  /**
   * Get the Prisma model delegate for feature state
   */
  private getFeatureStateModel(): FeatureStateModelDelegate {
    const delegate = this.client[this.featureStateModelName];
    if (!delegate || typeof delegate !== 'object') {
      throw new Error(
        `Prisma model "${this.featureStateModelName}" not found. ` +
          'Make sure to add the lattice_feature_state model to your Prisma schema.'
      );
    }
    return delegate as FeatureStateModelDelegate;
  }

  /**
   * Get the Prisma model delegate for scope selection
   */
  private getScopeSelectionModel(): ScopeSelectionModelDelegate {
    const delegate = this.client[this.scopeSelectionModelName];
    if (!delegate || typeof delegate !== 'object') {
      throw new Error(
        `Prisma model "${this.scopeSelectionModelName}" not found. ` +
          'Make sure to add the lattice_capability_scope_selection model to your Prisma schema.'
      );
    }
    return delegate as ScopeSelectionModelDelegate;
  }

  /**
   * Get capability state including enabledMode and selectedScopes
   */
  async getCapabilityState(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<CapabilityEnabledState | null> {
    const model = this.getCapabilityStateModel();

    const record = await model.findUnique({
      where: {
        capabilityId_scopeType_scopeId: {
          capabilityId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
      include: {
        scopeSelections: true,
      },
    });

    if (!record) return null;

    return {
      isEnabled: record.isEnabled,
      isAiEnabled: record.isAiEnabled,
      enabledMode: (record.enabledMode as CapabilityEnabledMode) || 'enabled',
      selectedScopes: record.scopeSelections?.map((s) => ({
        type: s.childScopeType,
        id: s.childScopeId,
        name: s.childScopeName ?? undefined,
      })),
    };
  }

  /**
   * Set capability state including enabledMode
   */
  async setCapabilityState(
    capabilityId: string,
    scope: ScopeContext,
    state: Partial<CapabilityEnabledState>
  ): Promise<void> {
    const model = this.getCapabilityStateModel();

    // Get current state to merge with
    const current = await this.getCapabilityState(capabilityId, scope);

    // Determine enabledMode
    const enabledMode = state.enabledMode ?? current?.enabledMode ?? 'enabled';

    // Derive isEnabled from enabledMode for backward compatibility
    const isEnabled = enabledMode !== 'disabled';

    const merged = {
      enabledMode,
      isEnabled,
      isAiEnabled: state.isAiEnabled ?? current?.isAiEnabled ?? false,
    };

    await model.upsert({
      where: {
        capabilityId_scopeType_scopeId: {
          capabilityId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
      create: {
        capabilityId,
        scopeType: scope.type,
        scopeId: scope.id,
        enabledMode: merged.enabledMode,
        isEnabled: merged.isEnabled,
        isAiEnabled: merged.isAiEnabled,
      },
      update: {
        enabledMode: merged.enabledMode,
        isEnabled: merged.isEnabled,
        isAiEnabled: merged.isAiEnabled,
      },
    });
  }

  /**
   * Get feature state
   */
  async getFeatureState(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): Promise<boolean | null> {
    const model = this.getFeatureStateModel();

    const record = await model.findUnique({
      where: {
        capabilityId_featureId_scopeType_scopeId: {
          capabilityId,
          featureId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
    });

    return record?.isEnabled ?? null;
  }

  /**
   * Set feature state
   */
  async setFeatureState(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext,
    enabled: boolean
  ): Promise<void> {
    const model = this.getFeatureStateModel();

    await model.upsert({
      where: {
        capabilityId_featureId_scopeType_scopeId: {
          capabilityId,
          featureId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
      create: {
        capabilityId,
        featureId,
        scopeType: scope.type,
        scopeId: scope.id,
        isEnabled: enabled,
      },
      update: {
        isEnabled: enabled,
      },
    });
  }

  /**
   * Get all feature states for a capability at a scope
   */
  async getAllFeatureStates(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<Map<string, boolean>> {
    const model = this.getFeatureStateModel();

    const records = await model.findMany({
      where: {
        capabilityId,
        scopeType: scope.type,
        scopeId: scope.id,
      },
    });

    const result = new Map<string, boolean>();
    for (const record of records) {
      result.set(record.featureId, record.isEnabled);
    }

    return result;
  }

  // ─────────────────────────────────────────────────────────────
  // Scope Selection Methods (for selective mode)
  // ─────────────────────────────────────────────────────────────

  /**
   * Get selected scopes for a capability at a scope
   */
  async getSelectedScopes(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<SelectedScope[]> {
    const state = await this.getCapabilityState(capabilityId, scope);
    return state?.selectedScopes || [];
  }

  /**
   * Set selected scopes (replaces all existing selections)
   */
  async setSelectedScopes(
    capabilityId: string,
    scope: ScopeContext,
    selectedScopes: SelectedScope[]
  ): Promise<void> {
    const stateModel = this.getCapabilityStateModel();
    const selectionModel = this.getScopeSelectionModel();

    // First, ensure capability state exists
    const stateRecord = await stateModel.findUnique({
      where: {
        capabilityId_scopeType_scopeId: {
          capabilityId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
    });

    if (!stateRecord) {
      throw new Error(
        `Capability state for "${capabilityId}" at scope ${scope.type}:${scope.id} must exist before setting scope selections`
      );
    }

    // Delete existing selections
    await selectionModel.deleteMany({
      where: { capabilityStateId: stateRecord.id },
    });

    // Create new selections
    if (selectedScopes.length > 0) {
      await selectionModel.createMany({
        data: selectedScopes.map((s) => ({
          capabilityStateId: stateRecord.id,
          childScopeType: s.type,
          childScopeId: s.id,
          childScopeName: s.name ?? null,
        })),
      });
    }
  }

  /**
   * Add a single selected scope
   */
  async addSelectedScope(
    capabilityId: string,
    scope: ScopeContext,
    childScope: SelectedScope
  ): Promise<void> {
    const stateModel = this.getCapabilityStateModel();
    const selectionModel = this.getScopeSelectionModel();

    const stateRecord = await stateModel.findUnique({
      where: {
        capabilityId_scopeType_scopeId: {
          capabilityId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
    });

    if (!stateRecord) {
      throw new Error(
        `Capability state for "${capabilityId}" at scope ${scope.type}:${scope.id} must exist before adding scope selection`
      );
    }

    await selectionModel.upsert({
      where: {
        capabilityStateId_childScopeType_childScopeId: {
          capabilityStateId: stateRecord.id,
          childScopeType: childScope.type,
          childScopeId: childScope.id,
        },
      },
      create: {
        capabilityStateId: stateRecord.id,
        childScopeType: childScope.type,
        childScopeId: childScope.id,
        childScopeName: childScope.name ?? null,
      },
      update: {
        childScopeName: childScope.name ?? null,
      },
    });
  }

  /**
   * Remove a selected scope
   */
  async removeSelectedScope(
    capabilityId: string,
    scope: ScopeContext,
    childScopeType: string,
    childScopeId: string
  ): Promise<void> {
    const stateModel = this.getCapabilityStateModel();
    const selectionModel = this.getScopeSelectionModel();

    const stateRecord = await stateModel.findUnique({
      where: {
        capabilityId_scopeType_scopeId: {
          capabilityId,
          scopeType: scope.type,
          scopeId: scope.id,
        },
      },
    });

    if (!stateRecord) return;

    await selectionModel.deleteMany({
      where: {
        capabilityStateId: stateRecord.id,
        childScopeType,
        childScopeId,
      },
    });
  }
}

/**
 * In-memory capability state handler for testing
 */
export class InMemoryCapabilityStateHandler implements CapabilityStateHandler {
  private readonly capabilityStates: Map<string, CapabilityEnabledState> = new Map();
  private readonly featureStates: Map<string, boolean> = new Map();

  private getCapabilityKey(capabilityId: string, scope: ScopeContext): string {
    return `${capabilityId}:${scope.type}:${scope.id}`;
  }

  private getFeatureKey(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): string {
    return `${capabilityId}:${featureId}:${scope.type}:${scope.id}`;
  }

  async getCapabilityState(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<CapabilityEnabledState | null> {
    const key = this.getCapabilityKey(capabilityId, scope);
    return this.capabilityStates.get(key) ?? null;
  }

  async setCapabilityState(
    capabilityId: string,
    scope: ScopeContext,
    state: Partial<CapabilityEnabledState>
  ): Promise<void> {
    const key = this.getCapabilityKey(capabilityId, scope);
    const current = this.capabilityStates.get(key) ?? {
      isEnabled: true,
      isAiEnabled: false,
      enabledMode: 'enabled' as CapabilityEnabledMode,
    };

    // Determine enabledMode
    const enabledMode = state.enabledMode ?? current.enabledMode ?? 'enabled';
    // Derive isEnabled from enabledMode
    const isEnabled = enabledMode !== 'disabled';

    this.capabilityStates.set(key, {
      ...current,
      ...state,
      enabledMode,
      isEnabled,
    });
  }

  async getFeatureState(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext
  ): Promise<boolean | null> {
    const key = this.getFeatureKey(capabilityId, featureId, scope);
    return this.featureStates.get(key) ?? null;
  }

  async setFeatureState(
    capabilityId: string,
    featureId: string,
    scope: ScopeContext,
    enabled: boolean
  ): Promise<void> {
    const key = this.getFeatureKey(capabilityId, featureId, scope);
    this.featureStates.set(key, enabled);
  }

  async getAllFeatureStates(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<Map<string, boolean>> {
    const prefix = `${capabilityId}:`;
    const suffix = `:${scope.type}:${scope.id}`;
    const result = new Map<string, boolean>();

    for (const [key, value] of this.featureStates.entries()) {
      if (key.startsWith(prefix) && key.endsWith(suffix)) {
        // Extract featureId from key
        const featureId = key.slice(prefix.length, -suffix.length);
        result.set(featureId, value);
      }
    }

    return result;
  }

  // ─────────────────────────────────────────────────────────────
  // Scope Selection Methods (for selective mode)
  // ─────────────────────────────────────────────────────────────

  async getSelectedScopes(
    capabilityId: string,
    scope: ScopeContext
  ): Promise<SelectedScope[]> {
    const state = await this.getCapabilityState(capabilityId, scope);
    return state?.selectedScopes || [];
  }

  async setSelectedScopes(
    capabilityId: string,
    scope: ScopeContext,
    selectedScopes: SelectedScope[]
  ): Promise<void> {
    const key = this.getCapabilityKey(capabilityId, scope);
    const current = this.capabilityStates.get(key);

    if (!current) {
      throw new Error(
        `Capability state for "${capabilityId}" at scope ${scope.type}:${scope.id} must exist before setting scope selections`
      );
    }

    this.capabilityStates.set(key, {
      ...current,
      selectedScopes,
    });
  }

  async addSelectedScope(
    capabilityId: string,
    scope: ScopeContext,
    childScope: SelectedScope
  ): Promise<void> {
    const key = this.getCapabilityKey(capabilityId, scope);
    const current = this.capabilityStates.get(key);

    if (!current) {
      throw new Error(
        `Capability state for "${capabilityId}" at scope ${scope.type}:${scope.id} must exist before adding scope selection`
      );
    }

    const existingScopes = current.selectedScopes || [];
    const exists = existingScopes.some(
      (s) => s.type === childScope.type && s.id === childScope.id
    );

    if (!exists) {
      this.capabilityStates.set(key, {
        ...current,
        selectedScopes: [...existingScopes, childScope],
      });
    }
  }

  async removeSelectedScope(
    capabilityId: string,
    scope: ScopeContext,
    childScopeType: string,
    childScopeId: string
  ): Promise<void> {
    const key = this.getCapabilityKey(capabilityId, scope);
    const current = this.capabilityStates.get(key);

    if (!current) return;

    const existingScopes = current.selectedScopes || [];
    this.capabilityStates.set(key, {
      ...current,
      selectedScopes: existingScopes.filter(
        (s) => !(s.type === childScopeType && s.id === childScopeId)
      ),
    });
  }

  clear(): void {
    this.capabilityStates.clear();
    this.featureStates.clear();
  }
}
