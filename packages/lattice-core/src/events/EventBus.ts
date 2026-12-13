/**
 * Event Bus
 *
 * Enhanced event bus with visibility control for inter-capability communication.
 *
 * Features:
 * - Broadcast (fire-and-forget) events
 * - Request/response events with timeout
 * - Event visibility (public, private, controller)
 * - Wildcard subscriptions
 * - Set-scoped internal events
 */

import type {
  CapabilityEvent,
  EventSubscription,
  EventHandler,
  EventRequest,
  RequestHandler,
  RequestContext,
  Unsubscribe,
  EventVisibility,
  EventDescriptor,
  RegisteredEvent,
  InternalEventSubscriptionOptions,
} from './types.js';
import type { ScopeContext } from '../types/context.js';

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
  setId?: string;
  allowPrivate?: boolean;
  allowController?: boolean;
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
 * Handles all inter-capability event communication with visibility control.
 *
 * @example
 * ```typescript
 * const eventBus = new EventBus();
 *
 * // Register a capability
 * eventBus.registerCapability('my-capability');
 *
 * // Register an event with visibility
 * eventBus.registerEvent('my-capability', 'data-updated', 'public', {
 *   name: 'Data Updated',
 *   description: 'Fired when data is updated',
 * });
 *
 * // Subscribe to public events
 * eventBus.on({
 *   capability: 'my-capability',
 *   event: 'data-updated',
 *   handler: async (event) => {
 *     console.log('Data updated:', event.payload);
 *   },
 * });
 *
 * // Emit a public event
 * eventBus.emit({
 *   capability: 'my-capability',
 *   event: 'data-updated',
 *   payload: { id: '123', data: 'new value' },
 *   scope: { type: 'tenant', id: 'tenant-1' },
 *   timestamp: Date.now(),
 * });
 * ```
 */
export class EventBus {
  private readonly subscriptions: Subscription[] = [];
  private readonly requestHandlers: Map<string, RequestHandlerRecord> = new Map();
  private readonly registeredCapabilities: Set<string> = new Set();
  private readonly registeredEvents: Map<string, RegisteredEvent> = new Map();
  private readonly setMemberships: Map<string, string> = new Map(); // capability -> setId

  /**
   * Register a capability with the event bus.
   */
  registerCapability(capabilityId: string, setId?: string): void {
    this.registeredCapabilities.add(capabilityId);
    if (setId) {
      this.setMemberships.set(capabilityId, setId);
    }
  }

  /**
   * Unregister a capability from the event bus.
   */
  unregisterCapability(capabilityId: string): void {
    this.registeredCapabilities.delete(capabilityId);
    this.setMemberships.delete(capabilityId);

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

    // Remove registered events for this capability
    for (const [key, event] of this.registeredEvents) {
      if (event.source === capabilityId) {
        this.registeredEvents.delete(key);
      }
    }
  }

  /**
   * Check if a capability is registered.
   */
  hasCapability(capabilityId: string): boolean {
    return this.registeredCapabilities.has(capabilityId);
  }

  /**
   * Get the set ID for a capability.
   */
  getSetId(capabilityId: string): string | undefined {
    return this.setMemberships.get(capabilityId);
  }

  // ─────────────────────────────────────────────────────────────
  // Event Registration
  // ─────────────────────────────────────────────────────────────

  /**
   * Register an event with visibility and schema.
   */
  registerEvent(
    source: string,
    eventName: string,
    visibility: EventVisibility,
    schema: EventDescriptor
  ): void {
    const key = `${source}:${eventName}`;
    this.registeredEvents.set(key, {
      source,
      eventName,
      visibility,
      schema,
    });
  }

  /**
   * Get a registered event definition.
   */
  getRegisteredEvent(source: string, eventName: string): RegisteredEvent | undefined {
    return this.registeredEvents.get(`${source}:${eventName}`);
  }

  /**
   * Get the visibility of an event.
   */
  getEventVisibility(source: string, eventName: string): EventVisibility {
    const registered = this.getRegisteredEvent(source, eventName);
    return registered?.visibility ?? 'public';
  }

  // ─────────────────────────────────────────────────────────────
  // Broadcast Events
  // ─────────────────────────────────────────────────────────────

  /**
   * Emit a public broadcast event.
   *
   * Only public events can be emitted via this method.
   * For private/controller events, use emitInternal.
   */
  emit<T = unknown>(event: CapabilityEvent<T>): void {
    const visibility = event.visibility ?? this.getEventVisibility(event.capability, event.event);

    if (visibility !== 'public') {
      throw new Error(
        `Cannot emit non-public event '${event.event}' via emit(). Use emitInternal() for private events.`
      );
    }

    this.dispatchEvent({ ...event, visibility: 'public' });
  }

  /**
   * Emit an internal (private or controller) event.
   *
   * Private events are only delivered to subscribers within the same set.
   */
  emitInternal<T = unknown>(
    setId: string,
    eventName: string,
    payload: T,
    scope: ScopeContext,
    visibility: 'private' | 'controller' = 'private'
  ): void {
    const event: CapabilityEvent<T> = {
      capability: setId,
      event: eventName,
      payload,
      scope,
      timestamp: Date.now(),
      visibility,
      setId,
    };

    this.dispatchEvent(event);
  }

  /**
   * Internal event dispatch logic.
   */
  private dispatchEvent<T>(event: CapabilityEvent<T>): void {
    const visibility = event.visibility ?? 'public';

    const matchingSubscriptions = this.subscriptions.filter((sub) => {
      // Check capability match
      if (sub.capability !== '*' && sub.capability !== event.capability) {
        return false;
      }

      // Check event match
      if (sub.event !== '*' && sub.event !== event.event) {
        return false;
      }

      // Check visibility permissions
      if (visibility === 'private') {
        if (!sub.allowPrivate) return false;
        if (sub.setId && sub.setId !== event.setId) return false;
      }

      if (visibility === 'controller') {
        if (!sub.allowController) return false;
        if (sub.setId && sub.setId !== event.setId) return false;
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
   * Subscribe to broadcast events.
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
      allowPrivate: false,
      allowController: false,
    };

    this.subscriptions.push(sub);

    return () => {
      const index = this.subscriptions.indexOf(sub);
      if (index !== -1) {
        this.subscriptions.splice(index, 1);
      }
    };
  }

  /**
   * Subscribe to internal (private/controller) events within a set.
   */
  subscribeInternal(
    setId: string,
    eventName: string,
    handler: EventHandler,
    options: InternalEventSubscriptionOptions = {}
  ): Unsubscribe {
    const sub: Subscription = {
      capability: setId,
      event: eventName,
      handler,
      optional: true,
      setId,
      allowPrivate: options.allowPrivate ?? true,
      allowController: options.allowController ?? true,
    };

    this.subscriptions.push(sub);

    return () => {
      const index = this.subscriptions.indexOf(sub);
      if (index !== -1) {
        this.subscriptions.splice(index, 1);
      }
    };
  }

  /**
   * Subscribe to all events from a capability.
   */
  onCapability(
    capability: string,
    handler: EventHandler,
    optional = false
  ): Unsubscribe {
    return this.on({ capability, event: '*', handler, optional });
  }

  /**
   * Subscribe to all public events (audit log pattern).
   */
  onAll(handler: EventHandler): Unsubscribe {
    return this.on({ capability: '*', event: '*', handler, optional: true });
  }

  // ─────────────────────────────────────────────────────────────
  // Request/Response
  // ─────────────────────────────────────────────────────────────

  /**
   * Register a request handler.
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
   * Send a request and wait for response.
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
   * Check if a request handler exists.
   */
  hasRequestHandler(capability: string, requestId: string): boolean {
    return this.requestHandlers.has(this.getRequestKey(capability, requestId));
  }

  // ─────────────────────────────────────────────────────────────
  // Utility Methods
  // ─────────────────────────────────────────────────────────────

  /**
   * Get count of active subscriptions.
   */
  getSubscriptionCount(): number {
    return this.subscriptions.length;
  }

  /**
   * Get count of request handlers.
   */
  getRequestHandlerCount(): number {
    return this.requestHandlers.size;
  }

  /**
   * Get all registered events.
   */
  getRegisteredEvents(): RegisteredEvent[] {
    return Array.from(this.registeredEvents.values());
  }

  /**
   * Clear all subscriptions and handlers.
   */
  clear(): void {
    this.subscriptions.length = 0;
    this.requestHandlers.clear();
    this.registeredCapabilities.clear();
    this.registeredEvents.clear();
    this.setMemberships.clear();
  }

  /**
   * Create a scoped event emitter for a capability.
   */
  createEmitter(
    capability: string,
    defaultScope: ScopeContext
  ): ScopedEventEmitter {
    return new ScopedEventEmitter(this, capability, defaultScope);
  }

  /**
   * Generate a unique key for a request handler.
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
   * Emit a public event.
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
   * Emit an internal event (for capability sets).
   */
  emitInternal<T = unknown>(
    event: string,
    payload: T,
    visibility: 'private' | 'controller' = 'private'
  ): void {
    const setId = this.eventBus.getSetId(this.capability);
    if (!setId) {
      throw new Error(`Capability "${this.capability}" is not part of a set`);
    }

    this.eventBus.emitInternal(
      setId,
      event,
      payload,
      this.defaultScope,
      visibility
    );
  }

  /**
   * Send a request to another capability.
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
