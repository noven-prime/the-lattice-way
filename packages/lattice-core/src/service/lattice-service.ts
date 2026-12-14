/**
 * Lattice Service
 *
 * Base class for all capability services.
 * Provides access to data, events, settings, and lifecycle management.
 */

import type {
  LatticeCapabilityDefinition,
  ExecutionContext,
  ScopeContext,
  CapabilityState,
  EventSubscription,
  RequestHandler,
  RequestOptions,
  Unsubscribe,
  ToolDefinition,
  FeatureAvailability,
  ResolvedSetting,
} from '../types/index.js';
import type { HandlerMap, HandlerFunction } from '../registry/handler-resolver.js';
import type { DataContext } from '../data/data-context.js';
import type { LockManager } from '../locks/index.js';
import type { GateRegistry } from '../gates/index.js';
import type { ConnectionManager } from '../connections/index.js';
import type { ScheduleRunner } from '../schedules/index.js';
import type { LlmRouter } from '@the-lattice-way/llm';
import type { SubscriptionBus } from '@the-lattice-way/subscriptions';

/**
 * Registry interface (to avoid circular dependency)
 */
export interface LatticeRegistryInterface {
  readonly locks: LockManager;
  readonly llm: LlmRouter | null;
  readonly gates: GateRegistry;
  readonly connections: ConnectionManager | null;
  readonly schedules: ScheduleRunner | null;
  readonly subscriptions: SubscriptionBus | null;
  getContext(): ExecutionContext;
  hasContext(): boolean;
  getScopeInstances(type: string): ScopeContext[];
  getSettingAsync<T = unknown>(
    capabilityId: string,
    key: string,
    scope?: ScopeContext
  ): Promise<ResolvedSetting<T>>;
  isFeatureEnabled(
    capabilityId: string,
    featureId: string,
    scope?: ScopeContext
  ): boolean;
  canAccessFeature(
    capabilityId: string,
    featureId: string,
    permissions?: string[]
  ): boolean;
  hasCapability(id: string): boolean;
  emit(event: string, payload: unknown, capability: string): void;
  onEvent(subscription: EventSubscription): Unsubscribe;
  handleRequest(
    capability: string,
    requestId: string,
    handler: RequestHandler
  ): Unsubscribe;
  request<T>(
    target: string,
    request: string,
    payload: unknown,
    sourceCapability: string,
    timeout?: number
  ): Promise<T>;
  getDataContext(capabilityId: string): DataContext;
}

/**
 * Base class for capability services
 *
 * All capability services should extend this class and implement:
 * - `definition`: The capability definition
 * - `handlers`: Handler map binding string references to methods
 * - `initialize()`: Initialization logic
 * - `cleanup()`: Cleanup logic
 *
 * @example
 * ```ts
 * class AccountingService extends LatticeService<typeof definition> {
 *   readonly definition = definition;
 *
 *   readonly handlers: HandlerMap<typeof definition> = {
 *     'syncTransactions': this.syncTransactions.bind(this),
 *     'getTransactions': this.getTransactions.bind(this),
 *   };
 *
 *   async initialize(): Promise<void> {
 *     this.setState({ status: 'ready' });
 *   }
 *
 *   async cleanup(): Promise<void> {
 *     this.setState({ status: 'disposed' });
 *   }
 * }
 * ```
 */
export abstract class LatticeService<
  TDefinition extends LatticeCapabilityDefinition = LatticeCapabilityDefinition
> {
  /**
   * The capability definition - pure data, serializable
   */
  abstract readonly definition: TDefinition;

  /**
   * Handler map binding string references to service methods
   */
  abstract readonly handlers: HandlerMap<TDefinition>;

  /**
   * Registry reference (injected during registration)
   */
  protected registry!: LatticeRegistryInterface;

  /**
   * Data context for scoped data operations
   */
  protected data!: DataContext;

  /**
   * Current service state
   */
  protected state: CapabilityState = {
    status: 'pending',
  };

  /**
   * Active event-subscription unsubscribes tracked for cleanup.
   * Named `eventUnsubscribes` so that `subscriptions` stays free for the
   * SubscriptionBus getter.
   */
  private eventUnsubscribes: Unsubscribe[] = [];

  // ─────────────────────────────────────────────────────────────
  // Lifecycle
  // ─────────────────────────────────────────────────────────────

  /**
   * Initialize the service
   * Override this to implement capability-specific initialization
   */
  abstract initialize(): Promise<void>;

  /**
   * Clean up the service
   * Override this to implement capability-specific cleanup
   */
  abstract cleanup(): Promise<void>;

  /**
   * Internal initialization - sets up registry and data context
   * @internal
   */
  _internalInit(registry: LatticeRegistryInterface): void {
    this.registry = registry;
    this.data = registry.getDataContext(this.definition.id);
  }

  /**
   * Internal state update - used by registry during lifecycle
   * @internal
   */
  _internalSetState(partial: Partial<CapabilityState>): void {
    this.setState(partial);
  }

  /**
   * Internal cleanup - cleans up subscriptions
   * @internal
   */
  async _internalCleanup(): Promise<void> {
    // Unsubscribe from all events
    for (const unsubscribe of this.eventUnsubscribes) {
      unsubscribe();
    }
    this.eventUnsubscribes = [];
  }

  // ─────────────────────────────────────────────────────────────
  // State Management
  // ─────────────────────────────────────────────────────────────

  /**
   * Update the service state
   */
  protected setState(partial: Partial<CapabilityState>): void {
    this.state = { ...this.state, ...partial };
  }

  /**
   * Get the current state
   */
  getState(): Readonly<CapabilityState> {
    return { ...this.state };
  }

  /**
   * Check if the service is ready
   */
  isReady(): boolean {
    return this.state.status === 'ready';
  }

  // ─────────────────────────────────────────────────────────────
  // Context
  // ─────────────────────────────────────────────────────────────

  /**
   * Get the current execution context
   */
  protected getContext(): ExecutionContext {
    return this.registry.getContext();
  }

  /**
   * Get the current scope
   */
  protected getScope(): ScopeContext {
    return this.registry.getContext().scope;
  }

  /**
   * Get the current user's permissions
   */
  protected getPermissions(): string[] {
    return this.registry.getContext().permissions;
  }

  /**
   * Get the current user ID
   */
  protected getUserId(): string | undefined {
    return this.registry.getContext().userId;
  }

  /**
   * Access the LockManager for mutual-exclusion primitives.
   */
  protected get locks(): LockManager {
    return this.registry.locks;
  }

  /**
   * Access the LlmRouter. Throws if the registry was constructed without an
   * `llm` config entry.
   */
  protected get llm(): LlmRouter {
    if (!this.registry.llm) {
      throw new Error(
        'LLM router is not configured on the registry. Pass `llm` in LatticeConfig.'
      );
    }
    return this.registry.llm;
  }

  /**
   * Access the ConnectionManager. Throws if the registry was constructed
   * without a `connections` config entry.
   */
  protected get connections(): ConnectionManager {
    if (!this.registry.connections) {
      throw new Error(
        'ConnectionManager is not configured on the registry. Pass `connections` in LatticeConfig.'
      );
    }
    return this.registry.connections;
  }

  /**
   * Access the SubscriptionBus. Throws if the registry was constructed
   * without a `subscriptions` config entry.
   */
  protected get subscriptions(): SubscriptionBus {
    if (!this.registry.subscriptions) {
      throw new Error(
        'SubscriptionBus is not configured on the registry. Pass `subscriptions` in LatticeConfig.'
      );
    }
    return this.registry.subscriptions;
  }

  // ─────────────────────────────────────────────────────────────
  // Settings
  // ─────────────────────────────────────────────────────────────

  /**
   * Get a setting value for this capability
   */
  async getSetting<T>(key: string): Promise<T> {
    const setting = await this.registry.getSettingAsync<T>(
      this.definition.id,
      key,
      this.getScope()
    );
    return setting.value;
  }

  /**
   * Get a feature-specific setting
   */
  async getFeatureSetting<T>(featureId: string, key: string): Promise<T> {
    const setting = await this.registry.getSettingAsync<T>(
      this.definition.id,
      `${featureId}:${key}`,
      this.getScope()
    );
    return setting.value;
  }

  // ─────────────────────────────────────────────────────────────
  // Features
  // ─────────────────────────────────────────────────────────────

  /**
   * Check if a feature exists in this capability
   */
  hasFeature(featureId: string): boolean {
    return this.definition.features.some((f) => f.id === featureId);
  }

  /**
   * Check if a feature is enabled at the current scope
   */
  isFeatureEnabled(featureId: string): boolean {
    return this.registry.isFeatureEnabled(
      this.definition.id,
      featureId,
      this.getScope()
    );
  }

  /**
   * Check if the current user can access a feature
   */
  canAccessFeature(featureId: string): boolean {
    return this.registry.canAccessFeature(
      this.definition.id,
      featureId,
      this.getPermissions()
    );
  }

  /**
   * Check if a feature is both enabled and accessible, including dependency checks
   */
  isFeatureAvailable(featureId: string): FeatureAvailability {
    const feature = this.getFeature(featureId);
    if (!feature) return { available: false, reason: 'not-found' };

    if (!this.isFeatureEnabled(featureId)) {
      return { available: false, reason: 'disabled' };
    }

    if (!this.canAccessFeature(featureId)) {
      return { available: false, reason: 'permission-denied' };
    }

    // Capability dependency check
    if (feature.requires?.capabilities) {
      for (const depId of feature.requires.capabilities) {
        if (!this.hasCapability(depId)) {
          return { available: false, reason: 'requires-capability', missing: depId };
        }
      }
    }

    // Peer feature dependency check
    if (feature.requires?.features) {
      for (const ref of feature.requires.features) {
        const [capId, featId] = ref.split(':');
        const peerAvailability = this.registry.isFeatureEnabled(capId, featId, this.getScope())
          && this.registry.canAccessFeature(capId, featId, this.getPermissions());
        if (!peerAvailability) {
          return { available: false, reason: 'requires-feature', missing: ref };
        }
      }
    }

    return { available: true };
  }

  /**
   * Get a feature definition
   */
  getFeature(featureId: string) {
    return this.definition.features.find((f) => f.id === featureId);
  }

  // ─────────────────────────────────────────────────────────────
  // Events
  // ─────────────────────────────────────────────────────────────

  /**
   * Emit a broadcast event
   */
  protected emit(event: string, payload: unknown): void {
    this.registry.emit(event, payload, this.definition.id);
  }

  /**
   * Subscribe to an event
   */
  protected onEvent(subscription: EventSubscription): Unsubscribe {
    const unsubscribe = this.registry.onEvent(subscription);
    this.eventUnsubscribes.push(unsubscribe);
    return unsubscribe;
  }

  /**
   * Register a request handler
   */
  protected handleRequest(
    requestId: string,
    handler: RequestHandler
  ): Unsubscribe {
    const unsubscribe = this.registry.handleRequest(
      this.definition.id,
      requestId,
      handler
    );
    this.eventUnsubscribes.push(unsubscribe);
    return unsubscribe;
  }

  /**
   * Send a request to another capability.
   *
   * Options must specify either `fallback` or `required: true`.
   * Outbound requests must be declared in the manifest's `events.requests` block.
   */
  protected async request<T>(
    target: string,
    request: string,
    payload: unknown,
    options: RequestOptions<T> = {}
  ): Promise<T> {
    const { fallback, required: isRequired = false, timeout } = options;

    // Dev-mode assertion: check that this request is declared in the manifest
    if (
      typeof process !== 'undefined' &&
      process.env.NODE_ENV !== 'production'
    ) {
      this.assertRequestDeclared(target, request);
    }

    // Guard: check if target capability exists
    if (!this.hasCapability(target)) {
      if (isRequired) {
        throw new Error(
          `[Lattice] Required capability "${target}" is not registered. ` +
          `Called from "${this.definition.id}" request "${request}".`
        );
      }
      if (fallback !== undefined) {
        return fallback;
      }
      throw new Error(
        `[Lattice] request() called on absent capability "${target}". ` +
        `Provide a fallback or set required: true. ` +
        `Called from "${this.definition.id}" request "${request}".`
      );
    }

    return this.registry.request<T>(
      target,
      request,
      payload,
      this.definition.id,
      timeout
    );
  }

  /**
   * Dev-mode assertion: warn if a request is not declared in the manifest
   */
  private assertRequestDeclared(target: string, requestId: string): void {
    const outboundRequests = this.definition.events?.requests?.filter(
      (r) => r.direction === 'outbound' || r.direction === 'both'
    ) ?? [];

    const declared = outboundRequests.some(
      (r) => r.id === requestId && r.target === target
    );

    if (!declared) {
      console.warn(
        `[Lattice] Undeclared outbound request: "${this.definition.id}" -> "${target}:${requestId}". ` +
        `Declare it in events.requests with direction: 'outbound' and target: '${target}'.`
      );
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Dependencies
  // ─────────────────────────────────────────────────────────────

  /**
   * Check if another capability is available
   */
  protected hasCapability(capabilityId: string): boolean {
    return this.registry.hasCapability(capabilityId);
  }

  // ─────────────────────────────────────────────────────────────
  // AI Tools
  // ─────────────────────────────────────────────────────────────

  /**
   * Get all tools defined by this capability
   */
  getTools(): ToolDefinition[] {
    const tools: ToolDefinition[] = [];

    // Capability-level tools
    if (this.definition.ai?.tools) {
      tools.push(...this.definition.ai.tools);
    }

    // Feature-level tools
    for (const feature of this.definition.features) {
      if (feature.ai?.tools) {
        tools.push(...feature.ai.tools);
      }
    }

    return tools;
  }

  /**
   * Check if AI tooling is enabled for this capability
   */
  isAiEnabled(): boolean {
    return this.definition.ai?.hasTooling ?? false;
  }

  /**
   * Get a handler function by name
   */
  getHandler(name: string): HandlerFunction | undefined {
    return (this.handlers as Record<string, HandlerFunction>)[name];
  }
}
