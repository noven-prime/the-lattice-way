/**
 * Circuit Breaker
 *
 * Implements the circuit breaker pattern for resilient MCP connections.
 *
 * States:
 * - CLOSED (normal): Requests flow through. Failures increment counter.
 * - OPEN (broken): Requests fail immediately. Timer runs for reset.
 * - HALF-OPEN (testing): One test request allowed through.
 */

import type { CircuitBreakerConfig, CircuitBreakerState } from './types.js';

export class CircuitBreaker {
  private _state: CircuitBreakerState = 'closed';
  private failureCount = 0;
  private lastFailureTime = 0;
  private halfOpenAttempts = 0;
  private resetTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly halfOpenMaxAttempts: number;

  constructor(config?: CircuitBreakerConfig) {
    this.failureThreshold = config?.failureThreshold ?? 5;
    this.resetTimeoutMs = config?.resetTimeoutMs ?? 60_000;
    this.halfOpenMaxAttempts = config?.halfOpenMaxAttempts ?? 1;
  }

  get state(): CircuitBreakerState {
    return this._state;
  }

  /**
   * Execute a function through the circuit breaker.
   * Throws if the circuit is open.
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this._state === 'open') {
      throw new CircuitOpenError(
        `Circuit breaker is open. Retry after ${this.resetTimeoutMs}ms.`,
      );
    }

    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    }
  }

  /**
   * Record a successful operation
   */
  recordSuccess(): void {
    this.failureCount = 0;

    if (this._state === 'half-open') {
      this.halfOpenAttempts++;
      if (this.halfOpenAttempts >= this.halfOpenMaxAttempts) {
        this._state = 'closed';
        this.halfOpenAttempts = 0;
      }
    }
  }

  /**
   * Record a failed operation
   */
  recordFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this._state === 'half-open') {
      this.trip();
      return;
    }

    if (this.failureCount >= this.failureThreshold) {
      this.trip();
    }
  }

  /**
   * Open the circuit (trip the breaker)
   */
  private trip(): void {
    this._state = 'open';
    this.halfOpenAttempts = 0;

    // Schedule transition to half-open
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.resetTimer = setTimeout(() => {
      this._state = 'half-open';
      this.halfOpenAttempts = 0;
    }, this.resetTimeoutMs);
  }

  /**
   * Force reset the circuit breaker to closed state
   */
  reset(): void {
    this._state = 'closed';
    this.failureCount = 0;
    this.halfOpenAttempts = 0;
    if (this.resetTimer) {
      clearTimeout(this.resetTimer);
      this.resetTimer = undefined;
    }
  }

  /**
   * Clean up timers
   */
  dispose(): void {
    if (this.resetTimer) {
      clearTimeout(this.resetTimer);
      this.resetTimer = undefined;
    }
  }
}

/**
 * Error thrown when the circuit breaker is open
 */
export class CircuitOpenError extends Error {
  readonly code = 'MCP_CIRCUIT_OPEN';

  constructor(message: string) {
    super(message);
    this.name = 'CircuitOpenError';
  }
}
