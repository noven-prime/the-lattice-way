/**
 * Context Types
 *
 * Defines scope and execution context structures.
 */

import type { ScopeContext } from './data.js';

export type { ScopeContext };

/**
 * Execution context for capability operations
 */
export interface ExecutionContext {
  /** Current scope */
  scope: ScopeContext;
  /** User's permissions */
  permissions: string[];
  /** Current user ID (optional for system operations) */
  userId?: string;
  /** Current surface (e.g. 'web', 'api', 'admin', 'agent') */
  surface?: string;
  /** Current experience (e.g. 'trader', 'analyst', 'admin', 'agent') */
  experience?: string;
  /** True when surface === 'agent' — convenience for AI-aware capabilities */
  isAgentInvocation?: boolean;
}

/**
 * Configuration for a scope type
 */
export interface ScopeTypeConfig {
  /** Parent scope type (null for root) */
  parent?: string;
  /** Hierarchy level (0 for root, increasing for children) */
  level: number;
}

/**
 * State of a capability service
 */
export interface CapabilityState {
  /** Current status */
  status: 'pending' | 'initializing' | 'ready' | 'error' | 'disposed';
  /** Error if status is 'error' */
  error?: Error;
  /** Custom state data */
  data?: Record<string, unknown>;
}

/**
 * Internal capability instance metadata
 */
export interface CapabilityInstance {
  /** Capability ID */
  id: string;
  /** Capability name */
  name: string;
  /** Whether the capability is initialized */
  initialized: boolean;
  /** Dependencies status */
  dependencies: {
    required: string[];
    optional: string[];
    resolved: Set<string>;
  };
}
