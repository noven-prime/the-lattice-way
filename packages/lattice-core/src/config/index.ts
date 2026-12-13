/**
 * Configuration Module
 *
 * Three-layer configuration cascade:
 * 1. File defaults (lattice.config.ts)
 * 2. Persisted configuration (admin UI → storage)
 * 3. Runtime evaluation (scope + ABAC + feature flags)
 */

export { defineLatticeConfig } from './defineLatticeConfig.js';
export { ConfigResolver } from './ConfigResolver.js';
export type { ConfigResolverConfig } from './ConfigResolver.js';
export type {
  LatticeConfig,
  AppConfig,
  PersistenceConfig,
  AIConfig,
  VariantConfig,
  VariantDefinition,
  SurfaceConfig,
  ExperienceConfig,
  CapabilityBindingConfig,
  ControllerConfig,
  CapabilityAIConfig,
  FeatureBindingConfig,
  FeatureFlagConfig,
  PageBindingConfig,
  PageVariantOverride,
  PageCapabilityOverride,
  ConfigEntityType,
  ResolvedConfig,
  ConfigScope,
  ConfigChange,
  ConfigResolveParams,
  MountPointConfig,
  MountedCapabilityOverride,
} from './types.js';
