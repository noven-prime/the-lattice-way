/**
 * Built-in Middleware
 *
 * Ready-to-use middleware implementations for common patterns.
 */

export { AccessControlMiddleware, AccessDeniedError } from './AccessControlMiddleware.js';
export type { AccessControlMiddlewareConfig } from './AccessControlMiddleware.js';

export { RequestLoggingMiddleware } from './RequestLoggingMiddleware.js';
export type {
  LogLevel,
  Logger,
  RequestLoggingMiddlewareConfig,
} from './RequestLoggingMiddleware.js';
