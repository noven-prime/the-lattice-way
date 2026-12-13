/**
 * Lattice MCP Adapter Types
 *
 * Configuration and interface types for the MCP server adapter.
 */

import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type {
  IServiceRegistry,
  ServiceExecutor,
  ServiceUserContext,
  ApiServiceAction,
  LatticeRuntime,
} from '@the-lattice-way/core';

/**
 * Configuration for creating a Lattice MCP server
 */
export interface CreateMcpServerConfig {
  /** Service registry with registered actions */
  registry: IServiceRegistry;
  /** Service executor for running actions through middleware */
  executor: ServiceExecutor;
  /** Lattice runtime instance */
  runtime: LatticeRuntime;
  /** MCP server name (defaults to config.ai.mcp.serverName or 'lattice') */
  serverName?: string;
  /** MCP server version (defaults to config.ai.mcp.version or '1.0.0') */
  serverVersion?: string;
  /** User context provider for MCP sessions */
  getUserContext?: (sessionId?: string) => Promise<ServiceUserContext>;
  /** Transport type (default: 'stdio') */
  transport?: McpTransportType;
  /** Port for SSE/HTTP transport */
  port?: number;
  /** Filter actions to expose as MCP tools */
  filter?: (action: ApiServiceAction) => boolean;
  /** Tool name prefix (default: 'lattice') */
  prefix?: string;
  /** MCP capabilities to enable */
  capabilities?: {
    tools?: boolean | McpToolsConfig;
    resources?: boolean;
    prompts?: boolean;
  };
}

/**
 * Tool filtering configuration
 */
export interface McpToolsConfig {
  /** Glob patterns for tool names to include */
  include?: string[];
  /** Glob patterns for tool names to exclude */
  exclude?: string[];
}

/**
 * Supported transport types
 */
export type McpTransportType = 'stdio' | 'sse' | 'streamable-http';

/**
 * Lattice MCP server instance
 */
export interface LatticeMcpServer {
  /** Start the MCP server (connects transport) */
  start(): Promise<void>;
  /** Stop the MCP server (disconnects transport) */
  stop(): Promise<void>;
  /** Get the underlying MCP SDK Server instance */
  getServer(): Server;
  /** Get the list of exposed tool names */
  getToolNames(): string[];
}

/**
 * Internal tool mapping entry
 */
export interface ToolMapEntry {
  /** MCP tool name */
  toolName: string;
  /** Original action */
  action: ApiServiceAction;
}
