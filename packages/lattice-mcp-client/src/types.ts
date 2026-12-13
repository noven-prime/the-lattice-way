/**
 * Lattice MCP Client Types
 *
 * Configuration and interface types for consuming external MCP servers.
 */

import type { AccessRequirement, ActionAIConfig } from '@the-lattice-way/core';

/**
 * Configuration for a single MCP server connection
 */
export interface McpConnectionConfig {
  /** Unique connection identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Transport configuration */
  transport: McpTransportConfig;
  /** Access control for all tools from this connection */
  access?: AccessRequirement;
  /** Tool filtering */
  toolFilter?: {
    /** Glob patterns for tool names to include */
    include?: string[];
    /** Glob patterns for tool names to exclude */
    exclude?: string[];
  };
  /** Per-tool access overrides (keyed by MCP tool name) */
  toolAccessOverrides?: Record<string, AccessRequirement>;
  /** Per-tool AI config overrides */
  toolAIOverrides?: Record<string, Partial<ActionAIConfig>>;
  /** Whether tools from this connection are AI-enabled (default: true) */
  aiEnabled?: boolean;
  /** Health check interval in ms (default: 30000) */
  healthCheckIntervalMs?: number;
  /** Circuit breaker configuration */
  circuitBreaker?: CircuitBreakerConfig;
  /** Auto-reconnect on disconnect (default: true) */
  autoReconnect?: boolean;
  /** Max reconnect attempts (default: Infinity) */
  maxReconnectAttempts?: number;
  /** Reconnect backoff base ms (default: 1000) */
  reconnectBackoffMs?: number;
}

/**
 * Transport configuration (discriminated union)
 */
export type McpTransportConfig =
  | StdioTransportConfig
  | SseTransportConfig
  | StreamableHttpTransportConfig;

export interface StdioTransportConfig {
  type: 'stdio';
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
}

export interface SseTransportConfig {
  type: 'sse';
  url: string;
  headers?: Record<string, string>;
}

export interface StreamableHttpTransportConfig {
  type: 'streamable-http';
  url: string;
  headers?: Record<string, string>;
}

/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerConfig {
  /** Number of failures before opening the circuit (default: 5) */
  failureThreshold?: number;
  /** Time in ms before trying again after circuit opens (default: 60000) */
  resetTimeoutMs?: number;
  /** Max attempts in half-open state before closing (default: 1) */
  halfOpenMaxAttempts?: number;
}

/**
 * Connection state
 */
export type McpConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

/**
 * Connection status for observability
 */
export interface McpConnectionStatus {
  id: string;
  name: string;
  state: McpConnectionState;
  toolCount: number;
  lastConnectedAt?: number;
  lastError?: string;
  circuitBreakerState: CircuitBreakerState;
  reconnectAttempts: number;
}

/**
 * Circuit breaker states
 */
export type CircuitBreakerState = 'closed' | 'open' | 'half-open';

/**
 * Top-level MCP client manager configuration
 */
export interface McpClientManagerConfig {
  /** MCP server connections to manage */
  connections: McpConnectionConfig[];
  /** Default access for all external tools (fallback) */
  defaultAccess?: AccessRequirement;
  /** Auto-connect on initialization (default: true) */
  autoConnect?: boolean;
}
