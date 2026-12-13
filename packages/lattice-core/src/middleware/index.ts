/**
 * Middleware Framework
 *
 * Service middleware for cross-cutting concerns like authentication,
 * audit logging, validation, rate limiting, and caching.
 *
 * @packageDocumentation
 */

// Core types
export type {
  ServiceUserContext,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
  ServiceMiddleware,
  MiddlewareChainConfig,
  ExecuteOptions,
  ExecuteResult,
  Unsubscribe,
} from './types.js';

// Middleware chain
export { MiddlewareChain, MiddlewareError, createMiddlewareChain } from './MiddlewareChain.js';

// Base middleware classes
export {
  AuthMiddleware,
  AuthenticationError,
  AuditMiddleware,
  ValidationMiddleware,
  RequestValidationError,
  RateLimitMiddleware,
  RateLimitExceededError,
  CacheMiddleware,
} from './base/index.js';

export type {
  AuthResult,
  AuthMiddlewareConfig,
  AuditLogEntry,
  AuditMiddlewareConfig,
  ValidationResult,
  ValidationError,
  ValidationMiddlewareConfig,
  RateLimitResult,
  RateLimitMiddlewareConfig,
  CacheEntry,
  CacheMiddlewareConfig,
} from './base/index.js';

// Built-in middleware
export {
  AccessControlMiddleware,
  AccessDeniedError,
  RequestLoggingMiddleware,
} from './builtin/index.js';

export type {
  AccessControlMiddlewareConfig,
  LogLevel,
  Logger,
  RequestLoggingMiddlewareConfig,
} from './builtin/index.js';
