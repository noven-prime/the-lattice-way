import type { LockHandler } from './types.js';

/**
 * Minimal Prisma client shape the handler needs. Apps pass in their own
 * PrismaClient and we rely only on the `lattice_lock` model.
 */
export interface PrismaLockClient {
  lattice_lock: {
    findUnique(args: { where: { key: string } }): Promise<{
      key: string;
      ownerId: string;
      expiresAt: Date;
    } | null>;
    upsert(args: {
      where: { key: string };
      create: { key: string; ownerId: string; expiresAt: Date };
      update: { ownerId: string; expiresAt: Date };
    }): Promise<unknown>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    deleteMany(args: {
      where: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
  $transaction<T>(
    fn: (tx: PrismaLockClient) => Promise<T>,
    opts?: { isolationLevel?: string }
  ): Promise<T>;
}

export interface PrismaLockHandlerOptions {
  prisma: PrismaLockClient;
}

/**
 * Prisma-backed lock handler. Works against any RDBMS Prisma supports.
 *
 * Acquisition strategy: take row-level transaction, check TTL expiry, upsert.
 * Release and extend are owner-guarded updateMany calls — they only affect
 * rows where the ownerId matches.
 */
export class PrismaLockHandler implements LockHandler {
  readonly id = 'prisma';

  private readonly prisma: PrismaLockClient;

  constructor(opts: PrismaLockHandlerOptions) {
    this.prisma = opts.prisma;
  }

  async tryAcquire(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSec * 1000);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.lattice_lock.findUnique({ where: { key } });
      if (existing && existing.expiresAt > now) {
        return false;
      }
      await tx.lattice_lock.upsert({
        where: { key },
        create: { key, ownerId, expiresAt },
        update: { ownerId, expiresAt },
      });
      return true;
    });
  }

  async release(key: string, ownerId: string): Promise<void> {
    await this.prisma.lattice_lock.deleteMany({
      where: { key, ownerId },
    });
  }

  async extend(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.lattice_lock.updateMany({
      where: { key, ownerId, expiresAt: { gt: now } },
      data: { expiresAt: new Date(now.getTime() + ttlSec * 1000) },
    });
    return result.count > 0;
  }

  async isLocked(key: string): Promise<boolean> {
    const entry = await this.prisma.lattice_lock.findUnique({ where: { key } });
    if (!entry) return false;
    return entry.expiresAt > new Date();
  }
}
