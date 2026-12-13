/**
 * Lock primitives for Lattice.
 *
 * A LockHandler is a pluggable backend for distributed or in-process locks.
 * LockManager is the higher-level API services use via `this.locks`.
 */

/**
 * A held lock returned by LockManager.acquire.
 */
export interface LockHandle {
  readonly key: string;
  readonly ownerId: string;
  release(): Promise<void>;
  extend(ttlSec: number): Promise<boolean>;
}

/**
 * Pluggable lock backend.
 *
 * Implementations: InMemoryLockHandler, PrismaLockHandler, RedisLockHandler.
 */
export interface LockHandler {
  readonly id: string;

  /**
   * Try to acquire a lock. Returns true if acquired, false if already held.
   * Lock auto-expires after ttlSec.
   */
  tryAcquire(key: string, ttlSec: number, ownerId: string): Promise<boolean>;

  /** Release a lock. Only the owner can release. */
  release(key: string, ownerId: string): Promise<void>;

  /** Extend an existing lock's TTL. Returns false if the caller is not the owner. */
  extend(key: string, ttlSec: number, ownerId: string): Promise<boolean>;

  /** Check if a key is currently locked. */
  isLocked(key: string): Promise<boolean>;
}

export interface AcquireOptions {
  /** Lock TTL in seconds. Default: 60. */
  ttlSec?: number;
  /** Max acquire attempts. Default: 1. */
  maxAttempts?: number;
  /** Backoff between attempts in ms. Default: 100. */
  backoffMs?: number;
}

export interface WithLockOptions {
  ttlSec?: number;
  maxAttempts?: number;
  backoffMs?: number;
}

export class LockAcquisitionError extends Error {
  constructor(
    public readonly key: string,
    public readonly attempts: number
  ) {
    super(`Failed to acquire lock "${key}" after ${attempts} attempt(s)`);
    this.name = 'LockAcquisitionError';
  }
}
