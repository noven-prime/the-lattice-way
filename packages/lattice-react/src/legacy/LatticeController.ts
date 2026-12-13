/**
 * Legacy Lattice Controller
 *
 * React-friendly wrapper around LatticeRegistry.
 * Provides subscription mechanism for component re-renders.
 *
 * This is a backwards-compatibility shim for applications that haven't
 * migrated to the new LatticeRuntime API.
 */

import type { LatticeRegistry } from '@the-lattice-way/core/headless';
import type { LatticeService } from '@the-lattice-way/core/headless';
import type { FeatureAvailability } from '@the-lattice-way/core';

/**
 * Execution context type
 */
export interface ExecutionContext {
  scope: { type: string; id: string };
  permissions: string[];
  userId?: string;
}

/**
 * Listener function type
 */
type Listener = () => void;

/**
 * Lattice Controller
 *
 * Wraps the LatticeRegistry for React consumption.
 * Manages subscriptions for reactive updates.
 */
export class LatticeController {
  private readonly registry: LatticeRegistry;
  private listeners: Set<Listener> = new Set();
  private currentContext: ExecutionContext | null = null;

  constructor(registry: LatticeRegistry) {
    this.registry = registry;
  }

  /**
   * Subscribe to controller updates
   *
   * @returns Unsubscribe function
   */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Notify all subscribers of a change
   */
  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Get the underlying registry
   */
  getRegistry(): LatticeRegistry {
    return this.registry;
  }

  /**
   * Get a capability service
   */
  getCapability<T extends LatticeService>(id: string): T | null {
    return this.registry.getCapabilityOrNull<T>(id);
  }

  /**
   * Check if a capability is registered
   */
  hasCapability(id: string): boolean {
    return this.registry.hasCapability(id);
  }

  /**
   * Check if a feature is available (enabled, accessible, and dependencies met)
   */
  isFeatureAvailable(capabilityId: string, featureId: string): FeatureAvailability {
    return this.registry.isFeatureAvailable(capabilityId, featureId);
  }

  /**
   * Check if a feature is enabled
   */
  isFeatureEnabled(capabilityId: string, featureId: string): boolean {
    return this.registry.isFeatureEnabled(capabilityId, featureId);
  }

  /**
   * Check if the user can access a feature
   */
  canAccessFeature(capabilityId: string, featureId: string): boolean {
    return this.registry.canAccessFeature(capabilityId, featureId);
  }

  /**
   * Get a setting value
   */
  getSetting<T>(capabilityId: string, key: string): T {
    return this.registry.getSetting<T>(capabilityId, key);
  }

  /**
   * Get a feature-specific setting
   */
  getFeatureSetting<T>(
    capabilityId: string,
    featureId: string,
    key: string
  ): T {
    return this.registry.getSetting<T>(capabilityId, `${featureId}:${key}`);
  }

  /**
   * Set the execution context
   */
  setContext(context: ExecutionContext): void {
    this.currentContext = context;
    this.registry.setContext(context);
    this.notify();
  }

  /**
   * Get the current context
   */
  getContext(): ExecutionContext | null {
    return this.currentContext;
  }

  /**
   * Check if context is set
   */
  hasContext(): boolean {
    return this.currentContext !== null;
  }

  /**
   * Clear the context
   */
  clearContext(): void {
    this.currentContext = null;
    this.registry.clearContext();
    this.notify();
  }

  /**
   * Get all capability IDs
   */
  getCapabilityIds(): string[] {
    return this.registry.getAllDefinitions().map((d) => d.id);
  }

  /**
   * Get all capabilities with their definitions
   */
  getCapabilities(): Array<{
    id: string;
    displayName: string;
    description: string;
    category?: string;
    features: Array<{
      id: string;
      displayName: string;
      available: boolean;
    }>;
  }> {
    return this.registry.getAllDefinitions().map((def) => ({
      id: def.id,
      displayName: def.displayName,
      description: def.description,
      category: def.category,
      features: def.features.map((f) => ({
        id: f.id,
        displayName: f.displayName,
        available: this.isFeatureAvailable(def.id, f.id).available,
      })),
    }));
  }

  /**
   * Get available AI tools
   */
  getAvailableTools() {
    return this.registry.getAvailableTools();
  }

  /**
   * Execute an AI tool
   */
  async executeTool<T = unknown>(
    capabilityId: string,
    toolId: string,
    params: unknown
  ): Promise<T> {
    const tools = this.registry.getAvailableTools();
    const tool = tools.find(
      (t) => t.capability === capabilityId && t.tool.id === toolId
    );

    if (!tool) {
      throw new Error(`Tool "${capabilityId}:${toolId}" not found`);
    }

    const context = this.registry.getContext();
    return tool.handler(params, {
      scopeType: context.scope.type,
      scopeId: context.scope.id,
      userId: context.userId,
      permissions: context.permissions,
    }) as Promise<T>;
  }
}
