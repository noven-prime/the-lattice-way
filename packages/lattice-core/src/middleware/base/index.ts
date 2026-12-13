/**
 * Base Middleware Classes
 *
 * Abstract base classes for common middleware patterns.
 * Extend these classes to implement custom middleware.
 */

export { AuthMiddleware, AuthenticationError } from './AuthMiddleware.js';
export type { AuthResult, AuthMiddlewareConfig } from './AuthMiddleware.js';

export { AuditMiddleware } from './AuditMiddleware.js';
export type { AuditLogEntry, AuditMiddlewareConfig } from './AuditMiddleware.js';

export { ValidationMiddleware, RequestValidationError } from './ValidationMiddleware.js';
export type {
  ValidationResult,
  ValidationError,
  ValidationMiddlewareConfig,
} from './ValidationMiddleware.js';

export { RateLimitMiddleware, RateLimitExceededError } from './RateLimitMiddleware.js';
export type {
  RateLimitResult,
  RateLimitMiddlewareConfig,
} from './RateLimitMiddleware.js';

export { CacheMiddleware } from './CacheMiddleware.js';
export type { CacheEntry, CacheMiddlewareConfig } from './CacheMiddleware.js';
