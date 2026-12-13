/**
 * @the-lattice-way/mcp-client
 *
 * MCP client for consuming external MCP servers in Lattice.
 * Connects to external MCP servers, discovers their tools,
 * and registers them as native Lattice actions.
 *
 * @example
 * ```typescript
 * import { McpClientManager } from '@the-lattice-way/mcp-client';
 *
 * const manager = new McpClientManager(runtime, {
 *   connections: [{
 *     id: 'github',
 *     name: 'GitHub Tools',
 *     transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] },
 *     access: { scopes: ['user'] },
 *   }],
 * });
 *
 * await manager.connectAll();
 * // External tools are now registered in ActionRegistry as mcp:github:{toolName}
 * ```
 */

// Main orchestrator
export { McpClientManager } from './McpClientManager.js';

// Connection
export { McpConnection } from './McpConnection.js';

// Adapters and utilities
export { wrapToolAsAction, shouldIncludeTool } from './McpToolAdapter.js';
export { CircuitBreaker, CircuitOpenError } from './CircuitBreaker.js';
export { HealthMonitor } from './HealthMonitor.js';
export { createClientTransport } from './TransportFactory.js';

// Types
export type {
  McpConnectionConfig,
  McpTransportConfig,
  StdioTransportConfig,
  SseTransportConfig,
  StreamableHttpTransportConfig,
  CircuitBreakerConfig,
  McpConnectionState,
  McpConnectionStatus,
  CircuitBreakerState,
  McpClientManagerConfig,
} from './types.js';
