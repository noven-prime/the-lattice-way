/**
 * Runtime Module Types
 *
 * Types for the LatticeRuntime orchestrator.
 */

import type { ScopeHierarchy, AccessContext } from '../access/types.js';
import type { LatticeConfig } from '../config/types.js';
import type { PersistenceProvider } from '../persistence/types.js';
import type { CapabilityManifest, SurfaceDefinition, ExperienceDefinition } from '../mount/types.js';
import type { ActionExecutionResult, ActionDataHandler, RegisteredAction } from '../actions/types.js';
import type { EventHandler, EventVisibility, CapabilityEvent } from '../events/types.js';

/**
 * Runtime initialization configuration
 */
export interface LatticeRuntimeConfig {
  /**
   * Application configuration
   */
  config: LatticeConfig;

  /**
   * Optional persistence provider
   */
  persistence?: PersistenceProvider;

  /**
   * Optional data handler for action data access
   */
  dataHandler?: ActionDataHandler;

  /**
   * Enable development mode features
   */
  devMode?: boolean;

  /**
   * Custom logger
   */
  logger?: RuntimeLogger;
}

/**
 * Runtime logger interface
 */
export interface RuntimeLogger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, error?: unknown, data?: Record<string, unknown>): void;
}

/**
 * Runtime state
 */
export interface RuntimeState {
  /**
   * Whether the runtime is initialized
   */
  initialized: boolean;

  /**
   * Current surface ID
   */
  currentSurface?: string;

  /**
   * Current experience ID
   */
  currentExperience?: string;

  /**
   * Number of registered capabilities
   */
  capabilityCount: number;

  /**
   * Number of registered actions
   */
  actionCount: number;

  /**
   * Number of AI-enabled actions
   */
  aiActionCount: number;
}

/**
 * User context for runtime operations
 */
export interface RuntimeUserContext {
  /**
   * User ID
   */
  id: string;

  /**
   * User scope
   */
  scope: string;

  /**
   * User attributes for ABAC
   */
  attributes: Record<string, unknown>;
}

/**
 * Action execution request
 */
export interface ExecuteActionRequest {
  /**
   * Action ID (fully qualified: capabilityId:actionId or capabilityId:featureId:actionId)
   */
  actionId: string;

  /**
   * Action parameters
   */
  params: unknown;

  /**
   * User context
   */
  user: RuntimeUserContext;

  /**
   * Whether this is an AI invocation
   */
  isAiInvocation?: boolean;
}

/**
 * Event subscription request
 */
export interface SubscribeEventRequest {
  /**
   * Source capability ID (or '*' for any)
   */
  source: string;

  /**
   * Event name
   */
  eventName: string;

  /**
   * Event handler
   */
  handler: EventHandler;
}

/**
 * Runtime event
 */
export type RuntimeEvent =
  | { type: 'initialized' }
  | { type: 'capability_registered'; capabilityId: string }
  | { type: 'capability_unregistered'; capabilityId: string }
  | { type: 'surface_changed'; surfaceId: string }
  | { type: 'experience_changed'; experienceId: string }
  | { type: 'action_executed'; actionId: string; success: boolean; duration: number }
  | { type: 'page_registered'; pageId: string }
  | { type: 'page_unregistered'; pageId: string }
  | { type: 'page_resolved'; pageId: string; variant?: string }
  | { type: 'error'; code: string; message: string; details?: unknown };

/**
 * Runtime event callback
 */
export type RuntimeEventCallback = (event: RuntimeEvent) => void;

/**
 * Unsubscribe function
 */
export type Unsubscribe = () => void;

/**
 * AI tool representation for external systems
 */
export interface AITool {
  /**
   * Unique tool ID
   */
  id: string;

  /**
   * Tool name
   */
  name: string;

  /**
   * Tool description
   */
  description: string;

  /**
   * Capability ID
   */
  capabilityId: string;

  /**
   * Feature ID (if applicable)
   */
  featureId?: string;

  /**
   * Parameter schema (JSON Schema)
   */
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };

  /**
   * Whether this tool is read-only
   */
  readOnly: boolean;

  /**
   * Whether this tool requires confirmation
   */
  requiresConfirmation: boolean;

  /**
   * AI hints for this tool
   */
  hints?: string[];

  /**
   * Examples for few-shot prompting
   */
  examples?: Array<{
    params: unknown;
    result: unknown;
    description: string;
  }>;
}

/**
 * Capability registration options
 */
export interface RegisterCapabilityOptions {
  /**
   * Override enabled state
   */
  enabled?: boolean;

  /**
   * Override priority
   */
  priority?: number;

  /**
   * Override AI enabled state
   */
  aiEnabled?: boolean;
}

/**
 * The subset of {@link LatticeRuntime} that the React bindings (lattice-react)
 * and remote runtime clients (lattice-client) depend on.
 *
 * The concrete `LatticeRuntime` class satisfies this structurally. A
 * `RemoteLatticeRuntime` that proxies these calls over HTTP can also implement
 * it, so the same React hooks (`useAction`, `useAvailableActions`, …) work
 * unchanged against a *server-side* runtime reached over REST.
 *
 * It intentionally excludes server-only concerns (mount resolution internals,
 * persistence, the access/event engines). Hooks that need those richer methods
 * (e.g. `useCapabilityDocs`) continue to require a full `LatticeRuntime`.
 */
export interface LatticeRuntimeLike {
  /** Initialize the runtime (idempotent). */
  initialize(): Promise<void>;

  /** Register a capability. Remote clients may treat this as a no-op. */
  registerCapability(manifest: CapabilityManifest, options?: RegisterCapabilityOptions): void;

  /** Set the active surface. */
  setSurface(surfaceId: string): void;

  /** Set the active experience. */
  setExperience(experienceId: string): void;

  /** Subscribe to runtime events; returns an unsubscribe function. */
  subscribe(callback: RuntimeEventCallback): Unsubscribe;

  /** Execute an action and return its result. */
  executeAction<TResult = unknown>(
    request: ExecuteActionRequest,
  ): Promise<ActionExecutionResult<TResult>>;

  /** List the actions available to the given user context. */
  getAvailableActions(userContext: RuntimeUserContext): RegisteredAction[];

  /** List the AI tools available to the given user context for the current mount. */
  getAIToolsForCurrentMount(userContext: RuntimeUserContext): AITool[];
}
