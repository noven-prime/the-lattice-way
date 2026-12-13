import type { Subscription, SubscriptionStorage } from '../types.js';

export class InMemorySubscriptionStorage implements SubscriptionStorage {
  private readonly rows = new Map<string, Subscription>();

  async save(sub: Subscription): Promise<void> {
    this.rows.set(sub.id, { ...sub });
  }

  async update(id: string, partial: Partial<Subscription>): Promise<void> {
    const existing = this.rows.get(id);
    if (!existing) throw new Error(`Subscription "${id}" not found`);
    this.rows.set(id, { ...existing, ...partial });
  }

  async delete(id: string): Promise<void> {
    this.rows.delete(id);
  }

  async findById(id: string): Promise<Subscription | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async findActive(): Promise<Subscription[]> {
    return Array.from(this.rows.values())
      .filter((r) => !r.paused)
      .map((r) => ({ ...r }));
  }

  async findByFilters(filters: {
    subscriberId?: string;
    capabilityId?: string;
    target?: string;
  }): Promise<Subscription[]> {
    return Array.from(this.rows.values())
      .filter(
        (r) =>
          (!filters.subscriberId || r.subscriberId === filters.subscriberId) &&
          (!filters.capabilityId || r.capabilityId === filters.capabilityId) &&
          (!filters.target || r.target === filters.target)
      )
      .map((r) => ({ ...r }));
  }

  async recordFire(id: string, firedAt: Date): Promise<void> {
    const row = this.rows.get(id);
    if (!row) return;
    row.lastFiredAt = firedAt;
    row.fireCount += 1;
  }
}
