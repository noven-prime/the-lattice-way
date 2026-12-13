/**
 * Data Types
 *
 * Defines the structure for capability data schemas and data operations.
 */

/**
 * Supported field types for data models
 */
export type FieldType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'datetime'
  | 'json'
  | 'reference';

/**
 * Definition of a model field
 */
export interface FieldDefinition {
  /** Field name */
  name: string;
  /** Field type */
  type: FieldType;
  /** Whether the field is required */
  required?: boolean;
  /** Whether the field must be unique */
  unique?: boolean;
  /** Default value */
  default?: unknown;
  /** Whether the field is a list/array */
  list?: boolean;
  /** For reference type: the target model name */
  references?: string;
}

/**
 * Definition of a model relation
 */
export interface RelationDefinition {
  /** Relation name */
  name: string;
  /** Target model name */
  model: string;
  /** Foreign key field */
  field: string;
  /** Relation type */
  type: 'one' | 'many';
}

/**
 * Definition of a database index
 */
export interface IndexDefinition {
  /** Fields to index */
  fields: string[];
  /** Whether the index enforces uniqueness */
  unique?: boolean;
}

/**
 * Definition of a data model
 */
export interface ModelDefinition {
  /** Model name (PascalCase) */
  name: string;
  /** Model fields */
  fields: FieldDefinition[];
  /** Model relations */
  relations?: RelationDefinition[];
  /** Whether the model is scoped (auto-adds scopeType, scopeId) */
  scoped?: boolean;
}

/**
 * Data schema for a capability
 */
export interface CapabilityDataSchema {
  /** Schema version for migrations */
  version: string;
  /** Data models */
  models: ModelDefinition[];
  /** Database indexes */
  indexes?: IndexDefinition[];
  /** Seeder function names */
  seeders?: string[];
}

/**
 * Parameters for create operations
 */
export interface CreateParams {
  /** Model name */
  model: string;
  /** Data to create */
  data: Record<string, unknown>;
}

/**
 * Parameters for findOne operations
 */
export interface FindOneParams {
  /** Model name */
  model: string;
  /** Where clause */
  where: Record<string, unknown>;
  /** Fields to include */
  select?: Record<string, boolean>;
  /** Relations to include */
  include?: Record<string, boolean | Record<string, unknown>>;
}

/**
 * Parameters for findMany operations
 */
export interface FindManyParams {
  /** Model name */
  model: string;
  /** Where clause */
  where?: Record<string, unknown>;
  /** Fields to select */
  select?: Record<string, boolean>;
  /** Relations to include */
  include?: Record<string, boolean | Record<string, unknown>>;
  /** Ordering */
  orderBy?: Record<string, 'asc' | 'desc'> | Record<string, 'asc' | 'desc'>[];
  /** Pagination: skip */
  skip?: number;
  /** Pagination: take */
  take?: number;
}

/**
 * Parameters for update operations
 */
export interface UpdateParams {
  /** Model name */
  model: string;
  /** Where clause to identify record */
  where: Record<string, unknown>;
  /** Data to update */
  data: Record<string, unknown>;
}

/**
 * Parameters for delete operations
 */
export interface DeleteParams {
  /** Model name */
  model: string;
  /** Where clause to identify record */
  where: Record<string, unknown>;
}

/**
 * Transaction context for atomic operations
 */
export interface TransactionContext {
  create<T>(params: CreateParams): Promise<T>;
  findOne<T>(params: FindOneParams): Promise<T | null>;
  findMany<T>(params: FindManyParams): Promise<T[]>;
  update<T>(params: UpdateParams): Promise<T>;
  delete(params: DeleteParams): Promise<void>;
}

/**
 * Data handler interface - abstraction over storage backends
 */
export interface DataHandler {
  /** Handler identifier */
  id: string;

  /**
   * Initialize the handler with capability schemas
   */
  initialize(schemas: CapabilityDataSchema[]): Promise<void>;

  /**
   * Clean up handler resources
   */
  cleanup(): Promise<void>;

  /**
   * Provision storage for a capability schema
   */
  provision(schema: CapabilityDataSchema): Promise<void>;

  /**
   * Migrate data for a schema version
   */
  migrate(schema: CapabilityDataSchema, fromVersion: string): Promise<void>;

  /**
   * Create a record
   */
  create<T>(params: CreateParams, scope: ScopeContext): Promise<T>;

  /**
   * Find a single record
   */
  findOne<T>(params: FindOneParams, scope: ScopeContext): Promise<T | null>;

  /**
   * Find multiple records
   */
  findMany<T>(params: FindManyParams, scope: ScopeContext): Promise<T[]>;

  /**
   * Update a record
   */
  update<T>(params: UpdateParams, scope: ScopeContext): Promise<T>;

  /**
   * Delete a record
   */
  delete(params: DeleteParams, scope: ScopeContext): Promise<void>;

  /**
   * Execute operations in a transaction
   */
  transaction<T>(
    fn: (tx: TransactionContext) => Promise<T>,
    scope: ScopeContext
  ): Promise<T>;

  /**
   * Execute a raw query (handler-specific)
   */
  raw<T>(query: unknown, scope: ScopeContext): Promise<T>;
}

/**
 * Scope context for data operations
 */
export interface ScopeContext {
  type: string;
  id: string;
}

/**
 * Configuration for the data manager
 */
export interface DataManagerConfig {
  /** Default handler ID */
  defaultHandler: string;
  /** Available handlers */
  handlers: DataHandler[];
  /** Capability-specific handler overrides */
  handlerMapping?: Record<string, string>;
}
