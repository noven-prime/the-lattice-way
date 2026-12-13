import type { LockHandler } from './types.js';

interface LockEntry {
  ownerId: string;
  expiresAt: number;
}

/**
 * In-process lock handler. Suitable for dev and single-worker deployments.
 * For multi-worker, use PrismaLockHandler or RedisLockHandler.
 */
export class InMemoryLockHandler implements LockHandler {
  readonly id = 'in-memory';

  private readonly locks = new Map<string, LockEntry>();

  async tryAcquire(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const now = Date.now();
    const existing = this.locks.get(key);
    if (existing && existing.expiresAt > now) {
      return false;
    }
    this.locks.set(key, { ownerId, expiresAt: now + ttlSec * 1000 });
    return true;
  }

  async release(key: string, ownerId: string): Promise<void> {
    const existing = this.locks.get(key);
    if (!existing) return;
    if (existing.ownerId !== ownerId) return;
    this.locks.delete(key);
  }

  async extend(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const now = Date.now();
    const existing = this.locks.get(key);
    if (!existing || existing.expiresAt <= now) return false;
    if (existing.ownerId !== ownerId) return false;
    existing.expiresAt = now + ttlSec * 1000;
    return true;
  }

  async isLocked(key: string): Promise<boolean> {
    const entry = this.locks.get(key);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      this.locks.delete(key);
      return false;
    }
    return true;
  }
}
