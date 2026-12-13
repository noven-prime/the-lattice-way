/**
 * Azure Table Storage-backed lock handler for the Lattice framework.
 *
 * Uses a single Table with PartitionKey = 'lock' and RowKey = lock key. Owner
 * and expiry are stored as entity properties. Release and extend use ETag
 * optimistic concurrency to enforce owner semantics.
 */

import { TableClient } from '@azure/data-tables';
import type { LockHandler } from '@the-lattice-way/core';

export interface AzureStorageLockHandlerOptions {
  connectionString: string;
  /** Default: 'latticelocks'. */
  tableName?: string;
}

interface LockEntity {
  partitionKey: string;
  rowKey: string;
  ownerId: string;
  expiresAt: Date;
  etag?: string;
}

export class AzureStorageLockHandler implements LockHandler {
  readonly id = 'azure-table';

  private readonly table: TableClient;
  private readonly partitionKey = 'lock';
  private tableEnsured = false;

  constructor(opts: AzureStorageLockHandlerOptions) {
    this.table = TableClient.fromConnectionString(
      opts.connectionString,
      opts.tableName ?? 'latticelocks'
    );
  }

  private async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await this.table.createTable();
    this.tableEnsured = true;
  }

  private async getEntity(key: string): Promise<LockEntity | null> {
    try {
      const e = await this.table.getEntity<Record<string, unknown>>(
        this.partitionKey,
        key
      );
      return {
        partitionKey: this.partitionKey,
        rowKey: key,
        ownerId: String(e.ownerId ?? ''),
        expiresAt: new Date(String(e.expiresAt ?? 0)),
        etag: (e as { etag?: string }).etag,
      };
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 404) return null;
      throw err;
    }
  }

  async tryAcquire(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    await this.ensureTable();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSec * 1000);
    const existing = await this.getEntity(key);

    if (existing && existing.expiresAt > now) {
      return false;
    }

    try {
      if (existing) {
        await this.table.updateEntity(
          {
            partitionKey: this.partitionKey,
            rowKey: key,
            ownerId,
            expiresAt,
          },
          'Replace',
          { etag: existing.etag ?? '*' }
        );
      } else {
        await this.table.createEntity({
          partitionKey: this.partitionKey,
          rowKey: key,
          ownerId,
          expiresAt,
        });
      }
      return true;
    } catch (err) {
      // ETag mismatch or conflict on create — someone else acquired.
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 409 || code === 412) return false;
      throw err;
    }
  }

  async release(key: string, ownerId: string): Promise<void> {
    await this.ensureTable();
    const existing = await this.getEntity(key);
    if (!existing || existing.ownerId !== ownerId) return;
    try {
      await this.table.deleteEntity(this.partitionKey, key, {
        etag: existing.etag ?? '*',
      });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 412) return;
      throw err;
    }
  }

  async extend(key: string, ttlSec: number, ownerId: string): Promise<boolean> {
    await this.ensureTable();
    const now = new Date();
    const existing = await this.getEntity(key);
    if (!existing) return false;
    if (existing.expiresAt <= now) return false;
    if (existing.ownerId !== ownerId) return false;
    try {
      await this.table.updateEntity(
        {
          partitionKey: this.partitionKey,
          rowKey: key,
          ownerId,
          expiresAt: new Date(now.getTime() + ttlSec * 1000),
        },
        'Replace',
        { etag: existing.etag ?? '*' }
      );
      return true;
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 412) return false;
      throw err;
    }
  }

  async isLocked(key: string): Promise<boolean> {
    const existing = await this.getEntity(key);
    if (!existing) return false;
    return existing.expiresAt > new Date();
  }
}
