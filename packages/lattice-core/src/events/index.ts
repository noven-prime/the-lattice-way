/**
 * Events Module
 *
 * Event bus with visibility control for inter-capability communication.
 */

export { EventBus, ScopedEventEmitter } from './EventBus.js';
export type {
  EventVisibility,
  EventDescriptor,
  RegisteredEvent,
  CapabilityEvent,
  EventSubscription,
  EventHandler,
  EventRequest,
  RequestContext,
  RequestHandler,
  Unsubscribe,
  InternalEventSubscriptionOptions,
} from './types.js';
