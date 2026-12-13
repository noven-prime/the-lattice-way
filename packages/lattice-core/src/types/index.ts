/**
 * Lattice Type Definitions
 *
 * Re-exports all type definitions for the Lattice framework.
 */

// Settings
export type {
  SettingType,
  SettingOption,
  SettingValidation,
  SettingScopeConfig,
  SettingDefinition,
  ResolvedSetting,
  StoredSetting,
  SettingsHandler,
} from './settings.js';

// Tools / AI
export type {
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
} from './tools.js';

// Events
export type {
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
  RequestOptions,
  Unsubscribe,
} from './events.js';

// Data
export type {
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
} from './data.js';

// Context
export type {
  ExecutionContext,
  ScopeTypeConfig,
  CapabilityState,
  CapabilityInstance,
} from './context.js';

// Definition
export type {
  DependencyDefinition,
  FeatureRequirements,
  FeatureAvailability,
  FeatureDefinition,
  LatticeCapabilityDefinition,
  FeatureId,
  SettingKey,
  ToolId,
} from './definition.js';
