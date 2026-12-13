/**
 * @the-lattice-way/persistence-azure-sql
 *
 * Azure SQL persistence provider for Lattice using Prisma ORM.
 * Provides SQL database storage for config, audit logs, and AI tool analytics.
 */

export {
  AzureSqlPersistenceProvider,
  type AzureSqlConfig,
} from './AzureSqlPersistenceProvider.js';

/**
 * Lock handler for Azure SQL is the core PrismaLockHandler. Re-exported here
 * for discoverability alongside the persistence provider.
 */
export {
  PrismaLockHandler as AzureSqlLockHandler,
  type PrismaLockClient as AzureSqlLockClient,
  type PrismaLockHandlerOptions as AzureSqlLockHandlerOptions,
  PrismaLlmAuditHandler as AzureSqlLlmAuditHandler,
  type PrismaLlmAuditClient as AzureSqlLlmAuditClient,
  type PrismaLlmAuditHandlerOptions as AzureSqlLlmAuditHandlerOptions,
  PrismaConnectionStorage as AzureSqlConnectionStorage,
  type PrismaConnectionClient as AzureSqlConnectionClient,
  type PrismaConnectionStorageOptions as AzureSqlConnectionStorageOptions,
  PrismaScheduleStateHandler as AzureSqlScheduleStateHandler,
  type PrismaScheduleClient as AzureSqlScheduleClient,
  type PrismaScheduleStateHandlerOptions as AzureSqlScheduleStateHandlerOptions,
} from '@the-lattice-way/core';

export {
  PrismaSubscriptionStorage as AzureSqlSubscriptionStorage,
  type PrismaSubscriptionClient as AzureSqlSubscriptionClient,
  type PrismaSubscriptionStorageOptions as AzureSqlSubscriptionStorageOptions,
} from '@the-lattice-way/subscriptions';
