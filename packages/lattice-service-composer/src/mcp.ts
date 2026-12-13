/**
 * MCP suite — compose many Lattice apps into ONE MCP server.
 *
 * Unlike the other three surfaces, MCP can't be composed from per-app server
 * instances: an MCP `Server` has singleton `tools/list` and `tools/call`
 * handlers, so a second `createLatticeMcpServer` would overwrite the first. This
 * suite therefore owns one `Server` and a single dispatcher that knows every
 * app, routing each call to the owning app's executor + runtime + gates.
 *
 * Tool definitions are built through the adapter's exported `actionToMcpTool`
 * (one source of truth for the MCP tool shape), and tools are named
 * `<namespace>_<action>` via the adapter's `actionToToolName` — identical to the
 * single-app convention, just with the namespace as prefix. The adapter keeps
 * its single-app entrypoint; this only adds the multi-app one.
 */

import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type {
  ApiServiceAction,
  ServiceContext,
  ServiceUserContext,
} from '@the-lattice-way/core';
import {
  actionToToolName,
  actionToMcpTool,
  createTransport,
  type LatticeMcpServer,
  type McpTransportType,
} from '@the-lattice-way/service-mcp-adapter';
import { assertValidNamespaces, type LatticeMountedApp } from './types.js';

export interface CreateMcpSuiteConfig {
  /** The applications to mount, each under its own tool-name namespace. */
  apps: LatticeMountedApp[];
  /** MCP server name (default: `lattice`). */
  serverName?: string;
  /** MCP server version (default: `1.0.0`). */
  serverVersion?: string;
  /** Transport (default: `stdio`). */
  transport?: McpTransportType;
  /** Port for SSE / streamable-http transport. */
  port?: number;
}

interface ToolOwner {
  app: LatticeMountedApp;
  action: ApiServiceAction;
}

/**
 * Compose a single {@link LatticeMcpServer} exposing every mounted app's actions
 * as namespaced tools. Tools only — resources/prompts are per-runtime and so
 * remain a single-app concern.
 */
export function createLatticeMcpSuite(config: CreateMcpSuiteConfig): LatticeMcpServer {
  const { apps, serverName = 'lattice', serverVersion = '1.0.0', transport: transportType = 'stdio', port } = config;

  assertValidNamespaces(apps);

  const mcpServer = new Server({ name: serverName, version: serverVersion }, { capabilities: { tools: {} } });

  const buildToolMap = (): Map<string, ToolOwner> => {
    const map = new Map<string, ToolOwner>();
    for (const app of apps) {
      for (const action of app.registry.getAllActions()) {
        if (app.filter && !app.filter(action)) continue;
        map.set(actionToToolName(action.id, app.namespace), { app, action });
      }
    }
    return map;
  };

  let toolMap = buildToolMap();

  // ─── tools/list ──────────────────────────────────────────────
  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    // Rebuild each request to reflect dynamic registry changes (matches adapter).
    toolMap = buildToolMap();
    return {
      tools: Array.from(toolMap.entries()).map(([toolName, { action }]) => actionToMcpTool(action, toolName)),
    };
  });

  // ─── tools/call ──────────────────────────────────────────────
  mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    const entry = toolMap.get(name) ?? buildToolMap().get(name);
    if (!entry) {
      return { content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }], isError: true };
    }

    const { app, action } = entry;

    try {
      const getUserContext = app.getUserContext ?? defaultGetUserContext;
      const userContext = await getUserContext();

      const context: ServiceContext = {
        userContext,
        requestId: randomUUID(),
        runtime: app.runtime,
        data: new Map(),
        startTime: Date.now(),
      };

      // Pre-action gates run against the OWNING app's runtime.
      if (action.gates?.length) {
        await app.runtime.gates.runGates(action.gates, {
          capabilityId: action.capabilityId ?? '',
          actionId: action.id,
          params: args ?? {},
          executionContext: {
            scope: {
              type: userContext.scope ?? 'agent',
              id: userContext.tenantId ?? userContext.userId ?? 'anonymous',
            },
            permissions: [],
            userId: userContext.userId,
            isAgentInvocation: true,
          },
          registry: app.runtime,
        });
      }

      const result = await app.executor.execute({ actionId: action.id, params: args ?? {}, context });

      if (result.success) {
        return { content: [{ type: 'text' as const, text: JSON.stringify(result.data, null, 2) }] };
      }
      return {
        content: [{ type: 'text' as const, text: `Error: ${result.error?.message ?? 'Action execution failed'}` }],
        isError: true,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
    }
  });

  let transport: ReturnType<typeof createTransport> | undefined;

  return {
    async start() {
      transport = createTransport(transportType, { port });
      await mcpServer.connect(transport);
    },
    async stop() {
      try {
        await mcpServer.close();
      } catch {
        // ignore close errors during shutdown
      }
    },
    getServer() {
      return mcpServer;
    },
    getToolNames() {
      return Array.from(buildToolMap().keys());
    },
  };
}

async function defaultGetUserContext(): Promise<ServiceUserContext> {
  return { userId: 'mcp-agent', scope: 'admin', attributes: { isAiAgent: true, transport: 'mcp' } };
}
