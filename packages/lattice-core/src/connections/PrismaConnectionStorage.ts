import type { ConnectionStorage, ConnectionStored } from './types.js';

export interface PrismaConnectionClient {
  lattice_connection: {
    create(args: { data: Record<string, unknown> }): Promise<Record<string, unknown>>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<Record<string, unknown>>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    delete(args: { where: { id: string } }): Promise<unknown>;
    findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null>;
    findFirst(args: { where: Record<string, unknown> }): Promise<Record<string, unknown> | null>;
    findMany(args?: { where?: Record<string, unknown> }): Promise<Array<Record<string, unknown>>>;
  };
}

export interface PrismaConnectionStorageOptions {
  prisma: PrismaConnectionClient;
}

function rowToStored(r: Record<string, unknown>): ConnectionStored {
  return {
    id: String(r.id),
    userId: String(r.userId),
    type: String(r.type),
    providerId: String(r.providerId),
    environment: (r.environment as string | null) ?? undefined,
    label: (r.label as string | null) ?? undefined,
    status: (r.status as ConnectionStored['status']) ?? 'active',
    isDefault: Boolean(r.isDefault),
    credentialsCiphertext: String(r.credentialsCiphertext),
    createdAt: new Date(r.createdAt as string | Date),
    updatedAt: new Date(r.updatedAt as string | Date),
    lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt as string | Date) : null,
    metadata: (r.metadata as Record<string, unknown> | null) ?? undefined,
  };
}

export class PrismaConnectionStorage implements ConnectionStorage {
  private readonly prisma: PrismaConnectionClient;

  constructor(opts: PrismaConnectionStorageOptions) {
    this.prisma = opts.prisma;
  }

  async save(row: ConnectionStored): Promise<void> {
    if (row.isDefault) {
      await this.prisma.lattice_connection.updateMany({
        where: {
          userId: row.userId,
          type: row.type,
          NOT: { id: row.id },
        },
        data: { isDefault: false },
      });
    }
    await this.prisma.lattice_connection.create({
      data: {
        id: row.id,
        userId: row.userId,
        type: row.type,
        providerId: row.providerId,
        environment: row.environment ?? null,
        label: row.label ?? null,
        credentialsCiphertext: row.credentialsCiphertext,
        status: row.status,
        isDefault: row.isDefault,
        metadata: row.metadata ? JSON.stringify(row.metadata) : null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        lastUsedAt: row.lastUsedAt,
      },
    });
  }

  async update(id: string, partial: Record<string, unknown>): Promise<ConnectionStored> {
    const data: Record<string, unknown> = { ...partial, updatedAt: new Date() };
    if ('metadata' in partial && partial.metadata) {
      data.metadata = JSON.stringify(partial.metadata);
    }
    const updated = await this.prisma.lattice_connection.update({
      where: { id },
      data,
    });
    if (partial.isDefault === true) {
      const u = updated as unknown as { userId: string; type: string };
      await this.prisma.lattice_connection.updateMany({
        where: { userId: u.userId, type: u.type, NOT: { id } },
        data: { isDefault: false },
      });
    }
    return rowToStored(updated);
  }

  async delete(id: string): Promise<void> {
    await this.prisma.lattice_connection.delete({ where: { id } });
  }

  async findById(id: string): Promise<ConnectionStored | null> {
    const r = await this.prisma.lattice_connection.findUnique({ where: { id } });
    return r ? rowToStored(r) : null;
  }

  async findActive(userId: string, type: string): Promise<ConnectionStored | null> {
    const r = await this.prisma.lattice_connection.findFirst({
      where: { userId, type, status: 'active', isDefault: true },
    });
    if (r) return rowToStored(r);
    const fallback = await this.prisma.lattice_connection.findFirst({
      where: { userId, type, status: 'active' },
    });
    return fallback ? rowToStored(fallback) : null;
  }

  async findByUser(userId: string, type?: string): Promise<ConnectionStored[]> {
    const rows = await this.prisma.lattice_connection.findMany({
      where: type ? { userId, type } : { userId },
    });
    return rows.map(rowToStored);
  }

  async setActive(userId: string, type: string, id: string): Promise<void> {
    await this.prisma.lattice_connection.updateMany({
      where: { userId, type, NOT: { id } },
      data: { isDefault: false },
    });
    await this.prisma.lattice_connection.update({
      where: { id },
      data: { isDefault: true },
    });
  }
}
