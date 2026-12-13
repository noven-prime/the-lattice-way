/**
 * Validation Middleware Base
 *
 * Abstract base class for request validation middleware.
 * Extend this class to implement custom validation logic.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '../types.js';

/**
 * Validation result
 */
export interface ValidationResult {
  /** Whether validation passed */
  valid: boolean;
  /** Validation errors (if invalid) */
  errors?: ValidationError[];
}

/**
 * Validation error
 */
export interface ValidationError {
  /** Field path (e.g., 'user.email') */
  path: string;
  /** Error message */
  message: string;
  /** Error code */
  code?: string;
}

/**
 * Validation middleware configuration
 */
export interface ValidationMiddlewareConfig {
  /** Middleware ID (default: 'validation') */
  id?: string;
  /** Middleware name (default: 'Request Validation') */
  name?: string;
  /** Middleware priority (default: 20 - runs after auth) */
  priority?: number;
  /** Whether to stop on first error (default: false) */
  stopOnFirstError?: boolean;
}

/**
 * Abstract validation middleware
 *
 * Extend this class to implement custom validation logic.
 *
 * @example
 * ```typescript
 * class ZodValidationMiddleware extends ValidationMiddleware {
 *   private schemas: Map<string, ZodSchema>;
 *
 *   async validate(
 *     context: ServiceContext,
 *     action: ServiceAction,
 *     params: unknown
 *   ): Promise<ValidationResult> {
 *     const schema = this.schemas.get(action.id);
 *     if (!schema) {
 *       return { valid: true };
 *     }
 *
 *     const result = schema.safeParse(params);
 *     if (result.success) {
 *       return { valid: true };
 *     }
 *
 *     return {
 *       valid: false,
 *       errors: result.error.issues.map(issue => ({
 *         path: issue.path.join('.'),
 *         message: issue.message,
 *         code: issue.code,
 *       })),
 *     };
 *   }
 * }
 * ```
 */
export abstract class ValidationMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  protected readonly config: ValidationMiddlewareConfig;

  constructor(config: ValidationMiddlewareConfig = {}) {
    this.id = config.id ?? 'validation';
    this.name = config.name ?? 'Request Validation';
    this.priority = config.priority ?? 20;
    this.config = config;
  }

  /**
   * Implement this method to perform validation.
   */
  abstract validate(
    context: ServiceContext,
    action: ServiceAction,
    params: unknown
  ): Promise<ValidationResult>;

  /**
   * Before hook - validates request parameters
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    const params = context.data.get('params');

    const result = await this.validate(context, action, params);

    if (!result.valid) {
      return {
        continue: false,
        error: new RequestValidationError(
          'Validation failed',
          result.errors ?? []
        ),
      };
    }

    return { continue: true };
  }
}

/**
 * Request validation error
 */
export class RequestValidationError extends Error {
  readonly code = 'VALIDATION_ERROR';
  readonly errors: ValidationError[];

  constructor(message: string, errors: ValidationError[]) {
    super(message);
    this.name = 'RequestValidationError';
    this.errors = errors;
  }

  /**
   * Get formatted error messages
   */
  getFormattedErrors(): string[] {
    return this.errors.map((e) =>
      e.path ? `${e.path}: ${e.message}` : e.message
    );
  }
}
