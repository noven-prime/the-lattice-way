/**
 * MCP Tools Handler
 *
 * Registers tools/list and tools/call handlers on the MCP server.
 * Bridges Lattice service actions to MCP tool protocol.
 */

import { randomUUID } from 'node:crypto';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { paramsSchemaToJsonSchema } from '@the-lattice-way/core';
import type {
  IServiceRegistry,
  ServiceExecutor,
  ServiceUserContext,
  ServiceContext,
  ApiServiceAction,
  LatticeRuntime,
} from '@the-lattice-way/core';
import type { McpToolsConfig, ToolMapEntry } from './types.js';

/**
 * Register MCP tool handlers on the server.
 *
 * tools/list returns all filtered service actions as MCP tools.
 * tools/call routes to the ServiceExecutor with full middleware chain.
 */
export function registerToolHandlers(
  server: Server,
  registry: IServiceRegistry,
  executor: ServiceExecutor,
  runtime: LatticeRuntime,
  options: {
    filter?: (action: ApiServiceAction) => boolean;
    prefix?: string;
    toolsConfig?: boolean | McpToolsConfig;
    getUserContext?: (sessionId?: string) => Promise<ServiceUserContext>;
  } = {},
): Map<string, ToolMapEntry> {
  const {
    filter = () => true,
    prefix = 'lattice',
    toolsConfig,
    getUserContext = defaultGetUserContext,
  } = options;

  // Build tool map from registry
  const toolMap = buildToolMap(registry, filter, prefix, toolsConfig);

  // ─── tools/list ─────────────────────────────────────────────
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    // Rebuild tool map on each list request to pick up dynamic changes
    const currentToolMap = buildToolMap(registry, filter, prefix, toolsConfig);

    // Sync the shared map
    toolMap.clear();
    for (const [key, value] of currentToolMap) {
      toolMap.set(key, value);
    }

    return {
      tools: Array.from(currentToolMap.values()).map(({ toolName, action }) =>
        actionToMcpTool(action, toolName),
      ),
    };
  });

  // ─── tools/call ─────────────────────────────────────────────
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    const entry = toolMap.get(name);
    if (!entry) {
      return {
        content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }],
        isError: true,
      };
    }

    try {
      const userContext = await getUserContext();

      const context: ServiceContext = {
        userContext,
        requestId: randomUUID(),
        runtime,
        data: new Map(),
        startTime: Date.now(),
      };

      // Evaluate pre-action gates (v0.3.0)
      if (entry.action.gates?.length) {
        await runtime.gates.runGates(entry.action.gates, {
          capabilityId: entry.action.capabilityId ?? '',
          actionId: entry.action.id,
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
          registry: runtime,
        });
      }

      const result = await executor.execute({
        actionId: entry.action.id,
        params: args ?? {},
        context,
      });

      if (result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify(result.data, null, 2),
          }],
        };
      } else {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: ${result.error?.message ?? 'Action execution failed'}`,
          }],
          isError: true,
        };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        content: [{ type: 'text' as const, text: `Error: ${message}` }],
        isError: true,
      };
    }
  });

  return toolMap;
}

/**
 * Build a map of tool name -> action from the registry
 */
function buildToolMap(
  registry: IServiceRegistry,
  filter: (action: ApiServiceAction) => boolean,
  prefix: string,
  toolsConfig?: boolean | McpToolsConfig,
): Map<string, ToolMapEntry> {
  const toolMap = new Map<string, ToolMapEntry>();

  if (toolsConfig === false) return toolMap;

  const actions = registry.getAllActions();

  for (const action of actions) {
    if (!filter(action)) continue;

    const toolName = actionToToolName(action.id, prefix);

    // Apply include/exclude patterns
    if (typeof toolsConfig === 'object') {
      if (toolsConfig.include?.length) {
        const included = toolsConfig.include.some(p => matchPattern(toolName, p));
        if (!included) continue;
      }
      if (toolsConfig.exclude?.length) {
        const excluded = toolsConfig.exclude.some(p => matchPattern(toolName, p));
        if (excluded) continue;
      }
    }

    toolMap.set(toolName, { toolName, action });
  }

  return toolMap;
}

/**
 * Convert a Lattice ApiServiceAction to an MCP Tool definition.
 *
 * Exported so composite/multi-app servers (e.g.
 * `@the-lattice-way/service-composer`) build their tool definitions through
 * the same canonical shape — one source of truth for the
 * name/description/inputSchema/annotations mapping rather than a duplicated copy.
 */
export function actionToMcpTool(action: ApiServiceAction, toolName: string) {
  return {
    name: toolName,
    description: action.description,
    inputSchema: paramsSchemaToJsonSchema(action.paramsSchema),
    annotations: {
      title: action.name,
      readOnlyHint: action.readOnly ?? false,
      destructiveHint: false,
      idempotentHint: action.readOnly ?? false,
      openWorldHint: false,
    },
  };
}

/**
 * Convert action ID to MCP tool name.
 * Matches the convention from lattice-service-ai-adapter.
 */
export function actionToToolName(actionId: string, prefix: string): string {
  return `${prefix}_${actionId.replace(/\./g, '_')}`;
}

/**
 * Reverse: parse MCP tool name back to action ID
 */
export function toolNameToActionId(toolName: string, prefix: string): string | null {
  const prefixWithUnderscore = `${prefix}_`;
  if (!toolName.startsWith(prefixWithUnderscore)) return null;
  return toolName.slice(prefixWithUnderscore.length).replace(/_/g, '.');
}

/**
 * Simple glob pattern matching (supports trailing *)
 */
function matchPattern(name: string, pattern: string): boolean {
  if (pattern.endsWith('*')) {
    return name.startsWith(pattern.slice(0, -1));
  }
  return name === pattern;
}

/**
 * Default user context for MCP sessions (stdio)
 */
async function defaultGetUserContext(): Promise<ServiceUserContext> {
  return {
    userId: 'mcp-agent',
    scope: 'admin',
    attributes: { isAiAgent: true, transport: 'mcp' },
  };
}
