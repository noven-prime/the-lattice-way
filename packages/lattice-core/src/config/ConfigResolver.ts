/**
 * Config Resolver
 *
 * Resolves configuration through the three-layer cascade:
 * 1. File defaults (lattice.config.ts)
 * 2. Persisted configuration (admin UI → storage)
 * 3. Runtime evaluation (scope + ABAC + feature flags)
 */

import { AccessEngine } from '../access/AccessEngine.js';
import type { AccessContext } from '../access/types.js';
import type { PersistenceProvider } from '../persistence/types.js';
import type {
  LatticeConfig,
  ConfigEntityType,
  ResolvedConfig,
  ConfigScope,
  ConfigResolveParams,
  ConfigChange,
  SurfaceConfig,
  ExperienceConfig,
  CapabilityBindingConfig,
  FeatureBindingConfig,
} from './types.js';

/**
 * Unsubscribe function type
 */
export type Unsubscribe = () => void;

/**
 * Config resolver configuration
 */
export interface ConfigResolverConfig {
  /**
   * Lattice configuration
   */
  config: LatticeConfig;

  /**
   * Persistence provider (optional)
   */
  persistence?: PersistenceProvider | null;

  /**
   * Pre-configured access engine (optional - will create one if not provided)
   */
  accessEngine?: AccessEngine;
}

/**
 * Config Resolver
 *
 * Resolves configuration values by merging three layers:
 * 1. File defaults from the Lattice config
 * 2. Persisted overrides from storage
 * 3. Runtime evaluation based on context
 */
export class ConfigResolver {
  private readonly accessEngine: AccessEngine;
  private readonly fileConfig: LatticeConfig;
  private readonly persistenceProvider: PersistenceProvider | null;
  private readonly subscribers: Set<(change: ConfigChange) => void> = new Set();

  constructor(config: ConfigResolverConfig) {
    this.fileConfig = config.config;
    this.persistenceProvider = config.persistence ?? null;
    this.accessEngine = config.accessEngine ?? new AccessEngine({
      scopeHierarchy: this.fileConfig.scopes,
    });
  }

  /**
   * Resolve a configuration value.
   *
   * @param params - Resolution parameters
   * @returns Resolved configuration with metadata
   */
  async resolve<T>(params: ConfigResolveParams): Promise<ResolvedConfig<T>> {
    const { entityType, entityId, context, variant } = params;

    // Layer 1: Get file defaults
    const fileValue = this.getFileDefault(entityType, entityId, variant);

    // Layer 2: Get persisted override
    const persistedValue = await this.getPersistedValue(entityType, entityId, context);

    // Layer 3: Runtime evaluation
    const mergedValue = this.mergeValues(fileValue, persistedValue?.value);
    const accessResult = this.evaluateAccess(entityType, entityId, mergedValue, context);

    return {
      value: accessResult.allowed ? (mergedValue as T) : (null as T),
      source: persistedValue ? 'persisted' : 'file',
      scope: persistedValue?.scope,
      variant: variant ?? this.fileConfig.variants?.default,
      locked: persistedValue?.locked,
    };
  }

  /**
   * Resolve a surface configuration.
   */
  async resolveSurface(
    surfaceId: string,
    context: AccessContext
  ): Promise<ResolvedConfig<SurfaceConfig | null>> {
    const config = await this.resolve<SurfaceConfig>({
      entityType: 'surface',
      entityId: surfaceId,
      context,
    });

    // Check access
    const surface = this.fileConfig.surfaces[surfaceId];
    if (surface?.access) {
      const accessResult = this.accessEngine.checkAccess(context, surface.access);
      if (!accessResult.allowed) {
        return {
          value: null,
          source: config.source,
          scope: config.scope,
        };
      }
    }

    return config;
  }

  /**
   * Resolve an experience configuration.
   */
  async resolveExperience(
    experienceId: string,
    context: AccessContext
  ): Promise<ResolvedConfig<ExperienceConfig | null>> {
    const config = await this.resolve<ExperienceConfig>({
      entityType: 'experience',
      entityId: experienceId,
      context,
    });

    // Check access
    const experience = this.fileConfig.experiences[experienceId];
    if (experience?.access) {
      const accessResult = this.accessEngine.checkAccess(context, experience.access);
      if (!accessResult.allowed) {
        return {
          value: null,
          source: config.source,
          scope: config.scope,
        };
      }
    }

    return config;
  }

  /**
   * Resolve a capability configuration.
   */
  async resolveCapability(
    capabilityId: string,
    context: AccessContext
  ): Promise<ResolvedConfig<CapabilityBindingConfig | null>> {
    const config = await this.resolve<CapabilityBindingConfig>({
      entityType: 'capability',
      entityId: capabilityId,
      context,
    });

    if (!config.value) {
      return {
        value: null,
        source: config.source,
      };
    }

    // Check if capability is enabled
    if (config.value.enabled === false) {
      return {
        value: null,
        source: config.source,
        scope: config.scope,
      };
    }

    // Check access
    if (config.value.access) {
      const accessResult = this.accessEngine.checkAccess(context, config.value.access);
      if (!accessResult.allowed) {
        return {
          value: null,
          source: config.source,
          scope: config.scope,
        };
      }
    }

    return config;
  }

  /**
   * Resolve a feature configuration.
   */
  async resolveFeature(
    capabilityId: string,
    featureId: string,
    context: AccessContext
  ): Promise<ResolvedConfig<FeatureBindingConfig | null>> {
    // First resolve the capability
    const capabilityConfig = await this.resolveCapability(capabilityId, context);
    if (!capabilityConfig.value) {
      return {
        value: null,
        source: capabilityConfig.source,
      };
    }

    // Get feature config from capability
    const featureConfig = capabilityConfig.value.features?.[featureId];
    if (!featureConfig) {
      // Feature not configured, use defaults
      return {
        value: { enabled: true },
        source: 'file',
      };
    }

    // Check if feature is enabled
    if (featureConfig.enabled === false) {
      return {
        value: null,
        source: capabilityConfig.source,
        scope: capabilityConfig.scope,
      };
    }

    // Check access
    if (featureConfig.access) {
      const accessResult = this.accessEngine.checkAccess(context, featureConfig.access);
      if (!accessResult.allowed) {
        return {
          value: null,
          source: capabilityConfig.source,
          scope: capabilityConfig.scope,
        };
      }
    }

    return {
      value: featureConfig,
      source: capabilityConfig.source,
      scope: capabilityConfig.scope,
    };
  }

  /**
   * Check if AI is enabled for an entity.
   */
  async isAIEnabled(
    entityType: 'capability' | 'feature',
    entityId: string,
    context: AccessContext
  ): Promise<boolean> {
    // Check global AI setting
    if (this.fileConfig.ai?.enabled === false) {
      return false;
    }

    if (entityType === 'capability') {
      const config = await this.resolveCapability(entityId, context);
      if (!config.value) return false;

      // Check capability-level AI setting
      if (config.value.ai?.enabled === false) return false;

      // Check AI access requirements
      if (config.value.ai?.access) {
        const accessResult = this.accessEngine.checkAccess(context, config.value.ai.access);
        return accessResult.allowed;
      }

      return config.value.ai?.enabled ?? true;
    }

    // For features, parse capabilityId/featureId
    const [capabilityId, featureId] = entityId.split('/');
    const featureConfig = await this.resolveFeature(capabilityId, featureId, context);
    if (!featureConfig.value) return false;

    // Check feature-level AI setting
    if (featureConfig.value.ai?.enabled === false) return false;

    // Check AI access requirements
    if (featureConfig.value.ai?.access) {
      const accessResult = this.accessEngine.checkAccess(context, featureConfig.value.ai.access);
      return accessResult.allowed;
    }

    return featureConfig.value.ai?.enabled ?? true;
  }

  /**
   * Subscribe to configuration changes.
   */
  subscribe(
    filter: { tenantId?: string },
    callback: (change: ConfigChange) => void
  ): Unsubscribe {
    this.subscribers.add(callback);

    // Subscribe to persistence provider if available
    let providerUnsubscribe: Unsubscribe | undefined;
    if (this.persistenceProvider) {
      providerUnsubscribe = this.persistenceProvider.subscribe((change) => {
        // Filter by tenant if specified
        if (filter.tenantId && change.scope.tenantId !== filter.tenantId) {
          return;
        }
        callback(change);
      });
    }

    return () => {
      this.subscribers.delete(callback);
      providerUnsubscribe?.();
    };
  }

  /**
   * Get the access engine for direct access checks.
   */
  getAccessEngine(): AccessEngine {
    return this.accessEngine;
  }

  /**
   * Get the raw file configuration.
   */
  getFileConfig(): Readonly<LatticeConfig> {
    return this.fileConfig;
  }

  // ─────────────────────────────────────────────────────────────
  // Private Methods
  // ─────────────────────────────────────────────────────────────

  /**
   * Get the file default value for an entity.
   */
  private getFileDefault(
    entityType: ConfigEntityType,
    entityId: string,
    variant?: string
  ): unknown {
    // Get base config
    let baseValue: unknown;

    switch (entityType) {
      case 'surface':
        baseValue = this.fileConfig.surfaces[entityId];
        break;
      case 'experience':
        baseValue = this.fileConfig.experiences[entityId];
        break;
      case 'capability':
        baseValue = this.fileConfig.capabilities[entityId];
        break;
      case 'feature': {
        // Feature IDs are in format "capabilityId/featureId"
        const [capId, featId] = entityId.split('/');
        baseValue = this.fileConfig.capabilities[capId]?.features?.[featId];
        break;
      }
      default:
        baseValue = undefined;
    }

    // Apply variant overrides if applicable
    const activeVariant = variant ?? this.fileConfig.variants?.default;
    if (activeVariant && this.fileConfig.variants?.definitions[activeVariant]) {
      const variantDef = this.fileConfig.variants.definitions[activeVariant];
      if (entityType === 'capability' && variantDef.capabilities?.[entityId]) {
        baseValue = this.mergeValues(baseValue, variantDef.capabilities[entityId]);
      }
    }

    return baseValue;
  }

  /**
   * Get persisted value from storage.
   */
  private async getPersistedValue(
    entityType: ConfigEntityType,
    entityId: string,
    context: AccessContext
  ): Promise<{ value: unknown; scope: ConfigScope; locked?: boolean } | null> {
    if (!this.persistenceProvider) {
      return null;
    }

    // Build scope hierarchy to check (most specific first)
    const scopes: ConfigScope[] = [];

    // User-specific
    if (context.attributes.user?.id) {
      scopes.push({ userId: String(context.attributes.user.id) });
    }

    // Tenant-specific
    if (context.attributes.tenant?.id) {
      scopes.push({ tenantId: String(context.attributes.tenant.id) });
    }

    // Global
    scopes.push({ global: true });

    // Check each scope level for a persisted value
    for (const scope of scopes) {
      const result = await this.persistenceProvider.getConfig({
        entityType,
        entityId,
        scope,
      });

      if (result) {
        return {
          value: result.value,
          scope,
          locked: result.locked,
        };
      }
    }

    return null;
  }

  /**
   * Merge two configuration values (shallow merge for objects).
   */
  private mergeValues(base: unknown, override: unknown): unknown {
    if (override === undefined || override === null) {
      return base;
    }

    if (base === undefined || base === null) {
      return override;
    }

    // If both are objects, shallow merge
    if (
      typeof base === 'object' &&
      typeof override === 'object' &&
      !Array.isArray(base) &&
      !Array.isArray(override)
    ) {
      return {
        ...(base as Record<string, unknown>),
        ...(override as Record<string, unknown>),
      };
    }

    // Otherwise, override takes precedence
    return override;
  }

  /**
   * Evaluate access for an entity.
   */
  private evaluateAccess(
    entityType: ConfigEntityType,
    entityId: string,
    config: unknown,
    context: AccessContext
  ): { allowed: boolean } {
    // Get access requirements from config
    const accessReq = (config as { access?: import('../access/types.js').AccessRequirement })?.access;

    if (!accessReq) {
      return { allowed: true };
    }

    return this.accessEngine.checkAccess(context, accessReq);
  }
}
