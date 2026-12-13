/**
 * @the-lattice-way/persistence-azure-storage
 *
 * Azure Blob and Table Storage persistence provider for Lattice.
 * Provides cloud storage for config, audit logs, and AI tool analytics.
 */

export {
  AzureStoragePersistenceProvider,
  type AzureStorageConfig,
} from './AzureStoragePersistenceProvider.js';
export {
  AzureStorageLockHandler,
  type AzureStorageLockHandlerOptions,
} from './AzureStorageLockHandler.js';
export {
  AzureStorageLlmAuditHandler,
  type AzureStorageLlmAuditHandlerOptions,
} from './AzureStorageLlmAuditHandler.js';
export {
  AzureStorageConnectionStorage,
  type AzureStorageConnectionStorageOptions,
} from './AzureStorageConnectionStorage.js';
