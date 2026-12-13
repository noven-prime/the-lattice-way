/**
 * Lattice Framework - Headless Entry Point
 *
 * Core functionality without React dependencies.
 * Use this for backend services, API handlers, and non-React environments.
 */

// =============================================================================
// New LatticeRuntime API
// =============================================================================

// Runtime
export { LatticeRuntime } from './runtime/index.js';
export type {
  LatticeRuntimeConfig,
  RuntimeLogger,
  RuntimeState,
  RuntimeUserContext,
  ExecuteActionRequest,
  RuntimeEvent,
  RuntimeEventCallback,
  AITool,
  RegisterCapabilityOptions,
} from './runtime/index.js';

// Actions
export {
  ActionRegistry,
  defineActions,
  action,
  ActionBuilder,
  paramsSchema,
  resultSchema,
  actionsToArray,
  mergeActions,
  defineAction,
  zodToParamsSchema,
  ActionError,
} from './actions/index.js';
export type {
  ActionRegistryConfig,
  ActionSubscriptionCallback,
  ActionRegistryEvent,
  ActionFilterOptions,
  JSONSchemaProperty,
  ActionParamsSchema,
  ActionResultSchema,
  ActionAIConfig,
  ActionContext,
  ActionDataHandler,
  ActionCapabilityEvent,
  ActionDefinition,
  ActionDefinitions,
  ActionExecutionParams,
  ActionExecutionResult,
  RegisteredAction,
  ZodActionConfig,
} from './actions/index.js';

// Configuration
export { ConfigResolver, defineLatticeConfig } from './config/index.js';
export type {
  LatticeConfig as RuntimeLatticeConfig,
  AppConfig,
  PersistenceConfig,
  AIConfig,
  SurfaceConfig,
  ExperienceConfig,
  CapabilityBindingConfig,
  FeatureBindingConfig,
  ConfigResolveParams,
  ResolvedConfig,
  MountPointConfig,
  MountedCapabilityOverride,
} from './config/index.js';

// Auth & Roles
export {
  InMemoryRoleHandler,
  PrismaRoleHandler,
  LatticeRoleManager,
} from './auth/index.js';
export type {
  LatticeRole,
  UserRoleAssignment,
  AssignRoleParams,
  LatticeRoleHandler,
  LatticeRoleManagerConfig,
  PrismaRoleClient,
  PrismaRoleHandlerOptions,
  PrismaRoleRow,
  PrismaRoleAssignmentRow,
} from './auth/index.js';

// Mount Resolution
export { MountResolver } from './mount/index.js';
export type {
  MountResolverConfig,
  MountChangeEvent,
  MountChangeCallback,
  SurfaceDefinition,
  ExperienceDefinition,
  MountPoint,
  CapabilityMountConfig,
  MountedCapability,
  MountResolutionContext,
  MountResolutionResult,
  CapabilityManifest,
  FeatureManifest,
  EventsConfig,
  EventDeclaration,
  EventSubscriptionDeclaration,
  CapabilityAIConfig,
} from './mount/index.js';

// Persistence
export { InMemoryPersistenceProvider } from './persistence/index.js';
export type {
  PersistenceProvider,
  ConfigGetParams,
  ConfigSetParams,
  ConfigDeleteParams,
  ConfigListParams,
  ConfigListResult,
  ConfigEntry,
  ConfigValue,
} from './persistence/index.js';

// =============================================================================
// Legacy LatticeRegistry API (for backwards compatibility)
// =============================================================================

// Types
export type {
  // Settings
  SettingType,
  SettingOption,
  SettingValidation,
  SettingScopeConfig,
  SettingDefinition,
  ResolvedSetting,
  StoredSetting,
  SettingsHandler,
  // Tools / AI
  ToolParameterType,
  ToolParameterDefinition,
  ToolResponseDefinition,
  ToolPermissions,
  ToolDefinition,
  CapabilityAIDefinition,
  FeatureAIDefinition,
  ResolvedTool,
  ToolHandler,
  ToolExecutionContext,
  // Events
  PropertySchema,
  EventPayloadSchema,
  BroadcastEventDefinition,
  RequestEventDefinition,
  EventDefinitions,
  CapabilityEvent,
  EventSubscription,
  EventHandler,
  EventRequest,
  RequestHandler,
  RequestContext,
  Unsubscribe,
  // Data
  FieldType,
  FieldDefinition,
  RelationDefinition,
  IndexDefinition,
  ModelDefinition,
  CapabilityDataSchema,
  CreateParams,
  FindOneParams,
  FindManyParams,
  UpdateParams,
  DeleteParams,
  TransactionContext,
  DataHandler,
  ScopeContext,
  DataManagerConfig,
  // Context
  ExecutionContext,
  ScopeTypeConfig,
  CapabilityState,
  CapabilityInstance,
  // Definition
  DependencyDefinition,
  FeatureRequirements,
  FeatureAvailability,
  FeatureDefinition,
  LatticeCapabilityDefinition,
  FeatureId,
  SettingKey,
  ToolId,
  // Events (v0.2.0)
  RequestOptions,
} from './types/index.js';

// Registry
export { LatticeRegistry } from './registry/registry.js';
export type {
  LatticeConfig,
  CapabilityEnabledMode,
  SelectedScope,
  CapabilityEnabledState,
  CapabilityStateHandler,
} from './registry/registry.js';
export { ScopeManager } from './registry/scope-manager.js';
export { SettingsManager } from './registry/settings-manager.js';
export type { SetSettingParams, SettingsManagerConfig } from './registry/settings-manager.js';
export { EventBus, ScopedEventEmitter } from './registry/event-bus.js';
export { HandlerResolver, collectTools } from './registry/handler-resolver.js';
export type { HandlerMap, HandlerFunction } from './registry/handler-resolver.js';

// Service
export { LatticeService } from './service/lattice-service.js';
export type { LatticeRegistryInterface } from './service/lattice-service.js';

// Gates (v0.3.0)
export { GateRegistry, GateError } from './gates/index.js';
export type { Gate, GateContext } from './gates/index.js';

// Agent Dispatcher (v0.3.0)
export {
  AgentDispatcher,
  type AgentDispatcherDeps,
} from './agent/index.js';
export type {
  AgentDispatchTrigger,
  AgentContext,
  AgentToolSelection,
  AgentAction,
  AgentJournalEntry,
  AgentDispatchResult,
  AgentDispatchConfig,
  AgentEvent,
  AgentEventHandler,
} from './agent/index.js';

// Subscriptions (v0.3.0) — re-exported from @the-lattice-way/subscriptions
export {
  SubscriptionBus,
  InMemorySubscriptionStorage,
  PrismaSubscriptionStorage,
  shouldDispatch as subscriptionShouldDispatch,
  isExpired as subscriptionIsExpired,
} from '@the-lattice-way/subscriptions';
export type {
  Subscription,
  SubscriptionCondition,
  SubscriptionDelivery,
  SubscriptionDeliveryMode,
  SubscriptionDispatch,
  SubscriptionDispatchHandler,
  SubscriptionExpiration,
  SubscriptionDataSource,
  SubscriptionEvaluator,
  SubscriptionStorage,
  SubscriptionBusConfig,
  SubscriptionBusStatus,
  PrismaSubscriptionClient,
  PrismaSubscriptionStorageOptions,
} from '@the-lattice-way/subscriptions';

// Schedules (v0.3.0)
export {
  ScheduleRunner,
  NoopScheduleDriver,
  NodeCronScheduleDriver,
  InMemoryScheduleStateHandler,
  PrismaScheduleStateHandler,
} from './schedules/index.js';
export type {
  ScheduleDefinition,
  ScheduleConcurrency,
  ScheduleScope,
  ScheduleFireContext,
  ScheduleRunnerDriver,
  ScheduleRunnerConfig,
  ScheduleStateHandler,
  ScheduleRunResult,
  ScheduleEvent,
  ScheduleEventHandler,
  ScheduleRegistration,
  ScheduleListing,
  NodeCronLike,
  NodeCronTask,
  NodeCronScheduleDriverOptions,
  PrismaScheduleClient,
  PrismaScheduleStateHandlerOptions,
} from './schedules/index.js';

// Connections (v0.3.0)
export {
  ConnectionManagerImpl,
  AesGcmCredentialEncryption,
  InMemoryConnectionStorage,
  PrismaConnectionStorage,
} from './connections/index.js';
export type {
  Connection,
  ConnectionManager,
  ConnectionResolver,
  ConnectionStatus,
  ConnectionStorage,
  ConnectionStored,
  CreateConnectionParams,
  UpdateConnectionPartial,
  CredentialEncryption,
  ConnectionManagerConfig,
  AesGcmCredentialEncryptionOptions,
  PrismaConnectionClient,
  PrismaConnectionStorageOptions,
} from './connections/index.js';

// Locks (v0.3.0)
export {
  LockManager,
  InMemoryLockHandler,
  PrismaLockHandler,
  LockAcquisitionError,
} from './locks/index.js';
export type {
  LockHandler,
  LockHandle,
  AcquireOptions,
  WithLockOptions,
  PrismaLockClient,
  PrismaLockHandlerOptions,
} from './locks/index.js';

// LLM (v0.3.0) — re-exported from @the-lattice-way/llm for convenience
export type {
  CapabilityTier,
  LlmMessage,
  LlmContentBlock,
  LlmTool,
  LlmChatOptions,
  LlmChatResult,
  LlmClient,
  LlmStopReason,
  LlmToolCall,
  LlmAdapterCapabilities,
  LlmMiddleware,
  LlmMiddlewareContext,
  LlmMiddlewareNext,
  LlmRouterConfig,
  LlmAuditHandler,
  LlmCallAuditEntry,
  PrismaLlmAuditClient,
  PrismaLlmAuditHandlerOptions,
} from '@the-lattice-way/llm';
export {
  LlmAdapter,
  LlmRouter,
  NoopLlmAuditHandler,
  PrismaLlmAuditHandler,
  createRetryMiddleware,
  createCacheMiddleware,
  InMemoryLlmResponseCache,
  createAuditPreMiddleware,
  createAuditPostMiddleware,
  createObservabilityMiddleware,
  createBudgetMiddleware,
  BudgetExceededError,
  createPromptCachingMiddleware,
  createTierGateMiddleware,
  TierNotPermittedError,
} from '@the-lattice-way/llm';

// Data
export { DataManager, createNoopDataManager } from './data/data-manager.js';
export { DataContext } from './data/data-context.js';
export { PrismaDataHandler } from './data/handlers/prisma-handler.js';
export type { PrismaDataHandlerConfig } from './data/handlers/prisma-handler.js';
export {
  PrismaSettingsHandler,
  InMemorySettingsHandler,
} from './data/handlers/prisma-settings-handler.js';
export type { PrismaSettingsHandlerConfig } from './data/handlers/prisma-settings-handler.js';
export {
  PrismaCapabilityStateHandler,
  InMemoryCapabilityStateHandler,
} from './data/handlers/prisma-capability-state-handler.js';
export type { PrismaCapabilityStateHandlerConfig } from './data/handlers/prisma-capability-state-handler.js';
export { createPrismaActionDataHandler } from './data/handlers/prisma-action-data-handler.js';
export type { PrismaActionDataHandlerConfig } from './data/handlers/prisma-action-data-handler.js';

// API
export { HonoApiHandler, createHonoApiHandler } from './api/handlers/hono-handler.js';
export type { HonoApiHandlerConfig } from './api/handlers/hono-handler.js';

// ============================================================================
// Configuration administration (CLI and admin UI)
// ============================================================================

export {
  ConfigAdmin,
  ConfigAdminError,
  normalizeScope,
  parseScope,
  formatScope,
  parseConfigKey,
  formatConfigKey,
  parseCapabilityEntityId,
  diffConfigValues,
} from './admin/index.js';

export type {
  ConfigAdminOptions,
  ConfigValueSource,
  ConfigViewEntry,
  CapabilityAdminState,
  CapabilityFeatureAdminState,
  ConfigSnapshot,
  ConfigDiffEntry,
  ConfigImportResult,
  ConfigImportOptions,
  ConfigWriteOptions,
  ConfigValidationIssue,
  ConfigValidationResult,
} from './admin/index.js';
