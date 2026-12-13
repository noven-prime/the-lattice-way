/**
 * User-owned external credentials (broker accounts, SaaS OAuth tokens, API
 * keys). Credentials are encrypted at rest and decrypted only when resolved.
 */

export type ConnectionStatus = 'active' | 'inactive' | 'error' | 'expired';

export interface Connection<TCreds = unknown> {
  id: string;
  userId: string;
  type: string; // Connection type, e.g. 'broker', 'oauth-google'
  providerId: string; // Specific provider within type, e.g. 'alpaca', 'coinbase'
  environment?: string; // Optional, e.g. 'paper' | 'live'
  label?: string;
  credentials: TCreds; // Decrypted at resolution time only
  status: ConnectionStatus;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
  metadata?: Record<string, unknown>;
}

export type ConnectionStored = Omit<Connection, 'credentials'> & {
  credentialsCiphertext: string;
};

export interface ConnectionResolver<TCreds = unknown> {
  /** Resolve the active default connection for a user+type. */
  resolve(userId: string, type: string): Promise<Connection<TCreds> | null>;
  /** Resolve by id. */
  resolveById(id: string): Promise<Connection<TCreds> | null>;
  /** List all connections of a type for a user. */
  list(userId: string, type: string): Promise<Connection<TCreds>[]>;
}

export interface CreateConnectionParams {
  userId: string;
  type: string;
  providerId: string;
  environment?: string;
  label?: string;
  credentials: unknown; // Plaintext — manager encrypts
  isDefault?: boolean;
  metadata?: Record<string, unknown>;
}

export interface UpdateConnectionPartial {
  label?: string;
  environment?: string;
  metadata?: Record<string, unknown>;
  isDefault?: boolean;
  credentials?: unknown;
}

export interface ConnectionManager<TCreds = unknown>
  extends ConnectionResolver<TCreds> {
  create(params: CreateConnectionParams): Promise<Connection<TCreds>>;
  update(id: string, partial: UpdateConnectionPartial): Promise<Connection<TCreds>>;
  delete(id: string): Promise<void>;
  setActive(userId: string, type: string, id: string): Promise<void>;
  setStatus(id: string, status: ConnectionStatus): Promise<void>;
}

/**
 * Pluggable storage for connection rows. Ciphertext in, ciphertext out — the
 * manager wraps storage with encryption.
 */
export interface ConnectionStorage {
  save(row: ConnectionStored): Promise<void>;
  update(id: string, partial: Record<string, unknown>): Promise<ConnectionStored>;
  delete(id: string): Promise<void>;
  findById(id: string): Promise<ConnectionStored | null>;
  findActive(userId: string, type: string): Promise<ConnectionStored | null>;
  findByUser(userId: string, type?: string): Promise<ConnectionStored[]>;
  setActive(userId: string, type: string, id: string): Promise<void>;
}

/**
 * Symmetric encryption used to protect credentials at rest.
 */
export interface CredentialEncryption {
  encrypt(plaintext: unknown): Promise<string>;
  decrypt<T = unknown>(ciphertext: string): Promise<T>;
}
