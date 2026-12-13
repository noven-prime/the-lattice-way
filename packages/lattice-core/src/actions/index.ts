/**
 * Actions Module
 *
 * Action registry and definition APIs for the viewer/action pattern.
 * Actions are the primary interface for both UI components and AI tools.
 */

export { ActionRegistry } from './ActionRegistry.js';
export type {
  ActionRegistryConfig,
  ActionSubscriptionCallback,
  ActionRegistryEvent,
  ActionFilterOptions,
  Unsubscribe,
} from './ActionRegistry.js';

export {
  defineActions,
  action,
  ActionBuilder,
  paramsSchema,
  resultSchema,
  actionsToArray,
  mergeActions,
} from './defineActions.js';

export { defineAction, zodToParamsSchema } from './defineAction.js';
export type { ZodActionConfig } from './defineAction.js';

export type {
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
} from './types.js';

export { ActionError } from './types.js';
