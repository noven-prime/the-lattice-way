/**
 * Event Bus
 *
 * Provides broadcast (fire-and-forget) and request/response event patterns
 * for inter-capability communication.
 */

import type {
  CapabilityEvent,
  EventSubscription,
  EventHandler,
  EventRequest,
  RequestHandler,
  RequestContext,
  ScopeContext,
  Unsubscribe,
} from '../types/index.js';

/**
 * Default timeout for request/response operations
 */
const DEFAULT_REQUEST_TIMEOUT = 5000;

/**
 * Internal subscription record
 */
interface Subscription {
  capability: string;
  event: string;
  handler: EventHandler;
  optional: boolean;
}

/**
 * Internal request handler record
 */
interface RequestHandlerRecord {
  capability: string;
  requestId: string;
  handler: RequestHandler;
}

/**
 * Event Bus
 *
 * Handles all inter-capability event communication.
 */
export class EventBus {
  private readonly subscriptions: Subscription[] = [];
  private readonly requestHandlers: Map<string, RequestHandlerRecord> = new Map();
  private registeredCapabilities: Set<string> = new Set();

  /**
   * Register a capability with the event bus
   */
  registerCapability(capabilityId: string): void {
    this.registeredCapabilities.add(capabilityId);
  }

  /**
   * Unregister a capability from the event bus
   */
  unregisterCapability(capabilityId: string): void {
    this.registeredCapabilities.delete(capabilityId);

    // Remove all subscriptions for this capability
    const toRemove = this.subscriptions.filter(
      (s) => s.capability === capabilityId
    );
    for (const sub of toRemove) {
      const index = this.subscriptions.indexOf(sub);
      if (index !== -1) {
        this.subscriptions.splice(index, 1);
      }
    }

    // Remove all request handlers for this capability
    for (const [key, record] of this.requestHandlers) {
      if (record.capability === capabilityId) {
        this.requestHandlers.delete(key);
      }
    }
  }

  /**
   * Check if a capability is registered
   */
  hasCapability(capabilityId: string): boolean {
    return this.registeredCapabilities.has(capabilityId);
  }

  // ─────────────────────────────────────────────────────────────
  // Broadcast Events
  // ─────────────────────────────────────────────────────────────

  /**
   * Emit a broadcast event
   *
   * @example
   * ```ts
   * eventBus.emit({
   *   capability: 'accounting-integrations',
   *   event: 'transaction-synced',
   *   payload: { connectionId: '...', count: 50 },
   *   scope: { type: 'tenant', id: 'tenant-123' },
   *   timestamp: Date.now(),
   * });
   * ```
   */
  emit<T = unknown>(event: CapabilityEvent<T>): void {
    const matchingSubscriptions = this.subscriptions.filter((sub) => {
      // Check capability match
      if (sub.capability !== '*' && sub.capability !== event.capability) {
        return false;
      }
      // Check event match
      if (sub.event !== '*' && sub.event !== event.event) {
        return false;
      }
      return true;
    });

    // Fire handlers asynchronously
    for (const sub of matchingSubscriptions) {
      Promise.resolve()
        .then(() => sub.handler(event))
        .catch((error) => {
          console.error(
            `Error in event handler for ${event.capability}:${event.event}:`,
            error
          );
        });
    }
  }

  /**
   * Subscribe to broadcast events
   *
   * @example
   * ```ts
   * const unsubscribe = eventBus.on({
   *   capability: 'accounting-integrations',
   *   event: 'transaction-synced',
   *   handler: async (event) => { ... },
   *   optional: true,
   * });
   * ```
   */
  on(subscription: EventSubscription): Unsubscribe {
    const { capability, event, handler, optional = false } = subscription;

    // Validate capability exists (unless optional or wildcard)
    if (
      capability !== '*' &&
      !optional &&
      !this.registeredCapabilities.has(capability)
    ) {
      throw new Error(`Capability "${capability}" is not registered`);
    }

    const sub: Subscription = {
      capability,
      event,
      handler,
      optional,
    };

    this.subscriptions.push(sub);

    // Return unsubscribe function
    return () => {
      const index = this.subscriptions.indexOf(sub);
      if (index !== -1) {
        this.subscriptions.splice(index, 1);
      }
    };
  }

  /**
   * Subscribe to all events from a capability
   */
  onCapability(
    capability: string,
    handler: EventHandler,
    optional = false
  ): Unsubscribe {
    return this.on({ capability, event: '*', handler, optional });
  }

  /**
   * Subscribe to all events (audit log pattern)
   */
  onAll(handler: EventHandler): Unsubscribe {
    return this.on({ capability: '*', event: '*', handler, optional: true });
  }

  // ─────────────────────────────────────────────────────────────
  // Request/Response
  // ─────────────────────────────────────────────────────────────

  /**
   * Register a request handler
   *
   * @example
   * ```ts
   * eventBus.handle(
   *   'accounting-integrations',
   *   'get-transactions',
   *   async (payload, context) => {
   *     return { transactions: await fetchTransactions(payload) };
   *   }
   * );
   * ```
   */
  handle<TPayload = unknown, TResponse = unknown>(
    capability: string,
    requestId: string,
    handler: RequestHandler<TPayload, TResponse>
  ): Unsubscribe {
    const key = this.getRequestKey(capability, requestId);

    if (this.requestHandlers.has(key)) {
      throw new Error(
        `Request handler already registered: ${capability}:${requestId}`
      );
    }

    this.requestHandlers.set(key, {
      capability,
      requestId,
      handler: handler as RequestHandler,
    });

    return () => {
      this.requestHandlers.delete(key);
    };
  }

  /**
   * Send a request and wait for response
   *
   * @example
   * ```ts
   * const result = await eventBus.request<{ transactions: Transaction[] }>({
   *   target: 'accounting-integrations',
   *   request: 'get-transactions',
   *   payload: { dateRange: { from: '2024-01-01', to: '2024-01-31' } },
   *   timeout: 5000,
   * });
   * ```
   */
  async request<TResponse = unknown, TPayload = unknown>(
    request: EventRequest<TPayload>,
    context: RequestContext
  ): Promise<TResponse> {
    const { target, request: requestId, payload, timeout = DEFAULT_REQUEST_TIMEOUT } = request;

    // Check if capability exists
    if (!this.registeredCapabilities.has(target)) {
      throw new Error(`Capability "${target}" is not registered`);
    }

    // Get the handler
    const key = this.getRequestKey(target, requestId);
    const record = this.requestHandlers.get(key);

    if (!record) {
      throw new Error(`No handler for request: ${target}:${requestId}`);
    }

    // Execute with timeout
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Request timeout: ${target}:${requestId}`));
      }, timeout);
    });

    const handlerPromise = Promise.resolve(record.handler(payload, context));

    return Promise.race([handlerPromise, timeoutPromise]) as Promise<TResponse>;
  }

  /**
   * Check if a request handler exists
   */
  hasRequestHandler(capability: string, requestId: string): boolean {
    return this.requestHandlers.has(this.getRequestKey(capability, requestId));
  }

  // ─────────────────────────────────────────────────────────────
  // Utility Methods
  // ─────────────────────────────────────────────────────────────

  /**
   * Get count of active subscriptions
   */
  getSubscriptionCount(): number {
    return this.subscriptions.length;
  }

  /**
   * Get count of request handlers
   */
  getRequestHandlerCount(): number {
    return this.requestHandlers.size;
  }

  /**
   * Clear all subscriptions and handlers
   */
  clear(): void {
    this.subscriptions.length = 0;
    this.requestHandlers.clear();
    this.registeredCapabilities.clear();
  }

  /**
   * Create a scoped event emitter for a capability
   */
  createEmitter(
    capability: string,
    defaultScope: ScopeContext
  ): ScopedEventEmitter {
    return new ScopedEventEmitter(this, capability, defaultScope);
  }

  /**
   * Generate a unique key for a request handler
   */
  private getRequestKey(capability: string, requestId: string): string {
    return `${capability}:${requestId}`;
  }
}

/**
 * Scoped Event Emitter
 *
 * A convenience wrapper that pre-fills capability and scope for events.
 */
export class ScopedEventEmitter {
  constructor(
    private readonly eventBus: EventBus,
    private readonly capability: string,
    private readonly defaultScope: ScopeContext
  ) {}

  /**
   * Emit an event with the pre-configured capability and scope
   */
  emit<T = unknown>(event: string, payload: T, scope?: ScopeContext): void {
    this.eventBus.emit({
      capability: this.capability,
      event,
      payload,
      scope: scope ?? this.defaultScope,
      timestamp: Date.now(),
    });
  }

  /**
   * Send a request to another capability
   */
  async request<TResponse = unknown, TPayload = unknown>(
    target: string,
    requestId: string,
    payload: TPayload,
    timeout?: number
  ): Promise<TResponse> {
    return this.eventBus.request<TResponse, TPayload>(
      { target, request: requestId, payload, timeout },
      {
        sourceCapability: this.capability,
        scope: this.defaultScope,
      }
    );
  }
}
