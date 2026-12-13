/**
 * MCP Transport Factory
 *
 * Creates the appropriate MCP transport based on configuration.
 * Supports stdio (default), SSE, and streamable HTTP transports.
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { McpTransportType } from './types.js';

/**
 * Transport instance returned by the factory.
 * The MCP SDK uses a common Transport interface across all types.
 */
export type McpTransport = StdioServerTransport;

/**
 * Create an MCP server transport.
 *
 * @param type - Transport type ('stdio', 'sse', 'streamable-http')
 * @param options - Transport-specific options
 * @returns A transport instance ready for server.connect()
 */
export function createTransport(
  type: McpTransportType = 'stdio',
  _options?: { port?: number },
): McpTransport {
  switch (type) {
    case 'stdio':
      return new StdioServerTransport();

    case 'sse':
      // SSE transport requires an HTTP server (Hono integration)
      // Deferred to Phase 1.5 — for now, fall through to stdio
      throw new Error(
        'SSE transport is not yet supported. Use stdio transport or integrate via latticeServerMiddleware().',
      );

    case 'streamable-http':
      // Streamable HTTP transport for stateless deployments
      // Deferred to Phase 1.5
      throw new Error(
        'Streamable HTTP transport is not yet supported. Use stdio transport or integrate via latticeServerMiddleware().',
      );

    default:
      throw new Error(`Unknown transport type: ${type}`);
  }
}
