/**
 * Event Types
 *
 * Defines the structure for capability events (broadcast and request/response).
 */

/**
 * JSON Schema-like property definition
 */
export interface PropertySchema {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  items?: PropertySchema;
  properties?: Record<string, PropertySchema>;
  required?: string[];
}

/**
 * Schema for event payloads
 */
export interface EventPayloadSchema {
  type: 'object';
  properties: Record<string, PropertySchema>;
  required?: string[];
}

/**
 * Definition of a broadcast event (fire-and-forget)
 */
export interface BroadcastEventDefinition {
  /** Unique event ID within the capability */
  id: string;
  /** Human-readable description */
  description: string;
  /** Payload schema */
  payload: EventPayloadSchema;
  /** Whether scope is required in the event */
  scope?: 'required' | 'optional';
}

/**
 * Definition of a request/response event
 */
export interface RequestEventDefinition {
  /** Unique request ID within the capability */
  id: string;
  /** Human-readable description */
  description: string;
  /** Request payload schema */
  payload: EventPayloadSchema;
  /** Response schema */
  response: EventPayloadSchema;
  /** Whether scope is required */
  scope?: 'required' | 'optional';
  /** Direction of this request relative to the declaring capability */
  direction?: 'inbound' | 'outbound' | 'both';
  /** Target capability ID (required for outbound requests) */
  target?: string;
}

/**
 * Options for constrained request() calls from LatticeService.
 * Either `fallback` or `required: true` must be provided.
 */
export interface RequestOptions<T = unknown> {
  /** Request timeout in milliseconds (default: 5000) */
  timeout?: number;
  /** Fallback value if the target capability is unavailable */
  fallback?: T;
  /** Whether this request is required — throws if target is absent (default: false) */
  required?: boolean;
}

/**
 * Event definitions for a capability
 */
export interface EventDefinitions {
  /** Broadcast events this capability emits */
  broadcasts?: BroadcastEventDefinition[];
  /** Request/response events this capability handles */
  requests?: RequestEventDefinition[];
}

/**
 * A capability event with full metadata
 */
export interface CapabilityEvent<T = unknown> {
  /** Capability that emitted the event */
  capability: string;
  /** Event ID */
  event: string;
  /** Event payload */
  payload: T;
  /** Scope context for the event */
  scope: {
    type: string;
    id: string;
  };
  /** Timestamp when the event was emitted */
  timestamp: number;
}

/**
 * Subscription options for event listeners
 */
export interface EventSubscription {
  /** Capability to listen to ('*' for all) */
  capability: string;
  /** Event to listen to ('*' for all) */
  event: string;
  /** Handler function */
  handler: EventHandler;
  /** Don't error if capability is not registered */
  optional?: boolean;
}

/**
 * Event handler function signature
 */
export type EventHandler<T = unknown> = (
  event: CapabilityEvent<T>
) => void | Promise<void>;

/**
 * Request options for request/response pattern
 */
export interface EventRequest<T = unknown> {
  /** Target capability */
  target: string;
  /** Request ID */
  request: string;
  /** Request payload */
  payload: T;
  /** Timeout in milliseconds */
  timeout?: number;
}

/**
 * Request handler function signature
 */
export type RequestHandler<TPayload = unknown, TResponse = unknown> = (
  payload: TPayload,
  context: RequestContext
) => Promise<TResponse>;

/**
 * Context provided to request handlers
 */
export interface RequestContext {
  /** Requesting capability (if from another capability) */
  sourceCapability?: string;
  /** Current scope */
  scope: {
    type: string;
    id: string;
  };
  /** User making the request */
  userId?: string;
  /** User's permissions */
  permissions?: string[];
}

/**
 * Unsubscribe function returned by event subscriptions
 */
export type Unsubscribe = () => void;
