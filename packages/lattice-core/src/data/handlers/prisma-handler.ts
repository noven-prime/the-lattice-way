/**
 * Prisma Data Handler
 *
 * DataHandler implementation using Prisma ORM.
 * Automatically applies scope filters and model prefixes.
 */

import type {
  DataHandler,
  CapabilityDataSchema,
  ScopeContext,
  CreateParams,
  FindOneParams,
  FindManyParams,
  UpdateParams,
  DeleteParams,
  TransactionContext,
} from '../../types/index.js';

/**
 * Prisma client interface (minimal required interface)
 */
interface PrismaClientLike {
  $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
  $queryRaw<T>(query: unknown): Promise<T>;
  [key: string]: unknown;
}

/**
 * Configuration for PrismaDataHandler
 */
export interface PrismaDataHandlerConfig {
  /** Prisma client instance */
  client: PrismaClientLike;
  /** Table prefix for Lattice models (default: 'lattice_') */
  tablePrefix?: string;
  /** Whether to auto-apply scope filters (default: true) */
  autoScope?: boolean;
}

/**
 * Prisma Data Handler
 *
 * Provides data access through Prisma ORM with automatic scoping.
 */
export class PrismaDataHandler implements DataHandler {
  readonly id = 'prisma';

  private readonly client: PrismaClientLike;
  private readonly tablePrefix: string;
  private readonly autoScope: boolean;
  private schemas: CapabilityDataSchema[] = [];

  constructor(config: PrismaDataHandlerConfig) {
    this.client = config.client;
    this.tablePrefix = config.tablePrefix ?? 'lattice_';
    this.autoScope = config.autoScope ?? true;
  }

  /**
   * Initialize with capability schemas
   */
  async initialize(schemas: CapabilityDataSchema[]): Promise<void> {
    this.schemas = schemas;
    // In a real implementation, this could validate that Prisma models exist
  }

  /**
   * Clean up resources
   */
  async cleanup(): Promise<void> {
    // Prisma client is typically managed externally
  }

  /**
   * Provision storage for a schema
   * Note: In practice, Prisma migrations handle this
   */
  async provision(schema: CapabilityDataSchema): Promise<void> {
    // Prisma schema provisioning is done via migrations
    console.log(`Schema provisioning for ${schema.version} would be handled by Prisma migrations`);
  }

  /**
   * Migrate data for a schema version
   * Note: In practice, Prisma migrations handle this
   */
  async migrate(schema: CapabilityDataSchema, fromVersion: string): Promise<void> {
    console.log(`Migration from ${fromVersion} to ${schema.version} would be handled by Prisma migrations`);
  }

  /**
   * Create a record
   */
  async create<T>(params: CreateParams, scope: ScopeContext): Promise<T> {
    const model = this.getModelDelegate(params.model);
    const data = this.applyScopeToData(params.data, scope);

    return model.create({ data }) as Promise<T>;
  }

  /**
   * Find a single record
   */
  async findOne<T>(params: FindOneParams, scope: ScopeContext): Promise<T | null> {
    const model = this.getModelDelegate(params.model);
    const where = this.applyScopeToWhere(params.where, scope);

    return model.findFirst({
      where,
      select: params.select,
      include: params.include,
    }) as Promise<T | null>;
  }

  /**
   * Find multiple records
   */
  async findMany<T>(params: FindManyParams, scope: ScopeContext): Promise<T[]> {
    const model = this.getModelDelegate(params.model);
    const where = this.applyScopeToWhere(params.where ?? {}, scope);

    return model.findMany({
      where,
      select: params.select,
      include: params.include,
      orderBy: params.orderBy,
      skip: params.skip,
      take: params.take,
    }) as Promise<T[]>;
  }

  /**
   * Update a record
   */
  async update<T>(params: UpdateParams, scope: ScopeContext): Promise<T> {
    const model = this.getModelDelegate(params.model);
    const where = this.applyScopeToWhere(params.where, scope);

    // First verify the record exists in scope
    const existing = await model.findFirst({ where });
    if (!existing) {
      throw new Error('Record not found or not accessible in current scope');
    }

    return model.update({
      where: params.where, // Use original where for unique constraint
      data: params.data,
    }) as Promise<T>;
  }

  /**
   * Delete a record
   */
  async delete(params: DeleteParams, scope: ScopeContext): Promise<void> {
    const model = this.getModelDelegate(params.model);
    const where = this.applyScopeToWhere(params.where, scope);

    // First verify the record exists in scope
    const existing = await model.findFirst({ where });
    if (!existing) {
      throw new Error('Record not found or not accessible in current scope');
    }

    await model.delete({ where: params.where });
  }

  /**
   * Execute operations in a transaction
   */
  async transaction<T>(
    fn: (tx: TransactionContext) => Promise<T>,
    scope: ScopeContext
  ): Promise<T> {
    return this.client.$transaction(async (prisma) => {
      const txContext = this.createTransactionContext(prisma as PrismaClientLike, scope);
      return fn(txContext);
    });
  }

  /**
   * Execute a raw query
   */
  async raw<T>(query: unknown, _scope: ScopeContext): Promise<T> {
    return this.client.$queryRaw<T>(query);
  }

  /**
   * Get the Prisma model delegate for a model name
   */
  private getModelDelegate(modelName: string): PrismaModelDelegate {
    // Convert model name to Prisma delegate name (camelCase)
    const delegateName = this.toCamelCase(modelName);
    const delegate = this.client[delegateName];

    if (!delegate || typeof delegate !== 'object') {
      throw new Error(`Prisma model "${delegateName}" not found`);
    }

    return delegate as PrismaModelDelegate;
  }

  /**
   * Apply scope to create/update data
   */
  private applyScopeToData(
    data: Record<string, unknown>,
    scope: ScopeContext
  ): Record<string, unknown> {
    if (!this.autoScope) return data;

    return {
      ...data,
      scopeType: scope.type,
      scopeId: scope.id,
    };
  }

  /**
   * Apply scope to where clause
   */
  private applyScopeToWhere(
    where: Record<string, unknown>,
    scope: ScopeContext
  ): Record<string, unknown> {
    if (!this.autoScope) return where;

    return {
      ...where,
      scopeType: scope.type,
      scopeId: scope.id,
    };
  }

  /**
   * Create a transaction context
   */
  private createTransactionContext(
    prisma: PrismaClientLike,
    scope: ScopeContext
  ): TransactionContext {
    const handler = new PrismaDataHandler({
      client: prisma,
      tablePrefix: this.tablePrefix,
      autoScope: this.autoScope,
    });

    return {
      create: <T>(params: CreateParams) => handler.create<T>(params, scope),
      findOne: <T>(params: FindOneParams) => handler.findOne<T>(params, scope),
      findMany: <T>(params: FindManyParams) => handler.findMany<T>(params, scope),
      update: <T>(params: UpdateParams) => handler.update<T>(params, scope),
      delete: (params: DeleteParams) => handler.delete(params, scope),
    };
  }

  /**
   * Convert a string to camelCase
   */
  private toCamelCase(str: string): string {
    // Handle prefixed model names like "system-admin_Connection"
    const parts = str.split('_');
    if (parts.length > 1) {
      // Take the last part (the actual model name)
      str = parts[parts.length - 1];
    }

    return str.charAt(0).toLowerCase() + str.slice(1);
  }
}

/**
 * Prisma model delegate interface
 */
interface PrismaModelDelegate {
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
  findFirst(args: {
    where?: Record<string, unknown>;
    select?: Record<string, boolean>;
    include?: Record<string, unknown>;
  }): Promise<unknown>;
  findMany(args: {
    where?: Record<string, unknown>;
    select?: Record<string, boolean>;
    include?: Record<string, unknown>;
    orderBy?: Record<string, unknown> | Record<string, unknown>[];
    skip?: number;
    take?: number;
  }): Promise<unknown[]>;
  update(args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }): Promise<unknown>;
  delete(args: { where: Record<string, unknown> }): Promise<unknown>;
}
