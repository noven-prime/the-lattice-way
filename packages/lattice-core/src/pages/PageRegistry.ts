/**
 * Page Registry
 *
 * Manages page definitions and provides registration/lookup services.
 * Follows the same patterns as MountResolver for consistency.
 */

import type {
  PageDefinition,
  PageVariant,
  PageChangeEvent,
  PageChangeCallback,
} from './types.js';

/**
 * Configuration for PageRegistry
 */
export interface PageRegistryConfig {
  /**
   * Enable strict mode (fail on duplicate registration)
   * @default true
   */
  strictMode?: boolean;

  /**
   * Validate page definitions on registration
   * @default true
   */
  validateOnRegister?: boolean;
}

/**
 * Unsubscribe function returned by subscribe()
 */
export type Unsubscribe = () => void;

/**
 * Page Registry
 *
 * Central registry for page definitions with event subscription support.
 */
export class PageRegistry {
  private readonly pages: Map<string, PageDefinition> = new Map();
  private readonly pagesByRoute: Map<string, string> = new Map();
  private readonly subscribers: Set<PageChangeCallback> = new Set();
  private readonly config: Required<PageRegistryConfig>;

  constructor(config: PageRegistryConfig = {}) {
    this.config = {
      strictMode: config.strictMode ?? true,
      validateOnRegister: config.validateOnRegister ?? true,
    };
  }

  /**
   * Register a page definition.
   *
   * @param definition - The page definition to register
   * @throws Error if page is already registered in strict mode
   */
  register(definition: PageDefinition): void {
    if (this.config.validateOnRegister) {
      this.validateDefinition(definition);
    }

    if (this.pages.has(definition.id)) {
      if (this.config.strictMode) {
        throw new Error(`Page "${definition.id}" is already registered`);
      }
      // Update existing
      this.pages.set(definition.id, definition);
      if (definition.route) {
        this.pagesByRoute.set(definition.route, definition.id);
      }
      this.notify({ type: 'updated', pageId: definition.id });
      return;
    }

    this.pages.set(definition.id, definition);
    if (definition.route) {
      this.pagesByRoute.set(definition.route, definition.id);
    }

    this.notify({ type: 'registered', pageId: definition.id });
  }

  /**
   * Register multiple page definitions.
   *
   * @param definitions - Array of page definitions to register
   */
  registerAll(definitions: PageDefinition[]): void {
    for (const definition of definitions) {
      this.register(definition);
    }
  }

  /**
   * Unregister a page.
   *
   * @param pageId - The page ID to unregister
   * @returns true if page was unregistered, false if not found
   */
  unregister(pageId: string): boolean {
    const definition = this.pages.get(pageId);
    if (!definition) return false;

    this.pages.delete(pageId);
    if (definition.route) {
      this.pagesByRoute.delete(definition.route);
    }

    this.notify({ type: 'unregistered', pageId });
    return true;
  }

  /**
   * Get a page definition by ID.
   *
   * @param pageId - The page ID to look up
   * @returns The page definition or undefined if not found
   */
  get(pageId: string): PageDefinition | undefined {
    return this.pages.get(pageId);
  }

  /**
   * Get a page definition by route.
   *
   * @param route - The route path to look up
   * @returns The page definition or undefined if not found
   */
  getByRoute(route: string): PageDefinition | undefined {
    const pageId = this.pagesByRoute.get(route);
    return pageId ? this.pages.get(pageId) : undefined;
  }

  /**
   * Check if a page is registered.
   *
   * @param pageId - The page ID to check
   * @returns true if page is registered
   */
  has(pageId: string): boolean {
    return this.pages.has(pageId);
  }

  /**
   * Get all registered pages.
   *
   * @returns Array of all page definitions
   */
  getAll(): PageDefinition[] {
    return Array.from(this.pages.values());
  }

  /**
   * Get all page IDs.
   *
   * @returns Array of all page IDs
   */
  getIds(): string[] {
    return Array.from(this.pages.keys());
  }

  /**
   * Get total number of registered pages.
   *
   * @returns Count of registered pages
   */
  get size(): number {
    return this.pages.size;
  }

  /**
   * Get pages filtered by a predicate.
   *
   * @param predicate - Filter function
   * @returns Array of matching page definitions
   */
  filter(predicate: (page: PageDefinition) => boolean): PageDefinition[] {
    return this.getAll().filter(predicate);
  }

  /**
   * Update a variant for a page.
   *
   * @param pageId - The page ID
   * @param variantId - The variant ID
   * @param variant - The variant configuration
   * @throws Error if page not found
   */
  updateVariant(pageId: string, variantId: string, variant: PageVariant): void {
    const definition = this.pages.get(pageId);
    if (!definition) {
      throw new Error(`Page "${pageId}" not found`);
    }

    const variants = { ...definition.variants };
    variants[variantId] = variant;

    this.pages.set(pageId, { ...definition, variants });
    this.notify({ type: 'variant_changed', pageId, variantId });
  }

  /**
   * Remove a variant from a page.
   *
   * @param pageId - The page ID
   * @param variantId - The variant ID to remove
   * @returns true if variant was removed
   */
  removeVariant(pageId: string, variantId: string): boolean {
    const definition = this.pages.get(pageId);
    if (!definition || !definition.variants?.[variantId]) {
      return false;
    }

    const variants = { ...definition.variants };
    delete variants[variantId];

    this.pages.set(pageId, { ...definition, variants });
    this.notify({ type: 'variant_changed', pageId, variantId });
    return true;
  }

  /**
   * Subscribe to page changes.
   *
   * @param callback - Function to call on page changes
   * @returns Unsubscribe function
   */
  subscribe(callback: PageChangeCallback): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  /**
   * Clear all registered pages.
   */
  clear(): void {
    const pageIds = this.getIds();
    this.pages.clear();
    this.pagesByRoute.clear();

    for (const pageId of pageIds) {
      this.notify({ type: 'unregistered', pageId });
    }
  }

  /**
   * Validate a page definition.
   *
   * @param definition - The page definition to validate
   * @throws Error if validation fails
   */
  private validateDefinition(definition: PageDefinition): void {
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
      if (!entry.id) {
        throw new Error('Capability entry requires id');
      }
    }

    // Validate variants
    if (definition.variants) {
      this.validateVariants(definition);
    }

    // Validate deployment config
    if (definition.deployment?.abTest) {
      this.validateABTest(definition.deployment.abTest, definition.variants);
    }
  }

  /**
   * Validate variant configuration.
   */
  private validateVariants(definition: PageDefinition): void {
    const variantIds = Object.keys(definition.variants || {});

    // Validate default variant exists if specified
    if (
      definition.deployment?.defaultVariant &&
      !variantIds.includes(definition.deployment.defaultVariant)
    ) {
      throw new Error(
        `Default variant "${definition.deployment.defaultVariant}" not found in variants`
      );
    }
  }

  /**
   * Validate A/B test configuration.
   */
  private validateABTest(
    abTest: NonNullable<PageDefinition['deployment']>['abTest'],
    variants?: PageDefinition['variants']
  ): void {
    if (!abTest) return;

    // Validate all A/B test variants exist
    for (const variantId of abTest.variants) {
      if (!variants?.[variantId]) {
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
          `Distribution variant "${variantId}" not in A/B test variants`
        );
      }
    }
  }

  /**
   * Notify subscribers of a change.
   */
  private notify(event: PageChangeEvent): void {
    for (const callback of this.subscribers) {
      try {
        callback(event);
      } catch (error) {
        console.error('Error in page change subscriber:', error);
      }
    }
  }
}
