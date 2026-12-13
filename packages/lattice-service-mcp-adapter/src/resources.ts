/**
 * MCP Resources Handler
 *
 * Exposes Lattice runtime state as MCP resources.
 * Resources allow MCP clients to read application context
 * without invoking actions.
 *
 * Resource URI scheme:
 *   lattice://health       - Runtime health and state
 *   lattice://capabilities - List of registered capabilities
 */

import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { LatticeRuntime } from '@the-lattice-way/core';

/**
 * Register MCP resource handlers on the server.
 */
export function registerResourceHandlers(
  server: Server,
  runtime: LatticeRuntime,
): void {
  // ─── resources/list ─────────────────────────────────────────
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return {
      resources: [
        {
          uri: 'lattice://health',
          name: 'Application Health',
          description: 'Current health status and runtime state of the Lattice application',
          mimeType: 'application/json',
        },
        {
          uri: 'lattice://capabilities',
          name: 'Registered Capabilities',
          description: 'List of all registered capabilities with their actions and features',
          mimeType: 'application/json',
        },
      ],
    };
  });

  // ─── resources/read ─────────────────────────────────────────
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params;

    if (uri === 'lattice://health') {
      const state = runtime.getState();
      return {
        contents: [{
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(state, null, 2),
        }],
      };
    }

    if (uri === 'lattice://capabilities') {
      const state = runtime.getState();
      return {
        contents: [{
          uri,
          mimeType: 'application/json',
          text: JSON.stringify({
            capabilityCount: state.capabilityCount,
            actionCount: state.actionCount,
            aiActionCount: state.aiActionCount,
            currentSurface: state.currentSurface,
            currentExperience: state.currentExperience,
          }, null, 2),
        }],
      };
    }

    return {
      contents: [{
        uri,
        mimeType: 'text/plain',
        text: `Unknown resource URI: ${uri}`,
      }],
    };
  });
}
