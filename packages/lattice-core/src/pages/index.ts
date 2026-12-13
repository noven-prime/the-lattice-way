/**
 * Pages Module
 *
 * Page composition and orchestration for Lattice.
 *
 * Pages are first-class constructs that orchestrate capability compositions
 * with independent access control, variant management (A/B testing, rollout),
 * and programmatic resolution.
 *
 * @packageDocumentation
 */

// Registry
export { PageRegistry } from './PageRegistry.js';
export type { PageRegistryConfig, Unsubscribe } from './PageRegistry.js';

// Resolver
export { PageResolver } from './PageResolver.js';
export type { PageResolverConfig } from './PageResolver.js';

// Definition helpers
export {
  definePage,
  capability,
  CapabilityEntryBuilder,
  composition,
  CompositionBuilder,
  variant,
  VariantBuilder,
} from './definePage.js';

// Types
export type {
  // Page definition types
  PageDefinition,
  PageComposition,
  PageCapabilityEntry,
  PageVariant,
  PageDeployment,
  PageABTestConfig,
  PageRolloutRule,
  AttributeCondition,
  PageBindingConfig,

  // Viewer configuration types
  PageViewerConfig,
  RegionConfig,
  CapabilityViewerConfig,

  // Settings types
  PageSettingsSchema,
  PageSettingDefinition,

  // Resolved page types
  ResolvedPage,
  ResolvedCapabilityEntry,
  FeatureState,

  // Resolution types
  PageResolutionContext,
  PageResolutionResult,

  // Event types
  PageChangeEvent,
  PageChangeCallback,
} from './types.js';
