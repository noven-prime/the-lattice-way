/**
 * Service Layer
 *
 * Action-based service layer for lattice administration.
 * Provides a unified interface for managing lattice configuration,
 * capabilities, AI tools, and more.
 */

// Types
export type {
  ApiServiceAction,
  ApiActionCategory,
  ServiceRegistryConfig,
  ServiceExecutorConfig,
  ServiceRegistry as IServiceRegistry,
  ActionExecutionRequest,
  ActionExecutionResponse,
} from './types.js';

// Re-export ServiceContext and ServiceUserContext from middleware
export type { ServiceContext, ServiceUserContext } from './types.js';

// Registry and Executor
export { ServiceRegistry, createServiceRegistry } from './ServiceRegistry.js';
export { ServiceExecutor, createServiceExecutor, ActionNotFoundError, ActionParamsValidationError } from './ServiceExecutor.js';

// Schemas
export * from './schemas/index.js';

// Zod → JSON Schema (used by the MCP and AI adapters)
export { zodToJsonSchema, paramsSchemaToJsonSchema } from './json-schema.js';
export type { JsonSchema, JsonObjectSchema } from './json-schema.js';

// Actions
export {
  // Config actions
  configActions,
  getConfigAction,
  setConfigAction,
  deleteConfigAction,
  listConfigsAction,
  // Capabilities actions
  capabilitiesActions,
  listCapabilitiesAction,
  getCapabilityAction,
  setCapabilityEnabledAction,
  // AI Tools actions
  aiToolsActions,
  listAiToolsAction,
  setAiToolEnabledAction,
  getAiToolStatsAction,
  // Surfaces actions
  surfacesActions,
  listSurfacesAction,
  getSurfaceAction,
  // Experiences actions
  experiencesActions,
  listExperiencesAction,
  getExperienceAction,
  // Variants actions
  variantsActions,
  getActiveVariantAction,
  setActiveVariantAction,
  // Audit actions
  auditActions,
  getAuditLogAction,
  // Health actions
  healthActions,
  healthCheckAction,
  getStatusAction,
  // All actions
  allServiceActions,
} from './actions/index.js';
