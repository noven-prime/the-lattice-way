/**
 * @the-lattice-way/core
 *
 * Headless capability framework for distributed applications.
 * Zero React dependencies - suitable for backends, CLIs, and any JavaScript runtime.
 *
 * @packageDocumentation
 */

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
  LatticeRuntimeLike,
} from './runtime/index.js';

// Access Control
export { ScopeEngine } from './access/index.js';
export { AccessEngine } from './access/index.js';
export {
  PERMISSION_LEVEL_HIERARCHY,
  hasPermissionLevel,
  matchesPermission,
  hasPermission,
  isPermitted,
} from './access/index.js';
export type {
  ScopeHierarchy,
  CustomScopeDefinition,
  PermissionLevel,
  AttributeCondition,
  AttributeOperator,
  AccessConditionOperators,
  AccessConditionLeaf,
  AccessCondition,
  AccessRequirement,
  AccessContext,
  AccessResult,
  ScopeResult,
  ConditionResult,
} from './access/index.js';

// Configuration
export { ConfigResolver, defineLatticeConfig } from './config/index.js';
export type {
  LatticeConfig,
  AppConfig,
  PersistenceConfig,
  AIConfig,
  SurfaceConfig,
  ExperienceConfig,
  CapabilityBindingConfig,
  FeatureBindingConfig,
  PageBindingConfig,
  PageVariantOverride,
  PageCapabilityOverride,
  ConfigResolveParams,
  ResolvedConfig,
  ConfigScope,
  ConfigChange,
  ConfigEntityType,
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
  PermissionGrants,
  LatticeRoleManagerConfig,
  PrismaRoleClient,
  PrismaRoleHandlerOptions,
  PrismaRoleRow,
  PrismaRoleAssignmentRow,
} from './auth/index.js';

// Definition Types (re-exported for consumer convenience)
export type {
  FeatureAvailability,
  FeatureRequirements,
  FeatureDefinition,
  LatticeCapabilityDefinition,
  DependencyDefinition,
} from './types/definition.js';

// Event Types (re-exported for consumer convenience)
export type { RequestOptions } from './types/events.js';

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
  ActionDefinition,
  ActionDefinitions,
  ActionExecutionParams,
  ActionExecutionResult,
  RegisteredAction,
  ZodActionConfig,
} from './actions/index.js';

// Events
export { EventBus, ScopedEventEmitter } from './events/index.js';
export type {
  EventVisibility,
  EventDescriptor,
  RegisteredEvent,
  CapabilityEvent,
  EventSubscription,
  EventHandler,
  EventRequest,
  RequestContext,
  RequestHandler,
  InternalEventSubscriptionOptions,
} from './events/index.js';

// Mount Resolution
export { MountResolver, defineDocs, validateDocs } from './mount/index.js';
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
  // Documentation types (v0.2.1)
  CapabilityDocs,
  DocSection,
  ActionDoc,
  ContextualTip,
} from './mount/index.js';

// Pages
export {
  PageRegistry,
  PageResolver,
  definePage,
  capability,
  CapabilityEntryBuilder,
  composition,
  CompositionBuilder,
  variant,
  VariantBuilder,
} from './pages/index.js';
export type {
  PageRegistryConfig,
  PageResolverConfig,
  PageDefinition,
  PageComposition,
  PageCapabilityEntry,
  PageVariant,
  PageDeployment,
  PageABTestConfig,
  PageRolloutRule,
  AttributeCondition as PageAttributeCondition,
  PageViewerConfig,
  RegionConfig,
  CapabilityViewerConfig,
  PageSettingsSchema,
  PageSettingDefinition,
  ResolvedPage,
  ResolvedCapabilityEntry,
  FeatureState,
  PageResolutionContext,
  PageResolutionResult,
  PageChangeEvent,
  PageChangeCallback,
} from './pages/index.js';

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
  // Lifecycle types
  SetupResult,
  SetupOperation,
  MigrationResult,
  MigrationRecord,
  // Audit types (from persistence)
  AuditLogEntry as PersistenceAuditLogEntry,
  GetAuditLogParams as PersistenceGetAuditLogParams,
  AuditLogResult as PersistenceAuditLogResult,
  // AI tool analytics types
  AiToolUsageRecord,
  GetAiToolStatsParams as PersistenceGetAiToolStatsParams,
  AiToolStats,
} from './persistence/index.js';

// Re-export common Unsubscribe type
export type { Unsubscribe } from './runtime/index.js';

// Gates (v0.3.0)
export { GateRegistry, GateError } from './gates/index.js';
export type { Gate, GateContext } from './gates/index.js';
export type { ExecutionContext, ScopeContext } from './types/context.js';

// Registry + Service (re-exported for headless + test consumers)
export { LatticeRegistry } from './registry/registry.js';
export type {
  LatticeConfig as LatticeRegistryConfig,
  CapabilityStateHandler,
} from './registry/registry.js';
export { LatticeService } from './service/lattice-service.js';
export type { LatticeRegistryInterface } from './service/lattice-service.js';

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

// Middleware Framework
export {
  MiddlewareChain,
  MiddlewareError,
  createMiddlewareChain,
  AuthMiddleware,
  AuthenticationError,
  AuditMiddleware,
  ValidationMiddleware,
  RequestValidationError,
  RateLimitMiddleware,
  RateLimitExceededError,
  CacheMiddleware,
  AccessControlMiddleware,
  AccessDeniedError,
  RequestLoggingMiddleware,
} from './middleware/index.js';

export type {
  ServiceUserContext,
  ServiceContext,
  ServiceAction,
  MiddlewareResult,
  ServiceMiddleware,
  MiddlewareChainConfig,
  ExecuteOptions,
  ExecuteResult,
  AuthResult,
  AuthMiddlewareConfig,
  AuditLogEntry,
  AuditMiddlewareConfig,
  ValidationResult,
  ValidationError,
  ValidationMiddlewareConfig,
  RateLimitResult,
  RateLimitMiddlewareConfig,
  CacheEntry,
  CacheMiddlewareConfig,
  AccessControlMiddlewareConfig,
  LogLevel,
  Logger,
  RequestLoggingMiddlewareConfig,
} from './middleware/index.js';

// Service Layer
export {
  ServiceRegistry,
  createServiceRegistry,
  ServiceExecutor,
  createServiceExecutor,
  ActionNotFoundError,
  ActionParamsValidationError,
  // Actions
  allServiceActions,
  configActions,
  capabilitiesActions,
  aiToolsActions,
  surfacesActions,
  experiencesActions,
  variantsActions,
  auditActions,
  healthActions,
} from './service/index.js';

// Zod → JSON Schema for tool definitions
export { zodToJsonSchema, paramsSchemaToJsonSchema } from './service/index.js';
export type { JsonSchema, JsonObjectSchema } from './service/index.js';

export type {
  ApiServiceAction,
  ApiActionCategory,
  ServiceRegistryConfig,
  ServiceExecutorConfig,
  IServiceRegistry,
  ActionExecutionRequest,
  ActionExecutionResponse,
} from './service/index.js';

// Service Schemas
export {
  // Request schemas
  GetConfigParamsSchema,
  SetConfigParamsSchema,
  DeleteConfigParamsSchema,
  ListConfigsParamsSchema,
  ListCapabilitiesParamsSchema,
  GetCapabilityParamsSchema,
  SetCapabilityEnabledParamsSchema,
  ListAiToolsParamsSchema,
  SetAiToolEnabledParamsSchema,
  GetAiToolStatsParamsSchema,
  ListSurfacesParamsSchema,
  GetSurfaceParamsSchema,
  ListExperiencesParamsSchema,
  GetExperienceParamsSchema,
  GetActiveVariantParamsSchema,
  SetActiveVariantParamsSchema,
  GetAuditLogParamsSchema,
  HealthCheckParamsSchema,
  GetStatusParamsSchema,
  // Response schemas
  GetConfigResultSchema,
  SetConfigResultSchema,
  DeleteConfigResultSchema,
  ListConfigsResultSchema,
  ListCapabilitiesResultSchema,
  GetCapabilityResultSchema,
  SetCapabilityEnabledResultSchema,
  ListAiToolsResultSchema,
  SetAiToolEnabledResultSchema,
  GetAiToolStatsResultSchema,
  ListSurfacesResultSchema,
  GetSurfaceResultSchema,
  ListExperiencesResultSchema,
  GetExperienceResultSchema,
  GetActiveVariantResultSchema,
  SetActiveVariantResultSchema,
  GetAuditLogResultSchema,
  HealthCheckResultSchema,
  GetStatusResultSchema,
} from './service/index.js';

export type {
  // Request types
  GetConfigParams,
  SetConfigParams,
  DeleteConfigParams,
  ListConfigsParams,
  ListCapabilitiesParams,
  GetCapabilityParams,
  SetCapabilityEnabledParams,
  ListAiToolsParams,
  SetAiToolEnabledParams,
  GetAiToolStatsParams,
  ListSurfacesParams,
  GetSurfaceParams,
  ListExperiencesParams,
  GetExperienceParams,
  GetActiveVariantParams,
  SetActiveVariantParams,
  GetAuditLogParams,
  HealthCheckParams,
  GetStatusParams,
  // Response types
  GetConfigResult,
  SetConfigResult,
  DeleteConfigResult,
  ListConfigsResult,
  ListCapabilitiesResult,
  GetCapabilityResult,
  SetCapabilityEnabledResult,
  ListAiToolsResult,
  SetAiToolEnabledResult,
  GetAiToolStatsResult,
  ListSurfacesResult,
  GetSurfaceResult,
  ListExperiencesResult,
  GetExperienceResult,
  GetActiveVariantResult,
  SetActiveVariantResult,
  GetAuditLogResult,
  HealthCheckResult,
  GetStatusResult,
} from './service/index.js';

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
