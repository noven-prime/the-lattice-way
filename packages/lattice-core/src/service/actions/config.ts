/**
 * Config Service Actions
 *
 * Actions for managing lattice configuration.
 * These actions provide a simplified key-value interface on top of
 * the entity-based persistence layer.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import type { ConfigScope } from '../../config/types.js';
import {
  GetConfigParamsSchema,
  SetConfigParamsSchema,
  DeleteConfigParamsSchema,
  ListConfigsParamsSchema,
  type GetConfigParams,
  type SetConfigParams,
  type DeleteConfigParams,
  type ListConfigsParams,
} from '../schemas/requests.js';
import {
  GetConfigResultSchema,
  SetConfigResultSchema,
  DeleteConfigResultSchema,
  ListConfigsResultSchema,
  type GetConfigResult,
  type SetConfigResult,
  type DeleteConfigResult,
  type ListConfigsResult,
} from '../schemas/responses.js';

/**
 * Build a ConfigScope from service params
 */
function buildScope(tenantId?: string): ConfigScope {
  if (tenantId) {
    return { global: false, tenantId };
  }
  return { global: true };
}

/**
 * Get configuration value action
 */
export const getConfigAction: ApiServiceAction<
  GetConfigParams,
  GetConfigResult,
  typeof GetConfigParamsSchema,
  typeof GetConfigResultSchema
> = {
  id: 'config.get',
  name: 'Get Config',
  description: 'Retrieve a configuration value by key',
  category: 'config',
  paramsSchema: GetConfigParamsSchema,
  resultSchema: GetConfigResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: GetConfigParams, context: ServiceContext): Promise<GetConfigResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    const result = await persistence.getConfig({
      entityType: 'config',
      entityId: params.key,
      scope: buildScope(params.tenantId),
    });

    if (!result) {
      throw Object.assign(new Error(`Config key '${params.key}' not found`), {
        code: 'CONFIG_NOT_FOUND',
      });
    }

    return {
      key: params.key,
      value: result.value,
      tenantId: params.tenantId,
      surfaceId: params.surfaceId,
    };
  },
};

/**
 * Set configuration value action
 */
export const setConfigAction: ApiServiceAction<
  SetConfigParams,
  SetConfigResult,
  typeof SetConfigParamsSchema,
  typeof SetConfigResultSchema
> = {
  id: 'config.set',
  name: 'Set Config',
  description: 'Set a configuration value',
  category: 'config',
  paramsSchema: SetConfigParamsSchema,
  resultSchema: SetConfigResultSchema,
  readOnly: false,
  requiredScope: 'admin',

  async execute(params: SetConfigParams, context: ServiceContext): Promise<SetConfigResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    const scope = buildScope(params.tenantId);

    // Get previous value if exists
    const existing = await persistence.getConfig({
      entityType: 'config',
      entityId: params.key,
      scope,
    });

    await persistence.setConfig({
      entityType: 'config',
      entityId: params.key,
      value: params.value,
      scope,
      metadata: {
        modifiedBy: context.userContext.userId,
        reason: params.metadata?.description,
      },
    });

    return {
      success: true,
      key: params.key,
      previousValue: existing?.value,
    };
  },
};

/**
 * Delete configuration value action
 */
export const deleteConfigAction: ApiServiceAction<
  DeleteConfigParams,
  DeleteConfigResult,
  typeof DeleteConfigParamsSchema,
  typeof DeleteConfigResultSchema
> = {
  id: 'config.delete',
  name: 'Delete Config',
  description: 'Delete a configuration value',
  category: 'config',
  paramsSchema: DeleteConfigParamsSchema,
  resultSchema: DeleteConfigResultSchema,
  readOnly: false,
  requiredScope: 'admin',

  async execute(params: DeleteConfigParams, context: ServiceContext): Promise<DeleteConfigResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    const scope = buildScope(params.tenantId);

    // Check if exists before deleting
    const existing = await persistence.getConfig({
      entityType: 'config',
      entityId: params.key,
      scope,
    });

    await persistence.deleteConfig({
      entityType: 'config',
      entityId: params.key,
      scope,
    });

    return {
      success: true,
      key: params.key,
      deleted: existing !== null,
    };
  },
};

/**
 * List configuration values action
 */
export const listConfigsAction: ApiServiceAction<
  ListConfigsParams,
  ListConfigsResult,
  typeof ListConfigsParamsSchema,
  typeof ListConfigsResultSchema
> = {
  id: 'config.list',
  name: 'List Configs',
  description: 'List configuration values with optional filtering',
  category: 'config',
  paramsSchema: ListConfigsParamsSchema,
  resultSchema: ListConfigsResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: ListConfigsParams, context: ServiceContext): Promise<ListConfigsResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    const result = await persistence.listConfigs({
      entityType: 'config',
      entityIdPattern: params.prefix ? `${params.prefix}*` : undefined,
      scope: buildScope(params.tenantId),
      limit: params.limit,
      cursor: params.cursor,
    });

    return {
      configs: result.items.map((entry) => ({
        key: entry.entityId,
        value: entry.value,
        tenantId: entry.scope.tenantId,
        surfaceId: params.surfaceId,
      })),
      cursor: result.nextCursor,
      hasMore: result.nextCursor !== undefined,
    };
  },
};

/**
 * All config actions
 */
export const configActions = [
  getConfigAction,
  setConfigAction,
  deleteConfigAction,
  listConfigsAction,
];
