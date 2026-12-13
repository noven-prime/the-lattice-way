/**
 * Event System Types
 *
 * Types for the event bus with visibility control.
 */

import type { ScopeContext } from '../types/context.js';

/**
 * Event visibility levels
 *
 * - public: Cross-capability communication, visible to all subscribers
 * - private: Only visible within the same capability set
 * - controller: Lifecycle events from capability set controller
 */
export type EventVisibility = 'public' | 'private' | 'controller';

/**
 * Event descriptor for schema definition
 */
export interface EventDescriptor {
  /** Human-readable name */
  name: string;
  /** Description of the event */
  description?: string;
  /** JSON Schema for the payload */
  payloadSchema?: Record<string, unknown>;
}

/**
 * Registered event definition
 */
export interface RegisteredEvent {
  /** Source capability or set ID */
  source: string;
  /** Event name */
  eventName: string;
  /** Visibility level */
  visibility: EventVisibility;
  /** Event schema */
  schema: EventDescriptor;
}

/**
 * Base capability event with visibility
 */
export interface CapabilityEvent<T = unknown> {
  /** Source capability ID */
  capability: string;
  /** Event name */
  event: string;
  /** Event payload */
  payload: T;
  /** Scope context */
  scope: ScopeContext;
  /** Timestamp when the event was emitted */
  timestamp: number;
  /** Event visibility */
  visibility?: EventVisibility;
  /** Set ID (for private events) */
  setId?: string;
}

/**
 * Event subscription
 */
export interface EventSubscription {
  /** Capability to subscribe to ('*' for all) */
  capability: string;
  /** Event name to subscribe to ('*' for all) */
  event: string;
  /** Handler function */
  handler: EventHandler;
  /** Allow subscription even if capability doesn't exist */
  optional?: boolean;
}

/**
 * Event subscription options for internal/private events
 */
export interface InternalEventSubscriptionOptions {
  /** The set ID to limit subscription to */
  setId?: string;
  /** Allow private events */
  allowPrivate?: boolean;
  /** Allow controller events */
  allowController?: boolean;
}

/**
 * Event handler function
 */
export type EventHandler<T = unknown> = (event: CapabilityEvent<T>) => void | Promise<void>;

/**
 * Request event
 */
export interface EventRequest<T = unknown> {
  /** Target capability */
  target: string;
  /** Request identifier */
  request: string;
  /** Request payload */
  payload: T;
  /** Timeout in milliseconds */
  timeout?: number;
}

/**
 * Request context
 */
export interface RequestContext {
  /** Source capability */
  sourceCapability: string;
  /** Scope context */
  scope: ScopeContext;
  /** User ID */
  userId?: string;
  /** User permissions */
  permissions?: string[];
}

/**
 * Request handler function
 */
export type RequestHandler<TPayload = unknown, TResponse = unknown> = (
  payload: TPayload,
  context: RequestContext
) => TResponse | Promise<TResponse>;

/**
 * Unsubscribe function
 */
export type Unsubscribe = () => void;
