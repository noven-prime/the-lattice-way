import type { Subscription, SubscriptionStorage } from '../types.js';

export interface PrismaSubscriptionClient {
  lattice_subscription: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<unknown>;
    delete(args: { where: { id: string } }): Promise<unknown>;
    findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null>;
    findMany(args?: {
      where?: Record<string, unknown>;
    }): Promise<Array<Record<string, unknown>>>;
  };
}

function rowToSub(r: Record<string, unknown>): Subscription {
  return {
    id: String(r.id),
    subscriberId: String(r.subscriberId),
    capabilityId: String(r.capabilityId),
    target: String(r.target),
    condition: JSON.parse(String(r.condition ?? '{}')),
    delivery: JSON.parse(String(r.delivery ?? '{}')),
    expiration: JSON.parse(String(r.expiration ?? '{}')),
    paused: Boolean(r.paused),
    createdAt: new Date(r.createdAt as string | Date),
    lastFiredAt: r.lastFiredAt ? new Date(r.lastFiredAt as string | Date) : null,
    fireCount: Number(r.fireCount ?? 0),
    metadata: r.metadata ? JSON.parse(String(r.metadata)) : undefined,
  };
}

function subToData(sub: Subscription): Record<string, unknown> {
  return {
    id: sub.id,
    subscriberId: sub.subscriberId,
    capabilityId: sub.capabilityId,
    target: sub.target,
    condition: JSON.stringify(sub.condition),
    delivery: JSON.stringify(sub.delivery),
    expiration: JSON.stringify(sub.expiration),
    paused: sub.paused,
    createdAt: sub.createdAt,
    lastFiredAt: sub.lastFiredAt,
    fireCount: sub.fireCount,
    metadata: sub.metadata ? JSON.stringify(sub.metadata) : null,
  };
}

export interface PrismaSubscriptionStorageOptions {
  prisma: PrismaSubscriptionClient;
}

export class PrismaSubscriptionStorage implements SubscriptionStorage {
  private readonly prisma: PrismaSubscriptionClient;

  constructor(opts: PrismaSubscriptionStorageOptions) {
    this.prisma = opts.prisma;
  }

  async save(sub: Subscription): Promise<void> {
    await this.prisma.lattice_subscription.create({ data: subToData(sub) });
  }

  async update(id: string, partial: Partial<Subscription>): Promise<void> {
    const data: Record<string, unknown> = {};
    for (const k of Object.keys(partial)) {
      const v = (partial as Record<string, unknown>)[k];
      if (k === 'condition' || k === 'delivery' || k === 'expiration' || k === 'metadata') {
        data[k] = v ? JSON.stringify(v) : null;
      } else {
        data[k] = v;
      }
    }
    await this.prisma.lattice_subscription.update({ where: { id }, data });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.lattice_subscription.delete({ where: { id } });
  }

  async findById(id: string): Promise<Subscription | null> {
    const r = await this.prisma.lattice_subscription.findUnique({ where: { id } });
    return r ? rowToSub(r) : null;
  }

  async findActive(): Promise<Subscription[]> {
    const rows = await this.prisma.lattice_subscription.findMany({ where: { paused: false } });
    return rows.map(rowToSub);
  }

  async findByFilters(filters: {
    subscriberId?: string;
    capabilityId?: string;
    target?: string;
  }): Promise<Subscription[]> {
    const where: Record<string, unknown> = {};
    if (filters.subscriberId) where.subscriberId = filters.subscriberId;
    if (filters.capabilityId) where.capabilityId = filters.capabilityId;
    if (filters.target) where.target = filters.target;
    const rows = await this.prisma.lattice_subscription.findMany({ where });
    return rows.map(rowToSub);
  }

  async recordFire(id: string, firedAt: Date): Promise<void> {
    const r = await this.prisma.lattice_subscription.findUnique({ where: { id } });
    if (!r) return;
    await this.prisma.lattice_subscription.update({
      where: { id },
      data: {
        lastFiredAt: firedAt,
        fireCount: Number(r.fireCount ?? 0) + 1,
      },
    });
  }
}
