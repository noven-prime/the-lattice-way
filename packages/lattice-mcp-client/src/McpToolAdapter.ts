/**
 * MCP Tool Adapter
 *
 * Transforms external MCP tools into Lattice ActionDefinitions.
 * Once wrapped, external tools are indistinguishable from native actions:
 * same access control, middleware chain, event emission, and AI tool extraction.
 */

import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type {
  ActionDefinition,
  ActionParamsSchema,
  ActionAIConfig,
  AccessRequirement,
  JSONSchemaProperty,
} from '@the-lattice-way/core';
import type { McpConnectionConfig } from './types.js';
import type { CircuitBreaker } from './CircuitBreaker.js';

/**
 * Wrap an external MCP tool as a Lattice ActionDefinition.
 */
export function wrapToolAsAction(
  tool: Tool,
  client: Client,
  connectionConfig: McpConnectionConfig,
  circuitBreaker: CircuitBreaker,
  defaultAccess?: AccessRequirement,
): ActionDefinition<unknown, unknown> {
  const connectionId = connectionConfig.id;
  const toolName = tool.name;
  const annotations = (tool as { annotations?: Record<string, unknown> }).annotations ?? {};
  const isReadOnly = (annotations.readOnlyHint as boolean) ?? false;
  const isDestructive = (annotations.destructiveHint as boolean) ?? false;

  // Resolve access: per-tool override > connection-level > default
  const access =
    connectionConfig.toolAccessOverrides?.[toolName] ??
    connectionConfig.access ??
    defaultAccess;

  // Resolve AI config
  const aiOverride = connectionConfig.toolAIOverrides?.[toolName];
  const ai: ActionAIConfig = {
    enabled: connectionConfig.aiEnabled ?? true,
    description: tool.description,
    readOnly: isReadOnly,
    requiresConfirmation: isDestructive,
    hints: [`External tool from MCP connection "${connectionId}".`],
    ...aiOverride,
  };

  // Map MCP inputSchema to Lattice ActionParamsSchema
  const params = mapInputSchema(tool.inputSchema);

  return {
    id: toolName,
    name: tool.name,
    description: tool.description ?? `External tool: ${toolName} (via ${connectionId})`,
    params,
    access,
    ai,

    execute: async (inputParams: unknown) => {
      return circuitBreaker.execute(async () => {
        const result = await client.callTool({
          name: toolName,
          arguments: (inputParams as Record<string, unknown>) ?? {},
        });

        if (result.isError) {
          const errorText = (result.content as Array<{ type: string; text?: string }>)
            ?.filter((c) => c.type === 'text')
            .map((c) => c.text)
            .join('\n');
          throw new Error(errorText || 'External MCP tool returned an error');
        }

        // Parse result content
        const textBlocks = (result.content as Array<{ type: string; text?: string }>)
          ?.filter((c) => c.type === 'text') ?? [];

        if (textBlocks.length === 1 && textBlocks[0].text) {
          try {
            return JSON.parse(textBlocks[0].text);
          } catch {
            return { text: textBlocks[0].text };
          }
        }

        return { content: result.content };
      });
    },
  };
}

/**
 * Check if a tool name matches include/exclude filters
 */
export function shouldIncludeTool(
  toolName: string,
  filter?: { include?: string[]; exclude?: string[] },
): boolean {
  if (!filter) return true;

  if (filter.include?.length) {
    return filter.include.some((p) => matchPattern(toolName, p));
  }
  if (filter.exclude?.length) {
    return !filter.exclude.some((p) => matchPattern(toolName, p));
  }
  return true;
}

/**
 * Map MCP tool inputSchema (JSON Schema) to Lattice ActionParamsSchema.
 * MCP tools use standard JSON Schema, which maps nearly 1:1.
 */
function mapInputSchema(
  inputSchema: Tool['inputSchema'],
): ActionParamsSchema | undefined {
  if (!inputSchema || typeof inputSchema !== 'object') return undefined;

  const schema = inputSchema as {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
  };

  if (schema.type !== 'object') return undefined;

  const properties: Record<string, JSONSchemaProperty> = {};

  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      properties[key] = mapJsonSchemaProperty(value);
    }
  }

  return {
    type: 'object',
    properties,
    ...(schema.required?.length ? { required: schema.required } : {}),
  };
}

/**
 * Map a JSON Schema property to Lattice JSONSchemaProperty
 */
function mapJsonSchemaProperty(value: unknown): JSONSchemaProperty {
  if (!value || typeof value !== 'object') {
    return { type: 'string' };
  }

  const prop = value as Record<string, unknown>;
  let type = (prop.type as string) ?? 'string';

  // Map 'integer' to 'number' since Lattice only supports the base types
  if (type === 'integer') type = 'number';

  const result: JSONSchemaProperty = {
    type: type as JSONSchemaProperty['type'],
  };

  if (prop.description) result.description = prop.description as string;
  if (prop.enum) result.enum = prop.enum as unknown[];
  if (prop.default !== undefined) result.default = prop.default;
  if (prop.minimum !== undefined) result.minimum = prop.minimum as number;
  if (prop.maximum !== undefined) result.maximum = prop.maximum as number;
  if (prop.minLength !== undefined) result.minLength = prop.minLength as number;
  if (prop.maxLength !== undefined) result.maxLength = prop.maxLength as number;
  if (prop.pattern) result.pattern = prop.pattern as string;

  if (prop.items && typeof prop.items === 'object') {
    result.items = mapJsonSchemaProperty(prop.items);
  }

  if (prop.properties && typeof prop.properties === 'object') {
    const nested: Record<string, JSONSchemaProperty> = {};
    for (const [k, v] of Object.entries(prop.properties as Record<string, unknown>)) {
      nested[k] = mapJsonSchemaProperty(v);
    }
    result.properties = nested;
  }

  if (Array.isArray(prop.required)) {
    result.required = prop.required as string[];
  }

  return result;
}

/**
 * Simple glob pattern matching (trailing * only)
 */
function matchPattern(name: string, pattern: string): boolean {
  if (pattern.endsWith('*')) {
    return name.startsWith(pattern.slice(0, -1));
  }
  return name === pattern;
}
