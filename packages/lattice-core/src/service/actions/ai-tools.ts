/**
 * AI Tools Service Actions
 *
 * Actions for managing AI tools exposed by capabilities.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import {
  ListAiToolsParamsSchema,
  SetAiToolEnabledParamsSchema,
  GetAiToolStatsParamsSchema,
  type ListAiToolsParams,
  type SetAiToolEnabledParams,
  type GetAiToolStatsParams,
} from '../schemas/requests.js';
import {
  ListAiToolsResultSchema,
  SetAiToolEnabledResultSchema,
  GetAiToolStatsResultSchema,
  type ListAiToolsResult,
  type SetAiToolEnabledResult,
  type GetAiToolStatsResult,
} from '../schemas/responses.js';

/**
 * List AI tools action
 */
export const listAiToolsAction: ApiServiceAction<
  ListAiToolsParams,
  ListAiToolsResult,
  typeof ListAiToolsParamsSchema,
  typeof ListAiToolsResultSchema
> = {
  id: 'ai-tools.list',
  name: 'List AI Tools',
  description: 'List all AI tools with optional filtering by capability',
  category: 'ai-tools',
  paramsSchema: ListAiToolsParamsSchema,
  resultSchema: ListAiToolsResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: ListAiToolsParams, context: ServiceContext): Promise<ListAiToolsResult> {
    const runtime = context.runtime;

    // Build access context from service context
    const accessContext = {
      userScope: context.userContext.scope,
      attributes: {
        user: { id: context.userContext.userId, ...context.userContext.attributes },
        tenant: context.userContext.tenantId ? { id: context.userContext.tenantId } : {},
        session: {},
        custom: {},
      },
    };

    // Get AI tools from runtime
    const allTools = runtime.getAITools(accessContext);

    // Filter by capability if specified
    let tools = allTools;
    if (params.capabilityId) {
      tools = allTools.filter((t) => t.capabilityId === params.capabilityId);
    }

    // Note: enabledOnly filter would check persistence for disabled tools
    // For now, all returned tools are considered enabled since getAITools
    // already filters by access control

    return {
      tools: tools.map((tool) => ({
        id: tool.id,
        name: tool.name,
        description: tool.description,
        capabilityId: tool.capabilityId,
        enabled: true, // Tools returned from getAITools are enabled
        parameters: tool.inputSchema,
      })),
      total: tools.length,
    };
  },
};

/**
 * Set AI tool enabled action
 */
export const setAiToolEnabledAction: ApiServiceAction<
  SetAiToolEnabledParams,
  SetAiToolEnabledResult,
  typeof SetAiToolEnabledParamsSchema,
  typeof SetAiToolEnabledResultSchema
> = {
  id: 'ai-tools.setEnabled',
  name: 'Set AI Tool Enabled',
  description: 'Enable or disable an AI tool',
  category: 'ai-tools',
  paramsSchema: SetAiToolEnabledParamsSchema,
  resultSchema: SetAiToolEnabledResultSchema,
  readOnly: false,
  requiredScope: 'admin',

  async execute(
    params: SetAiToolEnabledParams,
    context: ServiceContext
  ): Promise<SetAiToolEnabledResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    // Build access context from service context
    const accessContext = {
      userScope: context.userContext.scope,
      attributes: {
        user: { id: context.userContext.userId, ...context.userContext.attributes },
        tenant: context.userContext.tenantId ? { id: context.userContext.tenantId } : {},
        session: {},
        custom: {},
      },
    };

    // Verify tool exists
    const tools = runtime.getAITools(accessContext);
    const tool = tools.find((t) => t.id === params.toolId);

    if (!tool) {
      throw Object.assign(new Error(`AI tool '${params.toolId}' not found`), {
        code: 'AI_TOOL_NOT_FOUND',
      });
    }

    // Set enabled state in persistence
    await persistence.setConfig({
      entityType: 'ai-tool',
      entityId: `${params.toolId}.enabled`,
      value: params.enabled,
      scope: { global: true },
      metadata: {
        modifiedBy: context.userContext.userId,
      },
    });

    return {
      success: true,
      toolId: params.toolId,
      enabled: params.enabled,
    };
  },
};

/**
 * Get AI tool stats action
 */
export const getAiToolStatsAction: ApiServiceAction<
  GetAiToolStatsParams,
  GetAiToolStatsResult,
  typeof GetAiToolStatsParamsSchema,
  typeof GetAiToolStatsResultSchema
> = {
  id: 'ai-tools.getStats',
  name: 'Get AI Tool Stats',
  description: 'Get usage statistics for AI tools',
  category: 'ai-tools',
  paramsSchema: GetAiToolStatsParamsSchema,
  resultSchema: GetAiToolStatsResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(
    params: GetAiToolStatsParams,
    context: ServiceContext
  ): Promise<GetAiToolStatsResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    // Calculate date range
    const endDate = params.endDate ? new Date(params.endDate) : new Date();
    const startDate = params.startDate
      ? new Date(params.startDate)
      : new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000); // Default: 30 days

    // Check if persistence supports analytics
    const provider = persistence as {
      getAiToolStats?: (params: {
        toolId?: string;
        capabilityId?: string;
        startDate: Date;
        endDate: Date;
      }) => Promise<{
        totalCalls: number;
        successfulCalls: number;
        failedCalls: number;
        averageDuration?: number;
        lastUsed?: Date;
      }>;
    };

    if (provider.getAiToolStats) {
      const stats = await provider.getAiToolStats({
        toolId: params.toolId,
        capabilityId: params.capabilityId,
        startDate,
        endDate,
      });

      return {
        toolId: params.toolId,
        capabilityId: params.capabilityId,
        stats: {
          totalCalls: stats.totalCalls,
          successfulCalls: stats.successfulCalls,
          failedCalls: stats.failedCalls,
          averageDuration: stats.averageDuration,
          lastUsed: stats.lastUsed?.toISOString(),
        },
        period: {
          start: startDate.toISOString(),
          end: endDate.toISOString(),
        },
      };
    }

    // Return default stats if analytics not supported
    return {
      toolId: params.toolId,
      capabilityId: params.capabilityId,
      stats: {
        totalCalls: 0,
        successfulCalls: 0,
        failedCalls: 0,
      },
      period: {
        start: startDate.toISOString(),
        end: endDate.toISOString(),
      },
    };
  },
};

/**
 * All AI tools actions
 */
export const aiToolsActions = [listAiToolsAction, setAiToolEnabledAction, getAiToolStatsAction];
