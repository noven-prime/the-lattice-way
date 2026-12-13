/**
 * File-backed lock handler for the Lattice framework.
 *
 * Persists lock state to a JSON file so locks survive process restarts within
 * a single-node deployment. For multi-node, prefer PrismaLockHandler or
 * RedisLockHandler.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { LockHandler } from '@the-lattice-way/core';

export interface LocalLockHandlerOptions {
  /** Directory where lattice lock state is stored. */
  dataDir: string;
  /** Filename within dataDir. Default: 'locks.json'. */
  filename?: string;
}

interface LockRow {
  ownerId: string;
  expiresAt: number;
}

/**
 * File-backed lock handler. Reads the JSON file on every call; for low-traffic
 * locking (schedules, startup serialization) this is fine.
 */
export class LocalLockHandler implements LockHandler {
  readonly id = 'local-file';

  private readonly filePath: string;

  constructor(opts: LocalLockHandlerOptions) {
    this.filePath = path.join(opts.dataDir, opts.filename ?? 'locks.json');
  }

  async tryAcquire(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const now = Date.now();
    const locks = await this.readAll();
    const existing = locks[key];
    if (existing && existing.expiresAt > now) {
      return false;
    }
    locks[key] = { ownerId, expiresAt: now + ttlSec * 1000 };
    await this.writeAll(locks);
    return true;
  }

  async release(key: string, ownerId: string): Promise<void> {
    const locks = await this.readAll();
    const existing = locks[key];
    if (!existing || existing.ownerId !== ownerId) return;
    delete locks[key];
    await this.writeAll(locks);
  }

  async extend(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const now = Date.now();
    const locks = await this.readAll();
    const existing = locks[key];
    if (!existing || existing.expiresAt <= now || existing.ownerId !== ownerId) {
      return false;
    }
    existing.expiresAt = now + ttlSec * 1000;
    await this.writeAll(locks);
    return true;
  }

  async isLocked(key: string): Promise<boolean> {
    const locks = await this.readAll();
    const entry = locks[key];
    if (!entry) return false;
    return entry.expiresAt > Date.now();
  }

  private async readAll(): Promise<Record<string, LockRow>> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return JSON.parse(raw) as Record<string, LockRow>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
  }

  private async writeAll(locks: Record<string, LockRow>): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(locks, null, 2), 'utf8');
  }
}
