/**
 * Lattice MCP Server Factory
 *
 * Creates and configures an MCP server that exposes Lattice
 * service actions as MCP tools, runtime state as resources,
 * and action hints as prompts.
 *
 * Follows the same adapter pattern as lattice-service-hono-adapter
 * and lattice-service-ai-adapter: takes a registry + executor + runtime,
 * produces a transport-specific server.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type {
  CreateMcpServerConfig,
  LatticeMcpServer,
} from './types.js';
import { registerToolHandlers } from './tools.js';
import { registerResourceHandlers } from './resources.js';
import { registerPromptHandlers } from './prompts.js';
import { createTransport } from './transport.js';

/**
 * Create a Lattice MCP server.
 *
 * This is the primary entry point. One call gives consumers a fully
 * configured MCP server that exposes their capabilities as tools.
 *
 * @example
 * ```typescript
 * import { createLatticeMcpServer } from '@the-lattice-way/service-mcp-adapter';
 *
 * const server = createLatticeMcpServer({
 *   registry,
 *   executor,
 *   runtime,
 * });
 *
 * await server.start(); // Starts stdio transport
 * ```
 */
export function createLatticeMcpServer(config: CreateMcpServerConfig): LatticeMcpServer {
  const {
    registry,
    executor,
    runtime,
    serverName,
    serverVersion,
    getUserContext,
    transport: transportType = 'stdio',
    port,
    filter,
    prefix = 'lattice',
    capabilities: capsConfig,
  } = config;

  // Resolve server identity from config or runtime
  const mcpConfig = runtime.getLatticeConfig?.()?.ai?.mcp;
  const name = serverName ?? mcpConfig?.serverName ?? 'lattice';
  const version = serverVersion ?? mcpConfig?.version ?? '1.0.0';

  // Determine which MCP capabilities to enable
  const enableTools = capsConfig?.tools !== false;
  const enableResources = capsConfig?.resources === true;
  const enablePrompts = capsConfig?.prompts === true;

  // Build MCP server capabilities object
  const serverCapabilities: Record<string, Record<string, unknown>> = {};
  if (enableTools) serverCapabilities.tools = {};
  if (enableResources) serverCapabilities.resources = {};
  if (enablePrompts) serverCapabilities.prompts = {};

  // Create MCP SDK server
  const mcpServer = new Server(
    { name, version },
    { capabilities: serverCapabilities },
  );

  // Register handlers
  let toolMap: Map<string, { toolName: string; action: unknown }> | undefined;

  if (enableTools) {
    const toolsConfig = typeof capsConfig?.tools === 'object' ? capsConfig.tools : undefined;

    toolMap = registerToolHandlers(mcpServer, registry, executor, runtime, {
      filter,
      prefix,
      toolsConfig,
      getUserContext,
    });
  }

  if (enableResources) {
    registerResourceHandlers(mcpServer, runtime);
  }

  if (enablePrompts) {
    registerPromptHandlers(mcpServer, runtime);
  }

  // Track transport for lifecycle
  let transport: Awaited<ReturnType<typeof createTransport>> | undefined;

  return {
    async start() {
      transport = createTransport(transportType, { port });
      await mcpServer.connect(transport);
    },

    async stop() {
      try {
        await mcpServer.close();
      } catch {
        // Ignore close errors during shutdown
      }
    },

    getServer() {
      return mcpServer;
    },

    getToolNames() {
      if (!toolMap) return [];
      return Array.from(toolMap.keys());
    },
  };
}

/**
 * Convenience: create and immediately start an MCP server.
 *
 * Used by the CLI entrypoint and for quick stdio integration.
 *
 * @example
 * ```typescript
 * await startLatticeMcpServer({ registry, executor, runtime });
 * // Server is now running on stdio
 * ```
 */
export async function startLatticeMcpServer(config: CreateMcpServerConfig): Promise<LatticeMcpServer> {
  const server = createLatticeMcpServer(config);
  await server.start();
  return server;
}
