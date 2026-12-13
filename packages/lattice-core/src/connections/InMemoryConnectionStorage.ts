import type { ConnectionStorage, ConnectionStored } from './types.js';

export class InMemoryConnectionStorage implements ConnectionStorage {
  private readonly rows = new Map<string, ConnectionStored>();

  async save(row: ConnectionStored): Promise<void> {
    if (row.isDefault) {
      // Unset isDefault on any other connection of the same (user, type).
      for (const r of this.rows.values()) {
        if (r.userId === row.userId && r.type === row.type && r.id !== row.id && r.isDefault) {
          r.isDefault = false;
        }
      }
    }
    this.rows.set(row.id, { ...row });
  }

  async update(id: string, partial: Record<string, unknown>): Promise<ConnectionStored> {
    const existing = this.rows.get(id);
    if (!existing) throw new Error(`Connection "${id}" not found`);
    const next: ConnectionStored = {
      ...existing,
      ...partial,
      updatedAt: new Date(),
    } as ConnectionStored;
    if (next.isDefault) {
      for (const r of this.rows.values()) {
        if (r.userId === next.userId && r.type === next.type && r.id !== id && r.isDefault) {
          r.isDefault = false;
        }
      }
    }
    this.rows.set(id, next);
    return next;
  }

  async delete(id: string): Promise<void> {
    this.rows.delete(id);
  }

  async findById(id: string): Promise<ConnectionStored | null> {
    const r = this.rows.get(id);
    return r ? { ...r } : null;
  }

  async findActive(userId: string, type: string): Promise<ConnectionStored | null> {
    const candidates = Array.from(this.rows.values()).filter(
      (r) => r.userId === userId && r.type === type && r.status === 'active'
    );
    const primary = candidates.find((r) => r.isDefault) ?? candidates[0];
    return primary ? { ...primary } : null;
  }

  async findByUser(userId: string, type?: string): Promise<ConnectionStored[]> {
    return Array.from(this.rows.values())
      .filter((r) => r.userId === userId && (!type || r.type === type))
      .map((r) => ({ ...r }));
  }

  async setActive(userId: string, type: string, id: string): Promise<void> {
    for (const r of this.rows.values()) {
      if (r.userId === userId && r.type === type) {
        r.isDefault = r.id === id;
      }
    }
  }
}
