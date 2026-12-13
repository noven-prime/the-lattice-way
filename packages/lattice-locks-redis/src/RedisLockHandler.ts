import type { LockHandler } from '@the-lattice-way/core';

/**
 * Minimal interface compatible with ioredis' `Redis` client so we don't force
 * a hard dependency on a specific ioredis major version.
 */
export interface RedisLike {
  set(
    key: string,
    value: string,
    ...args: Array<string | number>
  ): Promise<string | null>;
  eval(
    script: string,
    numkeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
  exists(key: string): Promise<number>;
}

export interface RedisLockHandlerOptions {
  client: RedisLike;
  /** Optional prefix so lattice locks don't collide with app keys. Default: 'lattice:lock:'. */
  keyPrefix?: string;
}

const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
else
  return 0
end
`;

const EXTEND_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
else
  return 0
end
`;

/**
 * Redis-backed lock handler using SET NX PX for acquisition and Lua scripts
 * for owner-guarded release and extend.
 */
export class RedisLockHandler implements LockHandler {
  readonly id = 'redis';

  private readonly client: RedisLike;
  private readonly keyPrefix: string;

  constructor(opts: RedisLockHandlerOptions) {
    this.client = opts.client;
    this.keyPrefix = opts.keyPrefix ?? 'lattice:lock:';
  }

  private k(key: string): string {
    return this.keyPrefix + key;
  }

  async tryAcquire(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const result = await this.client.set(
      this.k(key),
      ownerId,
      'PX',
      Math.max(1, Math.floor(ttlSec * 1000)),
      'NX'
    );
    return result === 'OK';
  }

  async release(key: string, ownerId: string): Promise<void> {
    await this.client.eval(RELEASE_SCRIPT, 1, this.k(key), ownerId);
  }

  async extend(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const result = await this.client.eval(
      EXTEND_SCRIPT,
      1,
      this.k(key),
      ownerId,
      Math.max(1, Math.floor(ttlSec * 1000))
    );
    return result === 1;
  }

  async isLocked(key: string): Promise<boolean> {
    const exists = await this.client.exists(this.k(key));
    return exists > 0;
  }
}
