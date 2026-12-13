/**
 * Prisma Action Data Handler
 *
 * Creates an ActionDataHandler from a Prisma client for use with LatticeRuntime.
 * This allows action execute functions to access data through the context.data interface.
 */

import type { ActionDataHandler } from '../../actions/types.js';

/**
 * Prisma client interface (minimal required interface)
 */
interface PrismaClientLike {
  [key: string]: unknown;
}

/**
 * Configuration for creating a Prisma ActionDataHandler
 */
export interface PrismaActionDataHandlerConfig {
  /** Prisma client instance */
  client: PrismaClientLike;
}

/**
 * Create an ActionDataHandler from a Prisma client.
 *
 * This adapter wraps a Prisma client to provide the ActionDataHandler interface
 * expected by action execute functions in LatticeRuntime.
 *
 * @example
 * ```typescript
 * import { PrismaClient } from '@prisma/client';
 * const prisma = new PrismaClient();
 * import { createPrismaActionDataHandler } from '@the-lattice-way/core/headless';
 *
 * const dataHandler = createPrismaActionDataHandler({ client: prisma });
 *
 * const runtime = new LatticeRuntime({
 *   config: latticeConfig,
 *   dataHandler,
 * });
 * ```
 */
export function createPrismaActionDataHandler(
  config: PrismaActionDataHandlerConfig
): ActionDataHandler {
  const { client } = config;

  /**
   * Get the Prisma model delegate for a model name
   */
  function getModelDelegate(modelName: string): PrismaModelDelegate {
    // Convert model name to Prisma delegate name (camelCase, first letter lowercase)
    const delegateName = modelName.charAt(0).toLowerCase() + modelName.slice(1);
    const delegate = client[delegateName];

    if (!delegate || typeof delegate !== 'object') {
      throw new Error(`Prisma model "${delegateName}" not found`);
    }

    return delegate as PrismaModelDelegate;
  }

  return {
    async create<T>(
      table: string,
      params: { data: Record<string, unknown> }
    ): Promise<T> {
      const model = getModelDelegate(table);
      return model.create({ data: params.data }) as Promise<T>;
    },

    async findOne<T>(
      table: string,
      params: { where: Record<string, unknown> }
    ): Promise<T | null> {
      const model = getModelDelegate(table);
      return model.findFirst({ where: params.where }) as Promise<T | null>;
    },

    async findMany<T>(
      table: string,
      params?: {
        where?: Record<string, unknown>;
        take?: number;
        skip?: number;
        orderBy?: Record<string, unknown>;
      }
    ): Promise<T[]> {
      const model = getModelDelegate(table);
      return model.findMany({
        where: params?.where,
        take: params?.take,
        skip: params?.skip,
        orderBy: params?.orderBy,
      }) as Promise<T[]>;
    },

    async update<T>(
      table: string,
      params: { where: Record<string, unknown>; data: Record<string, unknown> }
    ): Promise<T> {
      const model = getModelDelegate(table);
      return model.update({
        where: params.where,
        data: params.data,
      }) as Promise<T>;
    },

    async delete(
      table: string,
      params: { where: Record<string, unknown> }
    ): Promise<void> {
      const model = getModelDelegate(table);
      await model.delete({ where: params.where });
    },
  };
}

/**
 * Prisma model delegate interface
 */
interface PrismaModelDelegate {
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
  findFirst(args: { where?: Record<string, unknown> }): Promise<unknown>;
  findMany(args: {
    where?: Record<string, unknown>;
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
