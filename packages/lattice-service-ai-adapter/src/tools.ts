/**
 * Lattice AI Tools
 *
 * Creates AI tool definitions from the Lattice service layer.
 */

import { randomUUID } from 'node:crypto';
import { GateError, paramsSchemaToJsonSchema } from '@the-lattice-way/core';
import type {
  ServiceRegistry,
  ServiceExecutor,
  ApiServiceAction,
  ServiceUserContext,
  ServiceContext,
  LatticeRuntime,
} from '@the-lattice-way/core';

/**
 * AI tool definition compatible with most LLM APIs
 */
export interface AIToolDefinition {
  /** Tool name */
  name: string;
  /** Tool description */
  description: string;
  /** Input schema (JSON Schema format) */
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  /** Whether the tool only reads data */
  readOnly: boolean;
  /** Original action ID */
  actionId: string;
  /** Required scope to use this tool */
  requiredScope?: string;
}

/**
 * Tool execution result
 */
export interface ToolExecutionResult {
  /** Whether execution succeeded */
  success: boolean;
  /** Result data */
  data?: unknown;
  /** Error message if failed */
  error?: string;
  /**
   * Machine-readable error code if failed, e.g. `GATE_REJECTED` when a pre-action
   * gate refused the call, or the executor's code (`ACCESS_DENIED`, ...).
   */
  code?: string;
}

/**
 * Configuration for creating AI tools
 */
export interface CreateToolsConfig {
  /** Service registry with registered actions */
  registry: ServiceRegistry;
  /** Service executor for running actions */
  executor: ServiceExecutor;
  /** Lattice runtime instance */
  runtime: LatticeRuntime;
  /** Filter actions to include */
  filter?: (action: ApiServiceAction) => boolean;
  /** Tool name prefix */
  prefix?: string;
  /** User context provider */
  getUserContext?: () => Promise<ServiceUserContext>;
}

/**
 * Lattice AI tools instance
 */
export interface LatticeTools {
  /** All available tool definitions */
  definitions: AIToolDefinition[];
  /** Get tool definition by name */
  getTool: (name: string) => AIToolDefinition | undefined;
  /** Execute a tool by name */
  execute: (name: string, input: Record<string, unknown>) => Promise<ToolExecutionResult>;
  /** Get tools as a format suitable for LLM APIs */
  toApiFormat: (format: 'openai' | 'anthropic' | 'generic') => unknown[];
}

/**
 * Create AI tools from the service registry
 */
export function createLatticeTools(config: CreateToolsConfig): LatticeTools {
  const {
    registry,
    executor,
    runtime,
    filter = () => true,
    prefix = 'lattice',
    getUserContext = defaultGetUserContext,
  } = config;

  const definitions: AIToolDefinition[] = [];
  const toolMap = new Map<string, { definition: AIToolDefinition; action: ApiServiceAction }>();

  // Get all registered actions and create tool definitions
  const actions = registry.getAllActions();

  for (const action of actions) {
    if (!filter(action)) {
      continue;
    }

    const toolName = actionToToolName(action.id, prefix);
    const definition = createToolDefinition(action, toolName);

    definitions.push(definition);
    toolMap.set(toolName, { definition, action });
  }

  return {
    definitions,

    getTool(name: string): AIToolDefinition | undefined {
      return toolMap.get(name)?.definition;
    },

    async execute(name: string, input: Record<string, unknown>): Promise<ToolExecutionResult> {
      const tool = toolMap.get(name);

      if (!tool) {
        return { success: false, error: `Unknown tool: ${name}` };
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

        // Evaluate pre-action gates, as the HTTP, CLI and MCP adapters do, so a
        // gate cannot be bypassed by calling the action as an AI tool.
        if (tool.action.gates?.length) {
          try {
            await runtime.gates.runGates(tool.action.gates, {
              capabilityId: tool.action.capabilityId ?? '',
              actionId: tool.action.id,
              params: input,
              executionContext: {
                scope: {
                  type: userContext.scope ?? 'agent',
                  id: userContext.tenantId ?? userContext.userId ?? 'anonymous',
                },
                permissions: extractPermissions(userContext),
                userId: userContext.userId,
                isAgentInvocation: true,
              },
              registry: runtime,
            });
          } catch (error) {
            if (error instanceof GateError) {
              return { success: false, error: error.message, code: 'GATE_REJECTED' };
            }
            throw error;
          }
        }

        const result = await executor.execute({
          actionId: tool.action.id,
          params: input,
          context,
        });

        if (result.success) {
          return { success: true, data: result.data };
        } else {
          return {
            success: false,
            error: result.error?.message ?? 'Tool execution failed',
            code: result.error?.code,
          };
        }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    },

    toApiFormat(format: 'openai' | 'anthropic' | 'generic'): unknown[] {
      switch (format) {
        case 'openai':
          return definitions.map((def) => ({
            type: 'function',
            function: {
              name: def.name,
              description: def.description,
              parameters: def.inputSchema,
            },
          }));

        case 'anthropic':
          return definitions.map((def) => ({
            name: def.name,
            description: def.description,
            input_schema: def.inputSchema,
          }));

        case 'generic':
        default:
          return definitions;
      }
    },
  };
}

/**
 * Permissions for gate evaluation: `userContext.permissions` if present,
 * else `userContext.attributes.permissions` (matches the Hono adapter).
 */
function extractPermissions(userContext: ServiceUserContext): string[] {
  const direct = (userContext as { permissions?: unknown }).permissions;
  if (Array.isArray(direct)) {
    return direct.filter((p): p is string => typeof p === 'string');
  }
  const fromAttributes = (userContext.attributes as { permissions?: unknown } | undefined)
    ?.permissions;
  if (Array.isArray(fromAttributes)) {
    return fromAttributes.filter((p): p is string => typeof p === 'string');
  }
  return [];
}

/**
 * Convert action ID to tool name
 */
function actionToToolName(actionId: string, prefix: string): string {
  // Convert 'config.get' to 'lattice_config_get'
  return `${prefix}_${actionId.replace(/\./g, '_')}`;
}

/**
 * Create tool definition from action
 */
function createToolDefinition(action: ApiServiceAction, toolName: string): AIToolDefinition {
  // Extract schema from Zod schema
  const inputSchema = paramsSchemaToJsonSchema(action.paramsSchema);

  return {
    name: toolName,
    description: action.description,
    inputSchema,
    readOnly: action.readOnly ?? false,
    actionId: action.id,
    requiredScope: action.requiredScope,
  };
}

/**
 * Default user context provider
 */
async function defaultGetUserContext(): Promise<ServiceUserContext> {
  return {
    userId: 'ai-agent',
    scope: 'admin',
    attributes: { isAiAgent: true },
  };
}

/**
 * Create tools for a specific category
 */
export function createCategoryTools(
  config: CreateToolsConfig,
  category: string
): LatticeTools {
  return createLatticeTools({
    ...config,
    filter: (action) => action.category === category,
  });
}
