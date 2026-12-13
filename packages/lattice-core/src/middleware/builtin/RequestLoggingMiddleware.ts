/**
 * Request Logging Middleware
 *
 * Built-in middleware for logging service action requests.
 * Logs request start, completion, and errors with timing information.
 */

import type {
  ServiceMiddleware,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
} from '../types.js';

/**
 * Log level
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Logger interface
 */
export interface Logger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

/**
 * Request logging middleware configuration
 */
export interface RequestLoggingMiddlewareConfig {
  /** Middleware ID (default: 'request-logging') */
  id?: string;
  /** Middleware name (default: 'Request Logging') */
  name?: string;
  /** Middleware priority (default: 1 - runs very first) */
  priority?: number;
  /** Logger instance (default: console) */
  logger?: Logger;
  /** Log level for requests (default: 'info') */
  requestLevel?: LogLevel;
  /** Log level for errors (default: 'error') */
  errorLevel?: LogLevel;
  /** Whether to log request parameters (default: false) */
  logParams?: boolean;
  /** Whether to log response data (default: false) */
  logResponse?: boolean;
  /** Actions to exclude from logging */
  excludeActions?: string[];
  /** Slow request threshold in ms (logs warning if exceeded) */
  slowThreshold?: number;
}

/**
 * Default console logger
 */
const defaultLogger: Logger = {
  debug: (message, data) => console.debug(message, data ?? ''),
  info: (message, data) => console.log(message, data ?? ''),
  warn: (message, data) => console.warn(message, data ?? ''),
  error: (message, data) => console.error(message, data ?? ''),
};

/**
 * Request logging middleware
 *
 * Provides structured logging for all service action requests.
 *
 * @example
 * ```typescript
 * const logging = new RequestLoggingMiddleware({
 *   logger: customLogger,
 *   slowThreshold: 1000, // Log warning for requests > 1 second
 * });
 * ```
 */
export class RequestLoggingMiddleware implements ServiceMiddleware {
  readonly id: string;
  readonly name: string;
  readonly priority: number;
  private readonly logger: Logger;
  private readonly config: RequestLoggingMiddlewareConfig;
  private readonly excludeActions: Set<string>;

  constructor(config: RequestLoggingMiddlewareConfig = {}) {
    this.id = config.id ?? 'request-logging';
    this.name = config.name ?? 'Request Logging';
    this.priority = config.priority ?? 1;
    this.logger = config.logger ?? defaultLogger;
    this.config = {
      requestLevel: 'info',
      errorLevel: 'error',
      logParams: false,
      logResponse: false,
      slowThreshold: 5000,
      ...config,
    };
    this.excludeActions = new Set(config.excludeActions ?? []);
  }

  /**
   * Before hook - log request start
   */
  async before(
    context: ServiceContext,
    action: ServiceAction
  ): Promise<MiddlewareResult> {
    if (this.excludeActions.has(action.id)) {
      return { continue: true };
    }

    const logData: Record<string, unknown> = {
      requestId: context.requestId,
      action: action.id,
      userId: context.userContext.userId,
      scope: context.userContext.scope,
      tenantId: context.userContext.tenantId,
    };

    if (this.config.logParams) {
      logData.params = context.data.get('params');
    }

    this.log(
      this.config.requestLevel!,
      `[${context.requestId}] → ${action.name} (${action.id})`,
      logData
    );

    return { continue: true };
  }

  /**
   * After hook - log request completion
   */
  async after(
    context: ServiceContext,
    action: ServiceAction,
    result: unknown
  ): Promise<unknown> {
    if (this.excludeActions.has(action.id)) {
      return result;
    }

    const duration = Date.now() - context.startTime;
    const isSlow = duration > this.config.slowThreshold!;

    const logData: Record<string, unknown> = {
      requestId: context.requestId,
      action: action.id,
      duration: `${duration}ms`,
      userId: context.userContext.userId,
    };

    if (this.config.logResponse) {
      logData.response = result;
    }

    const level = isSlow ? 'warn' : this.config.requestLevel!;
    const slowIndicator = isSlow ? ' [SLOW]' : '';

    this.log(
      level,
      `[${context.requestId}] ← ${action.name} completed in ${duration}ms${slowIndicator}`,
      logData
    );

    return result;
  }

  /**
   * Error hook - log request error
   */
  async onError(
    context: ServiceContext,
    action: ServiceAction,
    error: Error
  ): Promise<void> {
    if (this.excludeActions.has(action.id)) {
      return;
    }

    const duration = Date.now() - context.startTime;

    const logData: Record<string, unknown> = {
      requestId: context.requestId,
      action: action.id,
      duration: `${duration}ms`,
      userId: context.userContext.userId,
      error: {
        name: error.name,
        message: error.message,
        code: (error as Error & { code?: string }).code,
      },
    };

    this.log(
      this.config.errorLevel!,
      `[${context.requestId}] ✗ ${action.name} failed: ${error.message}`,
      logData
    );
  }

  /**
   * Log a message at the specified level
   */
  private log(level: LogLevel, message: string, data?: unknown): void {
    this.logger[level](message, data);
  }

  /**
   * Exclude an action from logging
   */
  excludeAction(actionId: string): void {
    this.excludeActions.add(actionId);
  }

  /**
   * Include an action in logging
   */
  includeAction(actionId: string): void {
    this.excludeActions.delete(actionId);
  }
}
