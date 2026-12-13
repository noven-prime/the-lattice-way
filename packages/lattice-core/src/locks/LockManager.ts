import { randomUUID } from '../internal/portable-crypto.js';
import {
  LockAcquisitionError,
  type AcquireOptions,
  type LockHandle,
  type LockHandler,
  type WithLockOptions,
} from './types.js';

/**
 * Default lock TTL (seconds) when callers don't specify.
 */
const DEFAULT_TTL_SEC = 60;

/**
 * Higher-level API over a LockHandler. Accessible via `registry.locks` and
 * `this.locks` inside capability services.
 */
export class LockManager {
  constructor(private readonly handler: LockHandler) {}

  /**
   * Acquire a lock or throw. Retries up to `maxAttempts` times with backoff.
   */
  async acquire(key: string, opts: AcquireOptions = {}): Promise<LockHandle> {
    const ttlSec = opts.ttlSec ?? DEFAULT_TTL_SEC;
    const maxAttempts = Math.max(1, opts.maxAttempts ?? 1);
    const backoffMs = opts.backoffMs ?? 100;

    const ownerId = randomUUID();

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const acquired = await this.handler.tryAcquire(key, ttlSec, ownerId);
      if (acquired) {
        return this.makeHandle(key, ownerId);
      }
      if (attempt < maxAttempts) {
        await delay(backoffMs);
      }
    }

    throw new LockAcquisitionError(key, maxAttempts);
  }

  /**
   * Run `fn` while holding a lock. Releases the lock regardless of outcome.
   */
  async withLock<T>(
    key: string,
    fn: () => Promise<T>,
    opts: WithLockOptions = {}
  ): Promise<T> {
    const handle = await this.acquire(key, opts);
    try {
      return await fn();
    } finally {
      try {
        await handle.release();
      } catch {
        // Best-effort release; the lock will expire via TTL.
      }
    }
  }

  /**
   * Check if a key is currently locked without attempting to acquire.
   */
  isLocked(key: string): Promise<boolean> {
    return this.handler.isLocked(key);
  }

  private makeHandle(key: string, ownerId: string): LockHandle {
    const handler = this.handler;
    return {
      key,
      ownerId,
      release: () => handler.release(key, ownerId),
      extend: (ttlSec: number) => handler.extend(key, ttlSec, ownerId),
    };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
