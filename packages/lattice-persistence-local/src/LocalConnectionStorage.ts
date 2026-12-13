/**
 * File-backed connection storage for local/single-node deployments.
 * Ciphertext is already encrypted by the ConnectionManager; this just persists.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  ConnectionStorage,
  ConnectionStored,
} from '@the-lattice-way/core';

export interface LocalConnectionStorageOptions {
  dataDir: string;
  /** Default: 'connections.json'. */
  filename?: string;
}

export class LocalConnectionStorage implements ConnectionStorage {
  private readonly filePath: string;

  constructor(opts: LocalConnectionStorageOptions) {
    this.filePath = path.join(opts.dataDir, opts.filename ?? 'connections.json');
  }

  async save(row: ConnectionStored): Promise<void> {
    const rows = await this.readAll();
    if (row.isDefault) {
      for (const r of rows) {
        if (r.userId === row.userId && r.type === row.type && r.id !== row.id) {
          r.isDefault = false;
        }
      }
    }
    const idx = rows.findIndex((r) => r.id === row.id);
    if (idx >= 0) rows[idx] = row;
    else rows.push(row);
    await this.writeAll(rows);
  }

  async update(id: string, partial: Record<string, unknown>): Promise<ConnectionStored> {
    const rows = await this.readAll();
    const existing = rows.find((r) => r.id === id);
    if (!existing) throw new Error(`Connection "${id}" not found`);
    Object.assign(existing, partial, { updatedAt: new Date() });
    if ((partial as { isDefault?: boolean }).isDefault === true) {
      for (const r of rows) {
        if (r.userId === existing.userId && r.type === existing.type && r.id !== id) {
          r.isDefault = false;
        }
      }
    }
    await this.writeAll(rows);
    return existing;
  }

  async delete(id: string): Promise<void> {
    const rows = await this.readAll();
    await this.writeAll(rows.filter((r) => r.id !== id));
  }

  async findById(id: string): Promise<ConnectionStored | null> {
    const rows = await this.readAll();
    return rows.find((r) => r.id === id) ?? null;
  }

  async findActive(userId: string, type: string): Promise<ConnectionStored | null> {
    const rows = await this.readAll();
    const candidates = rows.filter(
      (r) => r.userId === userId && r.type === type && r.status === 'active'
    );
    return candidates.find((r) => r.isDefault) ?? candidates[0] ?? null;
  }

  async findByUser(userId: string, type?: string): Promise<ConnectionStored[]> {
    const rows = await this.readAll();
    return rows.filter((r) => r.userId === userId && (!type || r.type === type));
  }

  async setActive(userId: string, type: string, id: string): Promise<void> {
    const rows = await this.readAll();
    for (const r of rows) {
      if (r.userId === userId && r.type === type) r.isDefault = r.id === id;
    }
    await this.writeAll(rows);
  }

  private async readAll(): Promise<ConnectionStored[]> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Array<Record<string, unknown>>;
      return parsed.map((r) => ({
        ...(r as unknown as ConnectionStored),
        createdAt: new Date(r.createdAt as string),
        updatedAt: new Date(r.updatedAt as string),
        lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt as string) : null,
      }));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  }

  private async writeAll(rows: ConnectionStored[]): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(rows, null, 2), 'utf8');
  }
}
