/**
 * @the-lattice-way/service-mcp-adapter
 *
 * MCP (Model Context Protocol) adapter for the Lattice service layer.
 * Exposes Lattice service actions as MCP tools, runtime state as resources,
 * and action hints as prompts.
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
 * await server.start();
 * ```
 */

// Server factory
export { createLatticeMcpServer, startLatticeMcpServer } from './server.js';

// Handler registration (for advanced usage / custom server setup)
export { registerToolHandlers, actionToToolName, toolNameToActionId, actionToMcpTool } from './tools.js';
export { registerResourceHandlers } from './resources.js';
export { registerPromptHandlers } from './prompts.js';

// Transport
export { createTransport } from './transport.js';

// Types
export type {
  CreateMcpServerConfig,
  LatticeMcpServer,
  McpToolsConfig,
  McpTransportType,
  ToolMapEntry,
} from './types.js';
