import { randomUUID } from '../internal/portable-crypto.js';
import type {
  Connection,
  ConnectionManager,
  ConnectionStatus,
  ConnectionStorage,
  ConnectionStored,
  CreateConnectionParams,
  CredentialEncryption,
  UpdateConnectionPartial,
} from './types.js';

export interface ConnectionManagerConfig {
  storage: ConnectionStorage;
  encryption: CredentialEncryption;
  /** Optional event emitter for `lattice.connection.*` events. */
  emit?: (event: string, payload: Record<string, unknown>) => void;
}

export class ConnectionManagerImpl<TCreds = unknown>
  implements ConnectionManager<TCreds>
{
  private readonly storage: ConnectionStorage;
  private readonly encryption: CredentialEncryption;
  private readonly emit?: (event: string, payload: Record<string, unknown>) => void;

  constructor(config: ConnectionManagerConfig) {
    this.storage = config.storage;
    this.encryption = config.encryption;
    this.emit = config.emit;
  }

  private async toConnection<T = TCreds>(row: ConnectionStored): Promise<Connection<T>> {
    const credentials = await this.encryption.decrypt<T>(row.credentialsCiphertext);
    const { credentialsCiphertext: _unused, ...rest } = row;
    return { ...rest, credentials };
  }

  async create(params: CreateConnectionParams): Promise<Connection<TCreds>> {
    const id = randomUUID();
    const now = new Date();
    const ciphertext = await this.encryption.encrypt(params.credentials);
    const row: ConnectionStored = {
      id,
      userId: params.userId,
      type: params.type,
      providerId: params.providerId,
      environment: params.environment,
      label: params.label,
      credentialsCiphertext: ciphertext,
      status: 'active',
      isDefault: params.isDefault ?? false,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
      metadata: params.metadata,
    };
    await this.storage.save(row);
    this.emit?.('lattice.connection.created', { id, userId: params.userId, type: params.type });
    return this.toConnection<TCreds>(row);
  }

  async update(id: string, partial: UpdateConnectionPartial): Promise<Connection<TCreds>> {
    const update: Record<string, unknown> = {};
    if (partial.label !== undefined) update.label = partial.label;
    if (partial.environment !== undefined) update.environment = partial.environment;
    if (partial.metadata !== undefined) update.metadata = partial.metadata;
    if (partial.isDefault !== undefined) update.isDefault = partial.isDefault;
    if (partial.credentials !== undefined) {
      update.credentialsCiphertext = await this.encryption.encrypt(partial.credentials);
    }
    const next = await this.storage.update(id, update);
    this.emit?.('lattice.connection.updated', { id });
    return this.toConnection<TCreds>(next);
  }

  async delete(id: string): Promise<void> {
    await this.storage.delete(id);
    this.emit?.('lattice.connection.deleted', { id });
  }

  async setActive(userId: string, type: string, id: string): Promise<void> {
    await this.storage.setActive(userId, type, id);
    this.emit?.('lattice.connection.active-changed', { userId, type, id });
  }

  async setStatus(id: string, status: ConnectionStatus): Promise<void> {
    await this.storage.update(id, { status });
    this.emit?.('lattice.connection.status-changed', { id, status });
  }

  async resolve(userId: string, type: string): Promise<Connection<TCreds> | null> {
    const row = await this.storage.findActive(userId, type);
    if (!row) return null;
    return this.toConnection<TCreds>(row);
  }

  async resolveById(id: string): Promise<Connection<TCreds> | null> {
    const row = await this.storage.findById(id);
    if (!row) return null;
    return this.toConnection<TCreds>(row);
  }

  async list(userId: string, type: string): Promise<Connection<TCreds>[]> {
    const rows = await this.storage.findByUser(userId, type);
    return Promise.all(rows.map((r) => this.toConnection<TCreds>(r)));
  }
}
