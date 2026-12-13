/**
 * File-backed subscription storage for local/single-node deployments.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  Subscription,
  SubscriptionStorage,
} from '@the-lattice-way/subscriptions';

export interface LocalSubscriptionStorageOptions {
  dataDir: string;
  filename?: string;
}

export class LocalSubscriptionStorage implements SubscriptionStorage {
  private readonly filePath: string;

  constructor(opts: LocalSubscriptionStorageOptions) {
    this.filePath = path.join(opts.dataDir, opts.filename ?? 'subscriptions.json');
  }

  async save(sub: Subscription): Promise<void> {
    const rows = await this.readAll();
    const idx = rows.findIndex((r) => r.id === sub.id);
    if (idx >= 0) rows[idx] = sub;
    else rows.push(sub);
    await this.writeAll(rows);
  }

  async update(id: string, partial: Partial<Subscription>): Promise<void> {
    const rows = await this.readAll();
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`Subscription "${id}" not found`);
    Object.assign(row, partial);
    await this.writeAll(rows);
  }

  async delete(id: string): Promise<void> {
    const rows = await this.readAll();
    await this.writeAll(rows.filter((r) => r.id !== id));
  }

  async findById(id: string): Promise<Subscription | null> {
    const rows = await this.readAll();
    return rows.find((r) => r.id === id) ?? null;
  }

  async findActive(): Promise<Subscription[]> {
    const rows = await this.readAll();
    return rows.filter((r) => !r.paused);
  }

  async findByFilters(filters: {
    subscriberId?: string;
    capabilityId?: string;
    target?: string;
  }): Promise<Subscription[]> {
    const rows = await this.readAll();
    return rows.filter(
      (r) =>
        (!filters.subscriberId || r.subscriberId === filters.subscriberId) &&
        (!filters.capabilityId || r.capabilityId === filters.capabilityId) &&
        (!filters.target || r.target === filters.target)
    );
  }

  async recordFire(id: string, firedAt: Date): Promise<void> {
    const rows = await this.readAll();
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    row.lastFiredAt = firedAt;
    row.fireCount += 1;
    await this.writeAll(rows);
  }

  private async readAll(): Promise<Subscription[]> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Subscription[];
      return parsed.map((r) => ({
        ...r,
        createdAt: new Date(r.createdAt),
        lastFiredAt: r.lastFiredAt ? new Date(r.lastFiredAt) : null,
      }));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  }

  private async writeAll(rows: Subscription[]): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(rows, null, 2), 'utf8');
  }
}
