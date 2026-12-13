/**
 * Health Monitor
 *
 * Periodically checks MCP connection health via ping.
 * Triggers reconnection through the circuit breaker on failure.
 */

import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { CircuitBreaker } from './CircuitBreaker.js';

export class HealthMonitor {
  private interval: ReturnType<typeof setInterval> | undefined;
  private _isHealthy = true;

  constructor(
    private readonly intervalMs: number = 30_000,
  ) {}

  get isHealthy(): boolean {
    return this._isHealthy;
  }

  /**
   * Start periodic health checks
   */
  start(
    client: Client,
    circuitBreaker: CircuitBreaker,
    onUnhealthy?: (error: Error) => void,
  ): void {
    this.stop();
    this._isHealthy = true;

    this.interval = setInterval(async () => {
      try {
        await client.ping();
        this._isHealthy = true;
        circuitBreaker.recordSuccess();
      } catch (error) {
        this._isHealthy = false;
        circuitBreaker.recordFailure();
        onUnhealthy?.(error instanceof Error ? error : new Error('Health check failed'));
      }
    }, this.intervalMs);
  }

  /**
   * Stop health monitoring
   */
  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
  }

  /**
   * Clean up
   */
  dispose(): void {
    this.stop();
  }
}
