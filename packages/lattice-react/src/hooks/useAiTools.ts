/**
 * useAiTools Hook
 *
 * Hook for getting available AI tools at the current mount point.
 */

import { useMemo, useCallback } from 'react';
import type {
  AITool,
  ActionExecutionResult,
  ActionDoc,
  CapabilityDocs,
  DocSection,
  AccessContext,
  AccessRequirement,
  LatticeRuntime,
  RuntimeUserContext,
} from '@the-lattice-way/core';
import { useLatticeContext } from '../provider/LatticeContext.js';

/**
 * useAiTools return type
 */
export interface UseAiToolsReturn {
  /**
   * All available AI tools
   */
  tools: AITool[];

  /**
   * Tools grouped by capability
   */
  byCapability: Record<string, AITool[]>;

  /**
   * Get a specific tool by ID
   */
  getTool: (toolId: string) => AITool | undefined;

  /**
   * Execute a tool
   */
  executeTool: <TResult = unknown>(
    toolId: string,
    params: unknown
  ) => Promise<ActionExecutionResult<TResult>>;

  /**
   * Get tools filtered by read-only status
   */
  getReadOnlyTools: () => AITool[];

  /**
   * Get tools that require confirmation
   */
  getConfirmationTools: () => AITool[];
}

/**
 * Hook for getting available AI tools.
 *
 * @returns AI tools and utilities
 *
 * @example
 * ```tsx
 * function AiToolSelector() {
 *   const { tools, executeTool, getReadOnlyTools } = useAiTools();
 *
 *   const readOnlyTools = getReadOnlyTools();
 *
 *   const handleExecute = async (tool: AITool) => {
 *     const result = await executeTool(tool.id, { query: 'test' });
 *     console.log(result);
 *   };
 *
 *   return (
 *     <div>
 *       {tools.map((tool) => (
 *         <button key={tool.id} onClick={() => handleExecute(tool)}>
 *           {tool.name}
 *         </button>
 *       ))}
 *     </div>
 *   );
 * }
 * ```
 */
export function useAiTools(): UseAiToolsReturn {
  const { getAITools, executeAction } = useLatticeContext();

  const tools = useMemo(() => getAITools(), [getAITools]);

  // Group by capability
  const byCapability = useMemo(() => {
    return tools.reduce(
      (acc, tool) => {
        if (!acc[tool.capabilityId]) {
          acc[tool.capabilityId] = [];
        }
        acc[tool.capabilityId].push(tool);
        return acc;
      },
      {} as Record<string, AITool[]>
    );
  }, [tools]);

  // Get tool by ID
  const getTool = useMemo(() => {
    const toolMap = new Map(tools.map((t) => [t.id, t]));
    return (toolId: string) => toolMap.get(toolId);
  }, [tools]);

  // Execute tool
  const executeTool = useCallback(
    async <TResult = unknown>(
      toolId: string,
      params: unknown
    ): Promise<ActionExecutionResult<TResult>> => {
      return executeAction<TResult>(toolId, params, true);
    },
    [executeAction]
  );

  // Get read-only tools
  const getReadOnlyTools = useCallback(() => {
    return tools.filter((t) => t.readOnly);
  }, [tools]);

  // Get confirmation-required tools
  const getConfirmationTools = useCallback(() => {
    return tools.filter((t) => t.requiresConfirmation);
  }, [tools]);

  return {
    tools,
    byCapability,
    getTool,
    executeTool,
    getReadOnlyTools,
    getConfirmationTools,
  };
}

/**
 * Get AI tool schema for LLM integration.
 *
 * When an ActionDoc is provided, the description is enriched with
 * user-facing help text and warnings for better AI assistant context.
 *
 * @param tool - The AI tool
 * @param actionDoc - Optional action documentation for enrichment
 * @returns JSON Schema for the tool
 */
export function getToolSchema(
  tool: AITool,
  actionDoc?: ActionDoc
): {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
} {
  let description = tool.description;

  if (actionDoc) {
    if (actionDoc.help) {
      description += `\n  User guide: ${actionDoc.help}`;
    }
    if (actionDoc.warnings?.length) {
      description += `\n  Warnings: ${actionDoc.warnings.join('; ')}`;
    }
  }

  return {
    name: tool.id.replace(/[^a-zA-Z0-9_-]/g, '_'),
    description,
    inputSchema: tool.inputSchema,
  };
}

/**
 * Get all tool schemas for LLM integration.
 *
 * When a docs map is provided (keyed by "capabilityId:actionId"),
 * tool descriptions are enriched with user-facing documentation.
 *
 * @param tools - Array of AI tools
 * @param actionDocsMap - Optional map of action docs keyed by tool ID
 * @returns Array of JSON Schemas
 */
export function getAllToolSchemas(
  tools: AITool[],
  actionDocsMap?: Map<string, ActionDoc>
): Array<{
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}> {
  return tools.map((tool) => {
    const actionDoc = actionDocsMap?.get(tool.id);
    return getToolSchema(tool, actionDoc);
  });
}

/**
 * Build an AI system prompt enriched with capability documentation.
 *
 * Produces a prompt string with:
 * 1. Per-tool descriptions enriched with actionDocs help/warnings
 * 2. Capability-level documentation as a knowledge section (summary + visible sections)
 *
 * Sections are filtered by user access — the AI only sees documentation
 * the current user is allowed to see.
 *
 * @param tools - Available AI tools
 * @param runtime - The Lattice runtime
 * @param userContext - Current user context for access filtering
 * @returns System prompt string
 */
export function buildAiSystemPrompt(
  tools: AITool[],
  runtime: LatticeRuntime,
  userContext: RuntimeUserContext
): string {
  const accessEngine = runtime.getAccessEngine();
  const accessContext: AccessContext = {
    userScope: userContext.scope,
    attributes: {
      user: userContext.attributes,
      tenant: {},
      session: {},
      custom: {},
    },
  };

  // Build per-tool descriptions with actionDoc enrichment
  const toolDescriptions = tools
    .map((tool) => {
      let desc = `- ${tool.id}: ${tool.description}`;

      const actionDoc = runtime.getActionDoc(tool.capabilityId, tool.id);
      if (actionDoc?.help) {
        desc += `\n  User guide: ${actionDoc.help}`;
      }
      if (actionDoc?.warnings?.length) {
        desc += `\n  Warnings: ${actionDoc.warnings.join('; ')}`;
      }

      if (tool.hints?.length) {
        desc += `\n  Hints: ${tool.hints.join('; ')}`;
      }
      if (tool.readOnly) {
        desc += '\n  (Read-only, safe to call anytime)';
      }
      if (tool.requiresConfirmation) {
        desc += '\n  (Requires user confirmation before execution)';
      }

      return desc;
    })
    .join('\n');

  // Build capability-level documentation sections
  const allDocs = runtime.getAllDocs();
  const docsContext =
    allDocs.length > 0
      ? allDocs
          .map(({ name, docs }) => {
            let section = `## ${name}\n${docs.summary}`;

            const visibleSections = (docs.sections ?? []).filter(
              (s) =>
                !s.requires ||
                accessEngine.checkAccess(accessContext, s.requires).allowed
            );

            if (visibleSections.length > 0) {
              section +=
                '\n\n' +
                visibleSections
                  .map((s) => `### ${s.title}\n${s.content}`)
                  .join('\n\n');
            }

            return section;
          })
          .join('\n\n---\n\n')
      : '';

  return [
    `You have access to the following tools:\n\n${toolDescriptions}`,
    docsContext ? `\n\n# Platform Documentation\n\n${docsContext}` : '',
  ].join('');
}
