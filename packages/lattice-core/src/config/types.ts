/**
 * Configuration Types
 *
 * Types for the three-layer configuration cascade:
 * 1. File defaults (lattice.config.ts)
 * 2. Persisted configuration (admin UI → storage)
 * 3. Runtime evaluation (scope + ABAC + feature flags)
 */

import type { ScopeHierarchy, AccessRequirement } from '../access/types.js';

/**
 * Top-level Lattice configuration
 */
export interface LatticeConfig {
  /** Application identity */
  app: AppConfig;

  /** Persistence configuration */
  persistence?: PersistenceConfig;

  /** AI integration configuration */
  ai?: AIConfig;

  /** Blue/green configuration variants */
  variants?: VariantConfig;

  /** Scope hierarchy configuration */
  scopes: ScopeHierarchy;

  /** Surface definitions */
  surfaces: Record<string, SurfaceConfig>;

  /** Experience definitions */
  experiences: Record<string, ExperienceConfig>;

  /** Capability bindings and overrides */
  capabilities: Record<string, CapabilityBindingConfig>;

  /** Explicit mount point configurations (surface + experience → capabilities) */
  mounts?: MountPointConfig[];

  /** Page bindings and overrides */
  pages?: Record<string, PageBindingConfig>;

  /** Feature flag configuration */
  featureFlags?: FeatureFlagConfig;
}

/**
 * Page binding configuration
 */
export interface PageBindingConfig {
  /** Enable/disable the page */
  enabled?: boolean;

  /** Access requirements override */
  access?: AccessRequirement;

  /** Default variant override */
  defaultVariant?: string;

  /** Variant configuration overrides */
  variants?: Record<string, PageVariantOverride>;

  /** Capability configuration overrides */
  capabilities?: Record<string, PageCapabilityOverride>;

  /** Page settings overrides */
  settings?: Record<string, unknown>;
}

/**
 * Page variant override in config
 */
export interface PageVariantOverride {
  /** Override settings for this variant */
  settings?: Record<string, unknown>;

  /** Override capabilities for this variant */
  capabilities?: Record<string, PageCapabilityOverride>;
}

/**
 * Page capability override in config
 */
export interface PageCapabilityOverride {
  /** Override viewer */
  viewer?: string;

  /** Override region */
  region?: string;

  /** Override props */
  props?: Record<string, unknown>;

  /** Override features */
  features?: Record<string, boolean>;

  /** Override settings */
  settings?: Record<string, unknown>;
}

/**
 * Application identity configuration
 */
export interface AppConfig {
  /** Unique application identifier */
  id: string;
  /** Application version */
  version: string;
}

/**
 * Persistence provider configuration
 */
export interface PersistenceConfig {
  /** Persistence provider module or identifier */
  provider: string;
  /** Provider-specific configuration */
  config: Record<string, unknown>;
  /** Optional cache layer */
  cache?: {
    /** Cache provider module or identifier */
    provider: string;
    /** Cache provider configuration */
    config: Record<string, unknown>;
    /** Cache TTL in seconds */
    ttl: number;
  };
}

/**
 * AI integration configuration
 */
export interface AIConfig {
  /** Global AI enable/disable */
  enabled: boolean;

  /** MCP server configuration */
  mcp?: {
    /** Enable MCP server */
    enabled: boolean;
    /** MCP server name */
    serverName: string;
    /** MCP server version */
    version: string;
  };

  /** Default AI tool access requirements */
  defaultAccess?: AccessRequirement;
}

/**
 * Blue/green variant configuration
 */
export interface VariantConfig {
  /** Default variant to use */
  default: string;
  /** Variant definitions */
  definitions: Record<string, VariantDefinition>;
}

/**
 * Single variant definition
 */
export interface VariantDefinition {
  /** Description of this variant */
  description: string;
  /** Capability overrides for this variant */
  capabilities?: Record<string, Partial<CapabilityBindingConfig>>;
}

/**
 * Surface configuration
 */
export interface SurfaceConfig {
  /** Human-readable name */
  name: string;
  /** Description of this surface */
  description?: string;
  /** Path to implementation module */
  implementation?: string;
  /** Access requirements */
  access?: AccessRequirement;
  /** Surface-specific settings */
  settings?: Record<string, unknown>;
  /** Surface-specific configuration */
  config?: Record<string, unknown>;
}

/**
 * Experience configuration
 */
export interface ExperienceConfig {
  /** Human-readable name */
  name: string;
  /** Description of this experience */
  description?: string;
  /** Scopes typically associated with this experience */
  defaultScopes?: string[];
  /** Primary scope level for this experience (e.g. 'user', 'tenant', 'root') */
  defaultScope?: string;
  /** Default permissions granted to users in this experience */
  defaultPermissions?: string[];
  /** Path to implementation module */
  implementation?: string;
  /** Surfaces this experience can be used with */
  applicableSurfaces?: string[];
  /** Access requirements */
  access?: AccessRequirement;
  /** Experience-specific settings */
  settings?: Record<string, unknown>;
  /** Experience-specific configuration */
  config?: Record<string, unknown>;
}

/**
 * Capability binding configuration
 */
export interface CapabilityBindingConfig {
  /** Surfaces where this capability is mounted */
  surfaces?: string[];
  /** Experiences where this capability is mounted ('*' for all) */
  experiences?: string[];
  /** Access requirements override */
  access?: AccessRequirement;
  /** Enable/disable the capability */
  enabled?: boolean;
  /** Controller configuration (for capability sets) */
  controller?: ControllerConfig;
  /** AI configuration for this capability */
  ai?: CapabilityAIConfig;
  /** Feature-specific overrides */
  features?: Record<string, FeatureBindingConfig>;
  /** Capability-specific settings */
  settings?: Record<string, unknown>;
}

/**
 * Controller configuration for capability sets
 */
export interface ControllerConfig {
  /** How the controller is instantiated */
  instantiation: 'singleton' | 'per-surface' | 'per-experience';
}

/**
 * AI configuration for a capability
 */
export interface CapabilityAIConfig {
  /** Enable AI tools for this capability */
  enabled: boolean;
  /** Access requirements for AI tools */
  access?: AccessRequirement;
}

/**
 * Feature-specific binding configuration
 */
export interface FeatureBindingConfig {
  /** Enable/disable the feature */
  enabled?: boolean;
  /** Access requirements override */
  access?: AccessRequirement;
  /** AI configuration for this feature */
  ai?: CapabilityAIConfig;
  /** Feature-specific settings */
  settings?: Record<string, unknown>;
}

/**
 * Feature flag provider configuration
 */
export interface FeatureFlagConfig {
  /** Feature flag provider identifier */
  provider: string;
  /** Provider-specific configuration */
  config: Record<string, unknown>;
  /** Default flag values */
  defaults: Record<string, boolean>;
}

/**
 * Entity types that can have configuration
 */
export type ConfigEntityType =
  | 'surface'
  | 'experience'
  | 'capability'
  | 'feature'
  | 'scope'
  | 'ai-tool'
  | 'config'
  | 'variant'
  | 'page';

/**
 * Resolved configuration value with metadata
 */
export interface ResolvedConfig<T = unknown> {
  /** The resolved value */
  value: T;
  /** Source of the resolved value */
  source: 'file' | 'persisted' | 'runtime';
  /** Scope at which the value was set (if persisted) */
  scope?: ConfigScope;
  /** Variant the value came from (if applicable) */
  variant?: string;
  /** Whether this value is locked from override */
  locked?: boolean;
}

/**
 * Configuration scope for persisted values
 */
export interface ConfigScope {
  /** Global configuration */
  global?: boolean;
  /** Tenant-specific configuration */
  tenantId?: string;
  /** User-specific configuration */
  userId?: string;
}

/**
 * Configuration change event
 */
export interface ConfigChange {
  /** Type of entity changed */
  entityType: ConfigEntityType;
  /** ID of the entity changed */
  entityId: string;
  /** Previous value */
  previousValue: unknown;
  /** New value */
  newValue: unknown;
  /** Scope of the change */
  scope: ConfigScope;
  /** Who made the change */
  modifiedBy?: string;
  /** Timestamp of the change */
  timestamp: number;
}

/**
 * Configuration resolution parameters
 */
export interface ConfigResolveParams {
  /** Type of entity to resolve */
  entityType: ConfigEntityType;
  /** ID of the entity to resolve */
  entityId: string;
  /** Access context for evaluation */
  context: import('../access/types.js').AccessContext;
  /** Specific variant to use (optional) */
  variant?: string;
}

/**
 * Explicit mount point configuration.
 * Defines which capabilities are available at a specific surface + experience intersection.
 */
export interface MountPointConfig {
  /** Surface ID (e.g. 'web', 'api', 'admin', 'agent') */
  surface: string;
  /** Experience ID (e.g. 'trader', 'analyst', 'admin') */
  experience: string;
  /** Capabilities mounted at this point */
  capabilities: MountedCapabilityOverride[];
}

/**
 * Per-capability configuration within a mount point
 */
export interface MountedCapabilityOverride {
  /** Capability ID */
  capabilityId: string;
  /** Whether the capability is enabled at this mount (default: true) */
  enabled?: boolean;
  /** Per-feature availability overrides */
  features?: Record<string, boolean>;
  /** Whether AI tools are enabled at this mount */
  aiEnabled?: boolean;
}
