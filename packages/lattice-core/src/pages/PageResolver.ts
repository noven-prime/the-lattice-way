/**
 * Page Resolver
 *
 * Resolves pages with layered access control, variant selection,
 * and viewer configuration merging.
 *
 * Resolution flow:
 * 1. Check page-level access (if defined)
 * 2. Determine variant (rollout rules → A/B test → default)
 * 3. Resolve composition for variant
 * 4. For each capability: resolve independently per its own config
 * 5. Merge viewer/props with precedence (page > capability mount > capability default)
 * 6. Return effective composition (excluding inaccessible/disabled capabilities)
 */

import type { AccessEngine } from '../access/AccessEngine.js';
import type { AccessContext, AccessRequirement } from '../access/types.js';
import type { CapabilityManifest } from '../mount/types.js';
import type { PageRegistry } from './PageRegistry.js';
import type {
  PageDefinition,
  PageComposition,
  PageCapabilityEntry,
  PageVariant,
  PageRolloutRule,
  PageABTestConfig,
  AttributeCondition,
  PageResolutionContext,
  PageResolutionResult,
  ResolvedPage,
  ResolvedCapabilityEntry,
  FeatureState,
} from './types.js';

/**
 * Configuration for PageResolver
 */
export interface PageResolverConfig {
  /**
   * Page registry
   */
  pageRegistry: PageRegistry;

  /**
   * Access engine for permission checks
   */
  accessEngine: AccessEngine;

  /**
   * Function to get capability manifest by ID
   */
  getCapabilityManifest: (id: string) => CapabilityManifest | undefined;

  /**
   * Function to check if capability is enabled
   */
  isCapabilityEnabled?: (id: string, context: AccessContext) => boolean;

  /**
   * Enable resolution caching
   * @default true
   */
  cacheEnabled?: boolean;

  /**
   * Cache TTL in milliseconds
   * @default 60000 (1 minute)
   */
  cacheTTL?: number;

  /**
   * Warn on version mismatch instead of failing
   * @default true
   */
  warnOnVersionMismatch?: boolean;

  /**
   * Fallback to partial resolution on capability access denial
   * @default true
   */
  allowPartialResolution?: boolean;
}

/**
 * Cache entry for resolved pages
 */
interface CacheEntry {
  result: PageResolutionResult;
  expiresAt: number;
}

/**
 * Page Resolver
 *
 * Resolves pages with layered access control and variant selection.
 */
export class PageResolver {
  private readonly pageRegistry: PageRegistry;
  private readonly accessEngine: AccessEngine;
  private readonly getCapabilityManifest: (id: string) => CapabilityManifest | undefined;
  private readonly isCapabilityEnabled: (id: string, context: AccessContext) => boolean;
  private readonly cacheEnabled: boolean;
  private readonly cacheTTL: number;
  private readonly warnOnVersionMismatch: boolean;
  private readonly allowPartialResolution: boolean;
  private readonly cache: Map<string, CacheEntry> = new Map();

  constructor(config: PageResolverConfig) {
    this.pageRegistry = config.pageRegistry;
    this.accessEngine = config.accessEngine;
    this.getCapabilityManifest = config.getCapabilityManifest;
    this.isCapabilityEnabled = config.isCapabilityEnabled ?? (() => true);
    this.cacheEnabled = config.cacheEnabled ?? true;
    this.cacheTTL = config.cacheTTL ?? 60000;
    this.warnOnVersionMismatch = config.warnOnVersionMismatch ?? true;
    this.allowPartialResolution = config.allowPartialResolution ?? true;

    // Clear cache when pages change
    this.pageRegistry.subscribe(() => {
      this.clearCache();
    });
  }

  /**
   * Resolve a page by ID.
   *
   * @param pageId - The page ID to resolve
   * @param context - Resolution context with mount point and access context
   * @returns Resolution result
   */
  resolvePage(
    pageId: string,
    context: PageResolutionContext
  ): PageResolutionResult {
    const definition = this.pageRegistry.get(pageId);
    if (!definition) {
      return {
        success: false,
        error: `Page "${pageId}" not found`,
      };
    }

    return this.resolveDefinition(definition, context);
  }

  /**
   * Resolve a page by route.
   *
   * @param route - The route path to resolve
   * @param context - Resolution context
   * @returns Resolution result
   */
  resolvePageByRoute(
    route: string,
    context: PageResolutionContext
  ): PageResolutionResult {
    const definition = this.pageRegistry.getByRoute(route);
    if (!definition) {
      return {
        success: false,
        error: `No page found for route "${route}"`,
      };
    }

    return this.resolveDefinition(definition, context);
  }

  /**
   * Resolve a page definition.
   */
  private resolveDefinition(
    definition: PageDefinition,
    context: PageResolutionContext
  ): PageResolutionResult {
    // Check cache
    if (this.cacheEnabled && !context.skipCache) {
      const cached = this.getCached(definition.id, context);
      if (cached) {
        return cached;
      }
    }

    // Step 1: Check page-level access
    if (definition.access) {
      const accessResult = this.accessEngine.checkAccess(
        context.accessContext,
        definition.access
      );
      if (!accessResult.allowed) {
        const result: PageResolutionResult = {
          success: false,
          accessDenied: true,
          error: `Access denied to page "${definition.id}"`,
          page: {
            pageId: definition.id,
            variant: '',
            accessible: false,
            accessDenied: {
              reason: 'page_access',
              details: accessResult.reason,
            },
            composition: [],
          },
        };
        return result;
      }
    }

    // Step 2: Select variant
    const variantId = this.selectVariant(definition, context);
    const variant = variantId ? definition.variants?.[variantId] : undefined;

    // Step 3: Get effective composition
    const composition = this.getEffectiveComposition(definition, variant);

    // Step 4: Resolve capabilities with layered access
    const { capabilities, warnings, hasAccessibleCapability } =
      this.resolveCapabilities(composition, context);

    // Check if page should render
    if (!hasAccessibleCapability && !this.allowPartialResolution) {
      const result: PageResolutionResult = {
        success: false,
        error: `No accessible capabilities for page "${definition.id}"`,
        page: {
          pageId: definition.id,
          variant: variantId || '',
          accessible: false,
          accessDenied: {
            reason: 'no_accessible_capabilities',
          },
          composition: capabilities,
        },
      };
      return result;
    }

    // Step 5: Resolve settings
    const settings = this.resolveSettings(definition, variant);

    // Build result
    const resolvedPage: ResolvedPage = {
      pageId: definition.id,
      variant: variantId || '',
      accessible: true,
      composition: capabilities,
      metadata: definition.metadata,
      settings,
    };

    const result: PageResolutionResult = {
      success: true,
      page: resolvedPage,
    };

    // Cache result
    if (this.cacheEnabled) {
      this.setCached(definition.id, context, result);
    }

    return result;
  }

  /**
   * Select variant based on rollout rules, A/B test, or default.
   *
   * Priority:
   * 1. Force variant from context
   * 2. Rollout rules (explicit scope/user/tenant match)
   * 3. A/B test distribution (if eligible)
   * 4. Default variant
   */
  private selectVariant(
    definition: PageDefinition,
    context: PageResolutionContext
  ): string | undefined {
    // Force variant takes precedence
    if (context.forceVariant) {
      if (definition.variants?.[context.forceVariant]) {
        return context.forceVariant;
      }
      // Fall through if forced variant doesn't exist
    }

    const deployment = definition.deployment;
    if (!deployment || !definition.variants) {
      return undefined;
    }

    // Check rollout rules
    if (deployment.rollout) {
      for (const [variantId, rule] of Object.entries(deployment.rollout)) {
        if (this.matchesRolloutRule(rule, context.accessContext)) {
          return variantId;
        }
      }
    }

    // Check A/B test
    if (deployment.abTest?.enabled) {
      const abVariant = this.selectABTestVariant(
        deployment.abTest,
        definition.id,
        context.accessContext
      );
      if (abVariant) {
        return abVariant;
      }
    }

    // Fall back to default variant
    return deployment.defaultVariant;
  }

  /**
   * Check if a rollout rule matches the current context.
   */
  private matchesRolloutRule(
    rule: PageRolloutRule,
    context: AccessContext
  ): boolean {
    // Check scopes
    if (rule.scopes && rule.scopes.length > 0) {
      if (!rule.scopes.includes(context.userScope)) {
        return false;
      }
    }

    // Check user IDs
    const userId = this.getAttributeValue(context, 'user.id') as string | undefined;
    if (rule.userIds && rule.userIds.length > 0) {
      if (!userId || !rule.userIds.includes(userId)) {
        return false;
      }
    }

    // Check tenant IDs
    const tenantId = this.getAttributeValue(context, 'tenant.id') as string | undefined;
    if (rule.tenantIds && rule.tenantIds.length > 0) {
      if (!tenantId || !rule.tenantIds.includes(tenantId)) {
        return false;
      }
    }

    // Check conditions
    if (rule.conditions && rule.conditions.length > 0) {
      for (const condition of rule.conditions) {
        if (!this.evaluateCondition(condition, context)) {
          return false;
        }
      }
    }

    // All checks passed - return true only if at least one rule was specified
    const hasRules =
      (rule.scopes !== undefined && rule.scopes.length > 0) ||
      (rule.userIds !== undefined && rule.userIds.length > 0) ||
      (rule.tenantIds !== undefined && rule.tenantIds.length > 0) ||
      (rule.conditions !== undefined && rule.conditions.length > 0);

    return hasRules;
  }

  /**
   * Select a variant from A/B test based on distribution.
   */
  private selectABTestVariant(
    abTest: PageABTestConfig,
    pageId: string,
    context: AccessContext
  ): string | undefined {
    // Check eligibility conditions
    if (abTest.conditions && abTest.conditions.length > 0) {
      for (const condition of abTest.conditions) {
        if (!this.evaluateCondition(condition, context)) {
          return undefined;
        }
      }
    }

    // Deterministic variant selection based on user ID
    const userId = this.getAttributeValue(context, 'user.id') as string | undefined;
    if (!userId) {
      return undefined;
    }

    const hash = this.hashString(userId + pageId);
    const percentage = hash % 100;

    let cumulative = 0;
    for (const variantId of abTest.variants) {
      const allocation = abTest.distribution[variantId] || 0;
      cumulative += allocation;
      if (percentage < cumulative) {
        return variantId;
      }
    }

    return undefined;
  }

  /**
   * Get effective composition with variant overrides applied.
   */
  private getEffectiveComposition(
    definition: PageDefinition,
    variant?: PageVariant
  ): PageComposition {
    const baseComposition = definition.composition;

    if (!variant) {
      return baseComposition;
    }

    // Start with base composition
    let capabilities = [...baseComposition.capabilities];
    let settings = { ...baseComposition.settings };

    // Apply variant composition override if present
    if (variant.composition) {
      if (variant.composition.capabilities) {
        capabilities = variant.composition.capabilities;
      }
      if (variant.composition.settings) {
        settings = { ...settings, ...variant.composition.settings };
      }
    }

    // Apply capability overrides
    if (variant.capabilityOverrides) {
      capabilities = capabilities.map((cap) => {
        const override = variant.capabilityOverrides?.[cap.id];
        if (override) {
          return {
            ...cap,
            ...override,
            props: { ...cap.props, ...override.props },
            features: { ...cap.features, ...override.features },
            settings: { ...cap.settings, ...override.settings },
          };
        }
        return cap;
      });
    }

    return { capabilities, settings };
  }

  /**
   * Resolve capabilities with layered access control.
   */
  private resolveCapabilities(
    composition: PageComposition,
    context: PageResolutionContext
  ): {
    capabilities: ResolvedCapabilityEntry[];
    warnings: string[];
    hasAccessibleCapability: boolean;
  } {
    const capabilities: ResolvedCapabilityEntry[] = [];
    const warnings: string[] = [];
    let hasAccessibleCapability = false;

    // Sort by priority (higher first)
    const sortedEntries = [...composition.capabilities].sort(
      (a, b) => (b.priority ?? 0) - (a.priority ?? 0)
    );

    for (const entry of sortedEntries) {
      const resolved = this.resolveCapabilityEntry(entry, context);
      capabilities.push(resolved);

      if (resolved.warnings) {
        warnings.push(...resolved.warnings);
      }

      if (resolved.accessible && resolved.enabled) {
        hasAccessibleCapability = true;
      }
    }

    return { capabilities, warnings, hasAccessibleCapability };
  }

  /**
   * Resolve a single capability entry.
   */
  private resolveCapabilityEntry(
    entry: PageCapabilityEntry,
    context: PageResolutionContext
  ): ResolvedCapabilityEntry {
    const warnings: string[] = [];

    // Get capability manifest
    const manifest = this.getCapabilityManifest(entry.id);
    if (!manifest) {
      return {
        capabilityId: entry.id,
        viewer: entry.viewer || 'default',
        region: entry.region,
        props: entry.props,
        accessible: false,
        enabled: false,
        features: {},
        warnings: [`Capability "${entry.id}" not found`],
      };
    }

    // Check version compatibility
    const versionMatch = this.checkVersionCompatibility(
      manifest.version,
      entry.version
    );
    if (versionMatch === 'mismatch') {
      const msg = `Version mismatch for "${entry.id}": required ${entry.version}, got ${manifest.version}`;
      if (this.warnOnVersionMismatch) {
        warnings.push(msg);
      } else {
        return {
          capabilityId: entry.id,
          viewer: entry.viewer || 'default',
          region: entry.region,
          props: entry.props,
          accessible: false,
          enabled: false,
          features: {},
          versionMatch,
          warnings: [msg],
        };
      }
    }

    // Check if capability is enabled
    const enabled = this.isCapabilityEnabled(entry.id, context.accessContext);
    if (!enabled) {
      return {
        capabilityId: entry.id,
        viewer: entry.viewer || 'default',
        region: entry.region,
        props: entry.props,
        accessible: true,
        enabled: false,
        features: {},
        versionMatch,
        warnings,
      };
    }

    // Check capability access (layered - page entry override or capability default)
    const accessReq = entry.access ?? manifest.access;
    if (accessReq) {
      const accessResult = this.accessEngine.checkAccess(
        context.accessContext,
        accessReq
      );
      if (!accessResult.allowed) {
        return {
          capabilityId: entry.id,
          viewer: entry.viewer || 'default',
          region: entry.region,
          props: entry.props,
          accessible: false,
          enabled: true,
          features: {},
          versionMatch,
          warnings,
        };
      }
    }

    // Resolve features
    const features = this.resolveFeatures(manifest, entry, context);

    return {
      capabilityId: entry.id,
      viewer: entry.viewer || 'default',
      region: entry.region,
      props: entry.props,
      accessible: true,
      enabled: true,
      features,
      versionMatch,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  /**
   * Resolve features with page-level overrides.
   */
  private resolveFeatures(
    manifest: CapabilityManifest,
    entry: PageCapabilityEntry,
    context: PageResolutionContext
  ): Record<string, FeatureState> {
    const features: Record<string, FeatureState> = {};

    if (!manifest.features) {
      return features;
    }

    for (const feature of manifest.features) {
      // Check page-level feature override
      const pageOverride = entry.features?.[feature.id];
      if (pageOverride === false) {
        features[feature.id] = { enabled: false, accessible: false };
        continue;
      }

      // Check feature enabled state (manifest default or page override)
      const enabled = pageOverride === true || feature.enabled !== false;

      // Check feature access
      let accessible = true;
      if (feature.access) {
        const accessResult = this.accessEngine.checkAccess(
          context.accessContext,
          feature.access
        );
        accessible = accessResult.allowed;
      }

      features[feature.id] = { enabled, accessible };
    }

    return features;
  }

  /**
   * Resolve settings with variant overrides.
   */
  private resolveSettings(
    definition: PageDefinition,
    variant?: PageVariant
  ): Record<string, unknown> | undefined {
    const baseSettings = definition.composition.settings;

    if (!baseSettings && !variant?.composition?.settings) {
      return undefined;
    }

    return {
      ...baseSettings,
      ...variant?.composition?.settings,
    };
  }

  /**
   * Check version compatibility using simple semver comparison.
   */
  private checkVersionCompatibility(
    actual: string,
    required?: string
  ): 'exact' | 'compatible' | 'mismatch' | 'unknown' {
    if (!required) return 'unknown';

    try {
      // Exact match
      if (actual === required) return 'exact';

      // Simple semver compatibility check
      // For ranges like ^1.0.0 or ~1.0.0, we do a basic check
      const cleanRequired = required.replace(/^[\^~]/, '');

      const [actualMajor, actualMinor] = actual.split('.').map(Number);
      const [reqMajor, reqMinor] = cleanRequired.split('.').map(Number);

      if (required.startsWith('^')) {
        // Caret: compatible if same major version
        return actualMajor === reqMajor ? 'compatible' : 'mismatch';
      } else if (required.startsWith('~')) {
        // Tilde: compatible if same major.minor
        return actualMajor === reqMajor && actualMinor === reqMinor
          ? 'compatible'
          : 'mismatch';
      } else {
        // Exact version required
        return actual === required ? 'exact' : 'mismatch';
      }
    } catch {
      return 'unknown';
    }
  }

  /**
   * Evaluate an attribute condition.
   */
  private evaluateCondition(
    condition: AttributeCondition,
    context: AccessContext
  ): boolean {
    const actual = this.getAttributeValue(context, condition.attribute);
    const expected = condition.value;

    switch (condition.operator) {
      case 'equals':
        return actual === expected;
      case 'not_equals':
        return actual !== expected;
      case 'in':
        return Array.isArray(expected) && expected.includes(actual);
      case 'not_in':
        return Array.isArray(expected) && !expected.includes(actual);
      case 'contains':
        if (typeof actual === 'string') {
          return actual.includes(String(expected));
        }
        if (Array.isArray(actual)) {
          return actual.includes(expected);
        }
        return false;
      case 'matches':
        try {
          return new RegExp(String(expected)).test(String(actual));
        } catch {
          return false;
        }
      case 'gt':
        return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
      case 'lt':
        return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
      case 'gte':
        return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
      case 'lte':
        return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
      default:
        return false;
    }
  }

  /**
   * Get attribute value from context using dot notation.
   */
  private getAttributeValue(context: AccessContext, path: string): unknown {
    const parts = path.split('.');
    const [category, ...rest] = parts;

    let current: unknown = context.attributes[category as keyof typeof context.attributes];
    for (const part of rest) {
      if (current === null || current === undefined) return undefined;
      if (typeof current !== 'object') return undefined;
      current = (current as Record<string, unknown>)[part];
    }

    return current;
  }

  /**
   * Simple hash function for deterministic variant selection.
   */
  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return Math.abs(hash);
  }

  /**
   * Generate cache key.
   */
  private getCacheKey(pageId: string, context: PageResolutionContext): string {
    const { mountPoint, accessContext, forceVariant } = context;
    return `${pageId}:${mountPoint.surfaceId}:${mountPoint.experienceId}:${accessContext.userScope}:${forceVariant ?? ''}`;
  }

  /**
   * Get cached result.
   */
  private getCached(
    pageId: string,
    context: PageResolutionContext
  ): PageResolutionResult | undefined {
    const key = this.getCacheKey(pageId, context);
    const entry = this.cache.get(key);

    if (entry && entry.expiresAt > Date.now()) {
      return entry.result;
    }

    this.cache.delete(key);
    return undefined;
  }

  /**
   * Set cached result.
   */
  private setCached(
    pageId: string,
    context: PageResolutionContext,
    result: PageResolutionResult
  ): void {
    const key = this.getCacheKey(pageId, context);
    this.cache.set(key, {
      result,
      expiresAt: Date.now() + this.cacheTTL,
    });
  }

  /**
   * Clear the resolution cache.
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Get cache statistics.
   */
  getCacheStats(): { size: number; enabled: boolean; ttl: number } {
    return {
      size: this.cache.size,
      enabled: this.cacheEnabled,
      ttl: this.cacheTTL,
    };
  }
}
