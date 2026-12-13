/**
 * Transport Factory
 *
 * Creates the appropriate MCP client transport based on configuration.
 */

import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { McpTransportConfig } from './types.js';

/**
 * Create an MCP client transport from configuration.
 */
export async function createClientTransport(config: McpTransportConfig): Promise<Transport> {
  switch (config.type) {
    case 'stdio': {
      const { StdioClientTransport } = await import(
        '@modelcontextprotocol/sdk/client/stdio.js'
      );
      return new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: config.env,
        cwd: config.cwd,
      });
    }

    case 'sse': {
      const { SSEClientTransport } = await import(
        '@modelcontextprotocol/sdk/client/sse.js'
      );
      return new SSEClientTransport(new URL(config.url), {
        requestInit: config.headers
          ? { headers: config.headers }
          : undefined,
      });
    }

    case 'streamable-http': {
      const { StreamableHTTPClientTransport } = await import(
        '@modelcontextprotocol/sdk/client/streamableHttp.js'
      );
      return new StreamableHTTPClientTransport(new URL(config.url), {
        requestInit: config.headers
          ? { headers: config.headers }
          : undefined,
      });
    }

    default:
      throw new Error(`Unknown transport type: ${(config as { type: string }).type}`);
  }
}
