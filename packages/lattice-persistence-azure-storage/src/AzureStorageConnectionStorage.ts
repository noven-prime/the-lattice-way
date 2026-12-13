/**
 * Azure Blob + Table Storage-backed connection storage.
 *
 * Metadata rows live in a Table (indexed by userId+type for fast active lookup).
 * Ciphertext lives as blobs so large OAuth payloads don't bloat the table.
 */

import {
  BlobServiceClient,
  ContainerClient,
} from '@azure/storage-blob';
import { TableClient, odata } from '@azure/data-tables';
import type {
  ConnectionStorage,
  ConnectionStored,
} from '@the-lattice-way/core';

export interface AzureStorageConnectionStorageOptions {
  connectionString: string;
  /** Default: 'lattice-connections'. */
  blobContainer?: string;
  /** Default: 'latticeconnections'. */
  tableName?: string;
}

export class AzureStorageConnectionStorage implements ConnectionStorage {
  private readonly container: ContainerClient;
  private readonly table: TableClient;
  private ensured = false;

  constructor(opts: AzureStorageConnectionStorageOptions) {
    const blob = BlobServiceClient.fromConnectionString(opts.connectionString);
    this.container = blob.getContainerClient(opts.blobContainer ?? 'lattice-connections');
    this.table = TableClient.fromConnectionString(
      opts.connectionString,
      opts.tableName ?? 'latticeconnections'
    );
  }

  private async ensure(): Promise<void> {
    if (this.ensured) return;
    await this.container.createIfNotExists();
    await this.table.createTable();
    this.ensured = true;
  }

  private blobName(id: string): string {
    return `${id}.txt`;
  }

  private partitionKey(userId: string, type: string): string {
    return `${userId}|${type}`;
  }

  private entityFromRow(row: ConnectionStored): {
    partitionKey: string;
    rowKey: string;
    [key: string]: unknown;
  } {
    return {
      partitionKey: this.partitionKey(row.userId, row.type),
      rowKey: row.id,
      userId: row.userId,
      type: row.type,
      providerId: row.providerId,
      environment: row.environment ?? '',
      label: row.label ?? '',
      status: row.status,
      isDefault: row.isDefault,
      metadata: row.metadata ? JSON.stringify(row.metadata) : '',
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      lastUsedAt: row.lastUsedAt,
    };
  }

  private rowFromEntity(e: Record<string, unknown>, ciphertext: string): ConnectionStored {
    return {
      id: String(e.rowKey),
      userId: String(e.userId),
      type: String(e.type),
      providerId: String(e.providerId),
      environment: (e.environment as string) || undefined,
      label: (e.label as string) || undefined,
      status: e.status as ConnectionStored['status'],
      isDefault: Boolean(e.isDefault),
      credentialsCiphertext: ciphertext,
      createdAt: new Date(e.createdAt as string | Date),
      updatedAt: new Date(e.updatedAt as string | Date),
      lastUsedAt: e.lastUsedAt ? new Date(e.lastUsedAt as string | Date) : null,
      metadata: (e.metadata as string)
        ? (JSON.parse(e.metadata as string) as Record<string, unknown>)
        : undefined,
    };
  }

  async save(row: ConnectionStored): Promise<void> {
    await this.ensure();
    if (row.isDefault) {
      const pk = this.partitionKey(row.userId, row.type);
      const entities = this.table.listEntities<Record<string, unknown>>({
        queryOptions: { filter: odata`PartitionKey eq ${pk} and isDefault eq ${true}` },
      });
      for await (const e of entities) {
        if (e.rowKey !== row.id) {
          await this.table.updateEntity(
            { partitionKey: pk, rowKey: String(e.rowKey), isDefault: false },
            'Merge'
          );
        }
      }
    }
    await this.container.getBlockBlobClient(this.blobName(row.id)).upload(
      row.credentialsCiphertext,
      Buffer.byteLength(row.credentialsCiphertext)
    );
    await this.table.upsertEntity(this.entityFromRow(row), 'Replace');
  }

  async update(id: string, partial: Record<string, unknown>): Promise<ConnectionStored> {
    await this.ensure();
    const existing = await this.findById(id);
    if (!existing) throw new Error(`Connection "${id}" not found`);
    const next: ConnectionStored = { ...existing, ...partial, updatedAt: new Date() } as ConnectionStored;
    if ('credentialsCiphertext' in partial) {
      await this.container.getBlockBlobClient(this.blobName(id)).upload(
        next.credentialsCiphertext,
        Buffer.byteLength(next.credentialsCiphertext)
      );
    }
    if (partial.isDefault === true) {
      const pk = this.partitionKey(next.userId, next.type);
      const entities = this.table.listEntities<Record<string, unknown>>({
        queryOptions: { filter: odata`PartitionKey eq ${pk} and isDefault eq ${true}` },
      });
      for await (const e of entities) {
        if (e.rowKey !== id) {
          await this.table.updateEntity(
            { partitionKey: pk, rowKey: String(e.rowKey), isDefault: false },
            'Merge'
          );
        }
      }
    }
    await this.table.upsertEntity(this.entityFromRow(next), 'Replace');
    return next;
  }

  async delete(id: string): Promise<void> {
    await this.ensure();
    const existing = await this.findById(id);
    if (!existing) return;
    await this.container.getBlockBlobClient(this.blobName(id)).deleteIfExists();
    await this.table.deleteEntity(this.partitionKey(existing.userId, existing.type), id);
  }

  async findById(id: string): Promise<ConnectionStored | null> {
    await this.ensure();
    const entities = this.table.listEntities<Record<string, unknown>>({
      queryOptions: { filter: odata`RowKey eq ${id}` },
    });
    for await (const e of entities) {
      const ciphertext = await this.readBlob(id);
      return this.rowFromEntity(e, ciphertext);
    }
    return null;
  }

  async findActive(userId: string, type: string): Promise<ConnectionStored | null> {
    await this.ensure();
    const pk = this.partitionKey(userId, type);
    const defaults = this.table.listEntities<Record<string, unknown>>({
      queryOptions: {
        filter: odata`PartitionKey eq ${pk} and status eq ${'active'} and isDefault eq ${true}`,
      },
    });
    for await (const e of defaults) {
      return this.rowFromEntity(e, await this.readBlob(String(e.rowKey)));
    }
    const fallback = this.table.listEntities<Record<string, unknown>>({
      queryOptions: { filter: odata`PartitionKey eq ${pk} and status eq ${'active'}` },
    });
    for await (const e of fallback) {
      return this.rowFromEntity(e, await this.readBlob(String(e.rowKey)));
    }
    return null;
  }

  async findByUser(userId: string, type?: string): Promise<ConnectionStored[]> {
    await this.ensure();
    const filter = type
      ? odata`PartitionKey eq ${this.partitionKey(userId, type)}`
      : odata`userId eq ${userId}`;
    const entities = this.table.listEntities<Record<string, unknown>>({
      queryOptions: { filter },
    });
    const rows: ConnectionStored[] = [];
    for await (const e of entities) {
      rows.push(this.rowFromEntity(e, await this.readBlob(String(e.rowKey))));
    }
    return rows;
  }

  async setActive(userId: string, type: string, id: string): Promise<void> {
    await this.ensure();
    const pk = this.partitionKey(userId, type);
    const entities = this.table.listEntities<Record<string, unknown>>({
      queryOptions: { filter: odata`PartitionKey eq ${pk}` },
    });
    for await (const e of entities) {
      await this.table.updateEntity(
        { partitionKey: pk, rowKey: String(e.rowKey), isDefault: e.rowKey === id },
        'Merge'
      );
    }
  }

  private async readBlob(id: string): Promise<string> {
    const client = this.container.getBlockBlobClient(this.blobName(id));
    const buf = await client.downloadToBuffer();
    return buf.toString('utf8');
  }
}
