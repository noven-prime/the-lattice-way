/**
 * Data Context
 *
 * Provides scoped data access for capability services.
 * Automatically applies scope filters to all operations.
 */

import type {
  DataHandler,
  ScopeContext,
  CreateParams,
  FindOneParams,
  FindManyParams,
  UpdateParams,
  DeleteParams,
  TransactionContext,
} from '../types/index.js';

/**
 * Data Context
 *
 * A scoped data access layer for capability services.
 * All operations are automatically scoped to the current context.
 */
export class DataContext {
  constructor(
    private readonly capabilityId: string,
    private readonly handler: DataHandler,
    private readonly getScopeContext: () => ScopeContext
  ) {}

  /**
   * Get the current scope context
   */
  private getScope(): ScopeContext {
    return this.getScopeContext();
  }

  /**
   * Create a record
   *
   * @example
   * ```ts
   * const connection = await this.data.create<Connection>('Connection', {
   *   id: crypto.randomUUID(),
   *   provider: 'quickbooks',
   *   status: 'pending',
   * });
   * ```
   */
  async create<T>(model: string, data: Record<string, unknown>): Promise<T> {
    return this.handler.create<T>(
      { model: this.prefixModel(model), data },
      this.getScope()
    );
  }

  /**
   * Find a single record
   *
   * @example
   * ```ts
   * const connection = await this.data.findOne<Connection>('Connection', {
   *   where: { id: connectionId },
   * });
   * ```
   */
  async findOne<T>(
    model: string,
    options: Omit<FindOneParams, 'model'> | Record<string, unknown>
  ): Promise<T | null> {
    // Handle both full params and shorthand where
    let params: FindOneParams;
    if ('where' in options) {
      params = {
        model: this.prefixModel(model),
        where: options.where as Record<string, unknown>,
        select: (options as Omit<FindOneParams, 'model'>).select,
        include: (options as Omit<FindOneParams, 'model'>).include,
      };
    } else {
      params = { model: this.prefixModel(model), where: options as Record<string, unknown> };
    }

    return this.handler.findOne<T>(params, this.getScope());
  }

  /**
   * Find multiple records
   *
   * @example
   * ```ts
   * const transactions = await this.data.findMany<Transaction>('Transaction', {
   *   where: { connectionId },
   *   orderBy: { transactionDate: 'desc' },
   *   take: 100,
   * });
   * ```
   */
  async findMany<T>(
    model: string,
    options?: Omit<FindManyParams, 'model'>
  ): Promise<T[]> {
    return this.handler.findMany<T>(
      { model: this.prefixModel(model), ...options },
      this.getScope()
    );
  }

  /**
   * Update a record
   *
   * @example
   * ```ts
   * const updated = await this.data.update<Connection>('Connection', {
   *   where: { id: connectionId },
   *   data: { status: 'active', lastSyncAt: new Date() },
   * });
   * ```
   */
  async update<T>(
    model: string,
    options: Omit<UpdateParams, 'model'>
  ): Promise<T> {
    return this.handler.update<T>(
      { model: this.prefixModel(model), ...options },
      this.getScope()
    );
  }

  /**
   * Delete a record
   *
   * @example
   * ```ts
   * await this.data.delete('Connection', { where: { id: connectionId } });
   * ```
   */
  async delete(
    model: string,
    options: Omit<DeleteParams, 'model'>
  ): Promise<void> {
    return this.handler.delete(
      { model: this.prefixModel(model), ...options },
      this.getScope()
    );
  }

  /**
   * Execute operations in a transaction
   *
   * @example
   * ```ts
   * const result = await this.data.transaction(async (tx) => {
   *   const connection = await tx.create('Connection', { ... });
   *   const transactions = await tx.findMany('Transaction', { ... });
   *   return { connection, transactions };
   * });
   * ```
   */
  async transaction<T>(
    fn: (tx: ScopedTransactionContext) => Promise<T>
  ): Promise<T> {
    return this.handler.transaction<T>(async (tx) => {
      const scopedTx = new ScopedTransactionContext(
        tx,
        this.capabilityId,
        this.prefixModel.bind(this)
      );
      return fn(scopedTx);
    }, this.getScope());
  }

  /**
   * Execute a raw query (handler-specific)
   */
  async raw<T>(query: unknown): Promise<T> {
    return this.handler.raw<T>(query, this.getScope());
  }

  /**
   * Count records matching criteria
   */
  async count(
    model: string,
    where?: Record<string, unknown>
  ): Promise<number> {
    const records = await this.findMany(model, { where });
    return records.length;
  }

  /**
   * Check if a record exists
   */
  async exists(
    model: string,
    where: Record<string, unknown>
  ): Promise<boolean> {
    const record = await this.findOne(model, { where });
    return record !== null;
  }

  /**
   * Find a record or throw if not found
   */
  async findOneOrThrow<T>(
    model: string,
    options: Omit<FindOneParams, 'model'> | Record<string, unknown>
  ): Promise<T> {
    const record = await this.findOne<T>(model, options);
    if (!record) {
      throw new Error(`${model} not found`);
    }
    return record;
  }

  /**
   * Upsert a record (create or update)
   */
  async upsert<T>(
    model: string,
    options: {
      where: Record<string, unknown>;
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }
  ): Promise<T> {
    const existing = await this.findOne<T>(model, { where: options.where });
    if (existing) {
      return this.update<T>(model, {
        where: options.where,
        data: options.update,
      });
    }
    return this.create<T>(model, options.create);
  }

  /**
   * Prefix a model name with capability ID for namespacing
   */
  private prefixModel(model: string): string {
    return `${this.capabilityId}_${model}`;
  }
}

/**
 * Transaction context with scoping
 */
class ScopedTransactionContext {
  constructor(
    private readonly tx: TransactionContext,
    private readonly capabilityId: string,
    private readonly prefixModel: (model: string) => string
  ) {}

  async create<T>(model: string, data: Record<string, unknown>): Promise<T> {
    return this.tx.create<T>({ model: this.prefixModel(model), data });
  }

  async findOne<T>(
    model: string,
    options: Omit<FindOneParams, 'model'>
  ): Promise<T | null> {
    return this.tx.findOne<T>({ model: this.prefixModel(model), ...options });
  }

  async findMany<T>(
    model: string,
    options?: Omit<FindManyParams, 'model'>
  ): Promise<T[]> {
    return this.tx.findMany<T>({ model: this.prefixModel(model), ...options });
  }

  async update<T>(
    model: string,
    options: Omit<UpdateParams, 'model'>
  ): Promise<T> {
    return this.tx.update<T>({ model: this.prefixModel(model), ...options });
  }

  async delete(model: string, options: Omit<DeleteParams, 'model'>): Promise<void> {
    return this.tx.delete({ model: this.prefixModel(model), ...options });
  }
}
