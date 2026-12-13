/**
 * Data Manager
 *
 * Orchestrates data handlers and provides capability-specific data contexts.
 */

import type {
  DataHandler,
  DataManagerConfig,
  CapabilityDataSchema,
  ScopeContext,
} from '../types/index.js';
import { DataContext } from './data-context.js';

/**
 * Data Manager
 *
 * Central orchestrator for data handlers.
 * Routes data operations to appropriate handlers based on capability configuration.
 */
export class DataManager {
  private readonly handlers: Map<string, DataHandler> = new Map();
  private readonly handlerMapping: Map<string, string> = new Map();
  private readonly defaultHandlerId: string;
  private readonly schemas: Map<string, CapabilityDataSchema> = new Map();

  constructor(config: DataManagerConfig) {
    this.defaultHandlerId = config.defaultHandler;

    // Register handlers
    for (const handler of config.handlers) {
      this.handlers.set(handler.id, handler);
    }

    // Set up capability-specific mappings
    if (config.handlerMapping) {
      for (const [capabilityId, handlerId] of Object.entries(
        config.handlerMapping
      )) {
        this.handlerMapping.set(capabilityId, handlerId);
      }
    }

    // Validate default handler exists
    if (!this.handlers.has(this.defaultHandlerId)) {
      throw new Error(
        `Default data handler "${this.defaultHandlerId}" is not registered`
      );
    }
  }

  /**
   * Initialize all handlers with registered schemas
   */
  async initialize(): Promise<void> {
    const schemasArray = Array.from(this.schemas.values());
    for (const handler of this.handlers.values()) {
      await handler.initialize(schemasArray);
    }
  }

  /**
   * Clean up all handlers
   */
  async cleanup(): Promise<void> {
    for (const handler of this.handlers.values()) {
      await handler.cleanup();
    }
  }

  /**
   * Register a capability's data schema
   */
  registerSchema(capabilityId: string, schema: CapabilityDataSchema): void {
    this.schemas.set(capabilityId, schema);
  }

  /**
   * Unregister a capability's data schema
   */
  unregisterSchema(capabilityId: string): void {
    this.schemas.delete(capabilityId);
  }

  /**
   * Get the handler for a capability
   */
  getHandler(capabilityId: string): DataHandler {
    const handlerId =
      this.handlerMapping.get(capabilityId) ?? this.defaultHandlerId;
    const handler = this.handlers.get(handlerId);

    if (!handler) {
      throw new Error(`Data handler "${handlerId}" not found`);
    }

    return handler;
  }

  /**
   * Create a data context for a capability
   */
  createContext(
    capabilityId: string,
    getScopeContext: () => ScopeContext
  ): DataContext {
    const handler = this.getHandler(capabilityId);
    return new DataContext(capabilityId, handler, getScopeContext);
  }

  /**
   * Get all registered handlers
   */
  getHandlers(): Map<string, DataHandler> {
    return new Map(this.handlers);
  }

  /**
   * Check if a handler is registered
   */
  hasHandler(handlerId: string): boolean {
    return this.handlers.has(handlerId);
  }

  /**
   * Get all registered schemas
   */
  getSchemas(): Map<string, CapabilityDataSchema> {
    return new Map(this.schemas);
  }

  /**
   * Provision storage for a capability
   */
  async provision(capabilityId: string): Promise<void> {
    const schema = this.schemas.get(capabilityId);
    if (!schema) {
      throw new Error(`No schema registered for capability "${capabilityId}"`);
    }

    const handler = this.getHandler(capabilityId);
    await handler.provision(schema);
  }

  /**
   * Migrate data for a capability
   */
  async migrate(capabilityId: string, fromVersion: string): Promise<void> {
    const schema = this.schemas.get(capabilityId);
    if (!schema) {
      throw new Error(`No schema registered for capability "${capabilityId}"`);
    }

    const handler = this.getHandler(capabilityId);
    await handler.migrate(schema, fromVersion);
  }
}

/**
 * Create a no-op data manager for testing or when no data layer is needed
 */
export function createNoopDataManager(): DataManager {
  const noopHandler: DataHandler = {
    id: 'noop',
    initialize: async () => {},
    cleanup: async () => {},
    provision: async () => {},
    migrate: async () => {},
    create: async () => ({} as never),
    findOne: async () => null,
    findMany: async () => [],
    update: async () => ({} as never),
    delete: async () => {},
    transaction: async (fn) => fn({
      create: async () => ({} as never),
      findOne: async () => null,
      findMany: async () => [],
      update: async () => ({} as never),
      delete: async () => {},
    }),
    raw: async () => ({} as never),
  };

  return new DataManager({
    defaultHandler: 'noop',
    handlers: [noopHandler],
  });
}
