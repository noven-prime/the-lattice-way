/**
 * definePage
 *
 * Type-safe page definition helper with validation.
 */

import type { AccessRequirement } from '../access/types.js';
import type {
  PageDefinition,
  PageComposition,
  PageCapabilityEntry,
  PageVariant,
  PageDeployment,
  PageABTestConfig,
} from './types.js';

/**
 * Define a page with full type safety.
 *
 * @example
 * ```typescript
 * export const dashboardPage = definePage({
 *   id: '@myorg/app/dashboard',
 *   name: 'Dashboard',
 *   version: '1.0.0',
 *   route: '/dashboard',
 *   composition: {
 *     capabilities: [
 *       { id: '@myorg/analytics', viewer: 'dashboard', region: 'main' },
 *       { id: '@myorg/notifications', viewer: 'compact', region: 'sidebar' },
 *     ],
 *     settings: {
 *       theme: 'dark',
 *       refreshInterval: 30000,
 *     },
 *   },
 *   access: {
 *     scopes: ['user', 'admin'],
 *   },
 * });
 * ```
 */
export function definePage<T extends PageDefinition>(definition: T): T {
  validatePageDefinition(definition);
  return definition;
}

/**
 * Validate a page definition.
 *
 * @param definition - The page definition to validate
 * @throws Error if validation fails
 */
function validatePageDefinition(definition: PageDefinition): void {
  // Required fields
  if (!definition.id) {
    throw new Error('Page definition requires id');
  }
  if (!definition.name) {
    throw new Error('Page definition requires name');
  }
  if (!definition.version) {
    throw new Error('Page definition requires version');
  }
  if (!definition.composition) {
    throw new Error('Page definition requires composition');
  }
  if (
    !definition.composition.capabilities ||
    definition.composition.capabilities.length === 0
  ) {
    throw new Error('Page composition requires at least one capability');
  }

  // Validate capability entries
  for (const entry of definition.composition.capabilities) {
    validateCapabilityEntry(entry);
  }

  // Validate variants
  if (definition.variants) {
    validateVariants(definition.variants, definition.composition);
  }

  // Validate deployment
  if (definition.deployment) {
    validateDeployment(definition.deployment, definition.variants);
  }
}

/**
 * Validate a capability entry.
 */
function validateCapabilityEntry(entry: PageCapabilityEntry): void {
  if (!entry.id) {
    throw new Error('Capability entry requires id');
  }

  // Validate version is semver-like if provided
  if (entry.version) {
    const versionPattern = /^[\^~]?\d+\.\d+\.\d+/;
    if (!versionPattern.test(entry.version)) {
      throw new Error(
        `Invalid version format for capability "${entry.id}": ${entry.version}`
      );
    }
  }
}

/**
 * Validate variants configuration.
 */
function validateVariants(
  variants: Record<string, PageVariant>,
  baseComposition: PageComposition
): void {
  for (const [variantId, variant] of Object.entries(variants)) {
    // Validate capability overrides reference existing capabilities
    if (variant.capabilityOverrides) {
      const baseCapIds = baseComposition.capabilities.map((c) => c.id);
      for (const capId of Object.keys(variant.capabilityOverrides)) {
        if (!baseCapIds.includes(capId)) {
          throw new Error(
            `Variant "${variantId}" references unknown capability "${capId}"`
          );
        }
      }
    }
  }
}

/**
 * Validate deployment configuration.
 */
function validateDeployment(
  deployment: PageDeployment,
  variants?: Record<string, PageVariant>
): void {
  const variantIds = variants ? Object.keys(variants) : [];

  // Validate default variant exists
  if (deployment.defaultVariant && !variantIds.includes(deployment.defaultVariant)) {
    throw new Error(
      `Default variant "${deployment.defaultVariant}" not found in variants`
    );
  }

  // Validate A/B test
  if (deployment.abTest) {
    validateABTest(deployment.abTest, variantIds);
  }

  // Validate rollout rules
  if (deployment.rollout) {
    for (const variantId of Object.keys(deployment.rollout)) {
      if (!variantIds.includes(variantId)) {
        throw new Error(
          `Rollout variant "${variantId}" not found in variants`
        );
      }
    }
  }
}

/**
 * Validate A/B test configuration.
 */
function validateABTest(
  abTest: PageABTestConfig,
  variantIds: string[]
): void {
  // Validate all test variants exist
  for (const variantId of abTest.variants) {
    if (!variantIds.includes(variantId)) {
      throw new Error(
        `A/B test variant "${variantId}" not found in page variants`
      );
    }
  }

  // Validate distribution percentages
  const totalAllocation = Object.values(abTest.distribution).reduce(
    (sum, pct) => sum + pct,
    0
  );
  if (totalAllocation > 100) {
    throw new Error(`A/B test distribution exceeds 100%: ${totalAllocation}%`);
  }

  // Validate all distributed variants are in the test
  for (const variantId of Object.keys(abTest.distribution)) {
    if (!abTest.variants.includes(variantId)) {
      throw new Error(
        `Distribution variant "${variantId}" not in A/B test variants list`
      );
    }
  }
}

// ============================================================================
// Builder Pattern Helpers
// ============================================================================

/**
 * Helper to create a capability entry with builder pattern.
 *
 * @example
 * ```typescript
 * const page = definePage({
 *   id: '@myorg/app/checkout',
 *   name: 'Checkout',
 *   version: '1.0.0',
 *   composition: {
 *     capabilities: [
 *       capability('@myorg/cart')
 *         .viewer('checkout')
 *         .region('main')
 *         .required()
 *         .build(),
 *       capability('@myorg/payment')
 *         .viewer('default')
 *         .region('sidebar')
 *         .priority(10)
 *         .build(),
 *     ],
 *   },
 * });
 * ```
 */
export function capability(id: string): CapabilityEntryBuilder {
  return new CapabilityEntryBuilder(id);
}

/**
 * Builder for PageCapabilityEntry
 */
export class CapabilityEntryBuilder {
  private entry: PageCapabilityEntry;

  constructor(id: string) {
    this.entry = { id };
  }

  /**
   * Set the viewer to use
   */
  viewer(v: string): this {
    this.entry.viewer = v;
    return this;
  }

  /**
   * Set the region for layout
   */
  region(r: string): this {
    this.entry.region = r;
    return this;
  }

  /**
   * Set props to pass to the viewer
   */
  props(p: Record<string, unknown>): this {
    this.entry.props = p;
    return this;
  }

  /**
   * Mark capability as optional (page renders without it if unavailable)
   */
  optional(o: boolean = true): this {
    this.entry.optional = o;
    return this;
  }

  /**
   * Mark capability as required (page fails if unavailable)
   */
  required(): this {
    this.entry.optional = false;
    return this;
  }

  /**
   * Set required version
   */
  version(v: string): this {
    this.entry.version = v;
    return this;
  }

  /**
   * Set instance alias (for multiple mounts of same capability)
   */
  alias(a: string): this {
    this.entry.alias = a;
    return this;
  }

  /**
   * Set access requirements
   */
  access(a: AccessRequirement): this {
    this.entry.access = a;
    return this;
  }

  /**
   * Set feature overrides
   */
  features(f: Record<string, boolean>): this {
    this.entry.features = f;
    return this;
  }

  /**
   * Set settings overrides
   */
  settings(s: Record<string, unknown>): this {
    this.entry.settings = s;
    return this;
  }

  /**
   * Set priority for ordering
   */
  priority(p: number): this {
    this.entry.priority = p;
    return this;
  }

  /**
   * Build the capability entry
   */
  build(): PageCapabilityEntry {
    return { ...this.entry };
  }
}

// ============================================================================
// Composition Builder Helpers
// ============================================================================

/**
 * Helper to create a page composition.
 *
 * @example
 * ```typescript
 * const page = definePage({
 *   id: '@myorg/app/dashboard',
 *   name: 'Dashboard',
 *   version: '1.0.0',
 *   composition: composition()
 *     .capability('@myorg/analytics', { viewer: 'dashboard', region: 'main' })
 *     .capability('@myorg/notifications', { viewer: 'compact', region: 'sidebar' })
 *     .settings({ theme: 'dark' })
 *     .build(),
 * });
 * ```
 */
export function composition(): CompositionBuilder {
  return new CompositionBuilder();
}

/**
 * Builder for PageComposition
 */
export class CompositionBuilder {
  private comp: PageComposition = { capabilities: [] };

  /**
   * Add a capability to the composition
   */
  capability(
    id: string,
    config?: Partial<Omit<PageCapabilityEntry, 'id'>>
  ): this {
    this.comp.capabilities.push({ id, ...config });
    return this;
  }

  /**
   * Add a capability using a builder
   */
  addCapability(entry: PageCapabilityEntry): this {
    this.comp.capabilities.push(entry);
    return this;
  }

  /**
   * Set page-level settings
   */
  settings(s: Record<string, unknown>): this {
    this.comp.settings = s;
    return this;
  }

  /**
   * Build the composition
   */
  build(): PageComposition {
    return { ...this.comp };
  }
}

// ============================================================================
// Variant Builder Helpers
// ============================================================================

/**
 * Helper to create a page variant.
 *
 * @example
 * ```typescript
 * const page = definePage({
 *   id: '@myorg/app/checkout',
 *   name: 'Checkout',
 *   version: '1.0.0',
 *   composition: { ... },
 *   variants: {
 *     beta: variant()
 *       .description('Beta checkout experience')
 *       .overrideCapability('@myorg/payment', { viewer: 'new-ui' })
 *       .settings({ showNewFeatures: true })
 *       .build(),
 *   },
 * });
 * ```
 */
export function variant(): VariantBuilder {
  return new VariantBuilder();
}

/**
 * Builder for PageVariant
 */
export class VariantBuilder {
  private v: PageVariant = {};

  /**
   * Set variant description
   */
  description(d: string): this {
    this.v.description = d;
    return this;
  }

  /**
   * Override a capability in this variant
   */
  overrideCapability(
    capabilityId: string,
    override: Partial<PageCapabilityEntry>
  ): this {
    this.v.capabilityOverrides = {
      ...this.v.capabilityOverrides,
      [capabilityId]: override,
    };
    return this;
  }

  /**
   * Set variant-specific settings
   */
  settings(s: Record<string, unknown>): this {
    this.v.composition = {
      ...this.v.composition,
      settings: s,
    };
    return this;
  }

  /**
   * Replace the entire composition for this variant
   */
  composition(c: Partial<PageComposition>): this {
    this.v.composition = c;
    return this;
  }

  /**
   * Build the variant
   */
  build(): PageVariant {
    return { ...this.v };
  }
}
