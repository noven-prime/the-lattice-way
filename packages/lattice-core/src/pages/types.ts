/**
 * Page Module Types
 *
 * Types for page composition and orchestration.
 * Pages are first-class Lattice constructs that orchestrate capability
 * compositions with independent access control, variant management,
 * and programmatic resolution.
 */

import type { AccessRequirement, AccessContext } from '../access/types.js';
import type { MountPoint } from '../mount/types.js';

// ============================================================================
// Page Definition Types
// ============================================================================

/**
 * Definition of a page and its capability composition
 */
export interface PageDefinition {
  /**
   * Unique page identifier (e.g., '@myorg/commerce/cart-page')
   */
  id: string;

  /**
   * Human-readable name
   */
  name: string;

  /**
   * Page description
   */
  description?: string;

  /**
   * Route path pattern (e.g., '/dashboard', '/accounts/:id')
   * Used for page lookup by route
   */
  route?: string;

  /**
   * Page version for compatibility checking
   */
  version: string;

  /**
   * Page-level access requirements (checked first, before capability access)
   */
  access?: AccessRequirement;

  /**
   * Default capability composition for this page
   */
  composition: PageComposition;

  /**
   * Page-level metadata (consumer-interpreted)
   */
  metadata?: Record<string, unknown>;

  /**
   * Page variants for A/B testing / rollout
   */
  variants?: Record<string, PageVariant>;

  /**
   * Deployment configuration
   */
  deployment?: PageDeployment;
}

/**
 * Page composition - the capabilities and settings for a page
 */
export interface PageComposition {
  /**
   * Capabilities composed on this page
   */
  capabilities: PageCapabilityEntry[];

  /**
   * Page-level settings (available via usePageSettings hook)
   */
  settings?: Record<string, unknown>;
}

/**
 * Entry for a capability in a page composition
 */
export interface PageCapabilityEntry {
  /**
   * Capability ID to mount
   */
  id: string;

  /**
   * Which viewer to use (default: 'default')
   */
  viewer?: string;

  /**
   * Layout region hint (consumer-interpreted, e.g., 'main', 'sidebar', 'header')
   */
  region?: string;

  /**
   * Props passed to the viewer
   */
  props?: Record<string, unknown>;

  /**
   * If true, page renders without this capability if unavailable
   */
  optional?: boolean;

  /**
   * Required capability version (semver range)
   */
  version?: string;

  /**
   * Optional instance alias for multiple mounts of same capability
   */
  alias?: string;

  /**
   * Mount-specific access override
   */
  access?: AccessRequirement;

  /**
   * Features to enable/disable at page level
   */
  features?: Record<string, boolean>;

  /**
   * Capability-specific settings overrides
   */
  settings?: Record<string, unknown>;

  /**
   * Priority for ordering (higher = earlier)
   */
  priority?: number;
}

/**
 * Page variant for A/B testing / rollout
 */
export interface PageVariant {
  /**
   * Variant description
   */
  description?: string;

  /**
   * Override composition for this variant
   */
  composition?: Partial<PageComposition>;

  /**
   * Override specific capabilities (merged with default composition)
   */
  capabilityOverrides?: Record<string, Partial<PageCapabilityEntry>>;
}

/**
 * Page deployment configuration
 */
export interface PageDeployment {
  /**
   * Which variant if no rules match
   */
  defaultVariant?: string;

  /**
   * A/B testing configuration
   */
  abTest?: PageABTestConfig;

  /**
   * Staged rollout / force assignment configuration
   */
  rollout?: Record<string, PageRolloutRule>;
}

/**
 * A/B test configuration
 */
export interface PageABTestConfig {
  /**
   * Whether A/B testing is enabled
   */
  enabled: boolean;

  /**
   * Variants participating in the test
   */
  variants: string[];

  /**
   * Distribution percentages (variant ID → percentage)
   */
  distribution: Record<string, number>;

  /**
   * Conditions for A/B test eligibility
   */
  conditions?: AttributeCondition[];
}

/**
 * Rollout rule for a variant
 */
export interface PageRolloutRule {
  /**
   * Scopes that should receive this variant
   */
  scopes?: string[];

  /**
   * User IDs that should receive this variant
   */
  userIds?: string[];

  /**
   * Tenant IDs that should receive this variant
   */
  tenantIds?: string[];

  /**
   * Attribute conditions for this variant
   */
  conditions?: AttributeCondition[];
}

/**
 * Attribute condition for targeting
 */
export interface AttributeCondition {
  /**
   * Attribute path (e.g., 'user.segment', 'tenant.plan')
   */
  attribute: string;

  /**
   * Comparison operator
   */
  operator: 'equals' | 'not_equals' | 'in' | 'not_in' | 'contains' | 'matches' | 'gt' | 'lt' | 'gte' | 'lte';

  /**
   * Value to compare against
   */
  value: unknown;
}

// ============================================================================
// Page Viewer Configuration Types
// ============================================================================

/**
 * Page-level viewer configuration
 */
export interface PageViewerConfig {
  /**
   * Layout mode
   */
  layout?: 'full' | 'split' | 'sidebar' | 'custom';

  /**
   * Theme override
   */
  theme?: string;

  /**
   * Region definitions
   */
  regions?: Record<string, RegionConfig>;

  /**
   * Custom properties
   */
  custom?: Record<string, unknown>;
}

/**
 * Region configuration within a page
 */
export interface RegionConfig {
  /**
   * Region position
   */
  position?: 'main' | 'sidebar' | 'header' | 'footer' | string;

  /**
   * Region size
   */
  size?: 'full' | 'half' | 'third' | 'quarter' | string;

  /**
   * Whether region is collapsible
   */
  collapsible?: boolean;

  /**
   * Default collapsed state
   */
  defaultCollapsed?: boolean;
}

/**
 * Capability-specific viewer configuration
 */
export interface CapabilityViewerConfig {
  /**
   * Render mode
   */
  mode?: 'embedded' | 'modal' | 'panel' | 'fullscreen';

  /**
   * Size constraints
   */
  size?: {
    minWidth?: number;
    maxWidth?: number;
    minHeight?: number;
    maxHeight?: number;
  };

  /**
   * Custom styling class
   */
  className?: string;

  /**
   * Custom properties
   */
  custom?: Record<string, unknown>;
}

// ============================================================================
// Page Settings Types
// ============================================================================

/**
 * Page settings schema definition
 */
export interface PageSettingsSchema {
  /**
   * Settings definitions
   */
  definitions: PageSettingDefinition[];
}

/**
 * Individual page setting definition
 */
export interface PageSettingDefinition {
  /**
   * Setting key
   */
  key: string;

  /**
   * Display label
   */
  label: string;

  /**
   * Setting type
   */
  type: 'string' | 'number' | 'boolean' | 'select' | 'json';

  /**
   * Default value
   */
  defaultValue?: unknown;

  /**
   * Options for select type
   */
  options?: Array<{ value: unknown; label: string }>;

  /**
   * Description
   */
  description?: string;
}

// ============================================================================
// Resolved Page Types
// ============================================================================

/**
 * Fully resolved page with access-checked capabilities
 */
export interface ResolvedPage {
  /**
   * Page ID
   */
  pageId: string;

  /**
   * Active variant (if any)
   */
  variant: string;

  /**
   * Whether the page is accessible to the current user
   */
  accessible: boolean;

  /**
   * Why inaccessible (if applicable)
   */
  accessDenied?: {
    reason: 'page_access' | 'no_accessible_capabilities';
    details?: string;
  };

  /**
   * Resolved capabilities in the composition
   */
  composition: ResolvedCapabilityEntry[];

  /**
   * Page metadata
   */
  metadata?: Record<string, unknown>;

  /**
   * Resolved settings (with variant overrides applied)
   */
  settings?: Record<string, unknown>;
}

/**
 * Resolved capability entry with access result
 */
export interface ResolvedCapabilityEntry {
  /**
   * Capability ID
   */
  capabilityId: string;

  /**
   * Viewer to use
   */
  viewer: string;

  /**
   * Region assignment
   */
  region?: string;

  /**
   * Props for the viewer
   */
  props?: Record<string, unknown>;

  /**
   * Whether capability is accessible
   */
  accessible: boolean;

  /**
   * Whether capability is enabled
   */
  enabled: boolean;

  /**
   * Resolved features within this capability
   */
  features: Record<string, FeatureState>;

  /**
   * Version compatibility result
   */
  versionMatch?: 'exact' | 'compatible' | 'mismatch' | 'unknown';

  /**
   * Warning messages (e.g., version mismatch)
   */
  warnings?: string[];
}

/**
 * Feature state within a resolved capability
 */
export interface FeatureState {
  /**
   * Whether feature is enabled
   */
  enabled: boolean;

  /**
   * Whether feature is accessible to current user
   */
  accessible: boolean;
}

// ============================================================================
// Page Resolution Context
// ============================================================================

/**
 * Context for page resolution
 */
export interface PageResolutionContext {
  /**
   * Mount point to resolve for
   */
  mountPoint: MountPoint;

  /**
   * User access context
   */
  accessContext: AccessContext;

  /**
   * Force specific variant (overrides rollout/A/B test)
   */
  forceVariant?: string;

  /**
   * Skip caching
   */
  skipCache?: boolean;
}

/**
 * Page resolution result
 */
export interface PageResolutionResult {
  /**
   * Whether resolution succeeded
   */
  success: boolean;

  /**
   * Resolved page (if successful)
   */
  page?: ResolvedPage;

  /**
   * Error message (if failed)
   */
  error?: string;

  /**
   * Page-level access denied
   */
  accessDenied?: boolean;
}

// ============================================================================
// Page Registry Types
// ============================================================================

/**
 * Page change event types
 */
export type PageChangeEvent =
  | { type: 'registered'; pageId: string }
  | { type: 'unregistered'; pageId: string }
  | { type: 'updated'; pageId: string }
  | { type: 'variant_changed'; pageId: string; variantId: string };

/**
 * Callback for page change events
 */
export type PageChangeCallback = (event: PageChangeEvent) => void;

// ============================================================================
// Page Config Types (for lattice.config.ts)
// ============================================================================

/**
 * Page binding configuration in lattice.config.ts
 */
export interface PageBindingConfig {
  /**
   * Enable/disable the page
   */
  enabled?: boolean;

  /**
   * Access requirements override
   */
  access?: AccessRequirement;

  /**
   * Default variant override
   */
  defaultVariant?: string;

  /**
   * Variant configuration overrides
   */
  variants?: Record<string, Partial<PageVariant>>;

  /**
   * Capability configuration overrides
   */
  capabilities?: Record<string, Partial<PageCapabilityEntry>>;

  /**
   * Page settings overrides
   */
  settings?: Record<string, unknown>;
}
