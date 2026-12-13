/**
 * Persistence Module
 *
 * Interfaces and implementations for configuration persistence.
 */

export {
  InMemoryPersistenceProvider,
} from './types.js';
export type {
  // Core types
  PersistenceProvider,
  ConfigGetParams,
  ConfigSetParams,
  ConfigDeleteParams,
  ConfigListParams,
  ConfigListResult,
  ConfigEntry,
  ConfigValue,
  Unsubscribe,
  // Lifecycle types
  SetupResult,
  SetupOperation,
  MigrationResult,
  MigrationRecord,
  // Audit types
  AuditLogEntry,
  GetAuditLogParams,
  AuditLogResult,
  // AI tool analytics types
  AiToolUsageRecord,
  GetAiToolStatsParams,
  AiToolStats,
} from './types.js';
