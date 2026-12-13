/**
 * Capabilities Service Actions
 *
 * Actions for managing lattice capabilities.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import {
  ListCapabilitiesParamsSchema,
  GetCapabilityParamsSchema,
  SetCapabilityEnabledParamsSchema,
  type ListCapabilitiesParams,
  type GetCapabilityParams,
  type SetCapabilityEnabledParams,
} from '../schemas/requests.js';
import {
  ListCapabilitiesResultSchema,
  GetCapabilityResultSchema,
  SetCapabilityEnabledResultSchema,
  type ListCapabilitiesResult,
  type GetCapabilityResult,
  type SetCapabilityEnabledResult,
} from '../schemas/responses.js';
import { ConfigAdmin } from '../../admin/ConfigAdmin.js';

/** Read enabled state from the app's config and stored overrides. */
function configAdminFor(context: ServiceContext): ConfigAdmin {
  const runtime = context.runtime;
  return new ConfigAdmin({
    config: runtime.getLatticeConfig(),
    persistence: runtime.getPersistence(),
    manifests: runtime.getMountResolver().getAllCapabilities(),
  });
}

/** Overrides for the caller's tenant apply on top of global ones. */
function callerScope(context: ServiceContext) {
  const tenantId = context.userContext.tenantId;
  return tenantId ? { global: false, tenantId } : { global: true };
}

/**
 * List capabilities action
 */
export const listCapabilitiesAction: ApiServiceAction<
  ListCapabilitiesParams,
  ListCapabilitiesResult,
  typeof ListCapabilitiesParamsSchema,
  typeof ListCapabilitiesResultSchema
> = {
  id: 'capabilities.list',
  name: 'List Capabilities',
  description: 'List all registered capabilities with optional filtering',
  category: 'capabilities',
  paramsSchema: ListCapabilitiesParamsSchema,
  resultSchema: ListCapabilitiesResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(
    params: ListCapabilitiesParams,
    context: ServiceContext
  ): Promise<ListCapabilitiesResult> {
    const runtime = context.runtime;
    const mountResolver = runtime.getMountResolver();

    // Get all capabilities from mount resolver
    let capabilities = mountResolver.getAllCapabilities();

    // Filter by surface if specified
    if (params.surfaceId) {
      capabilities = mountResolver.getCapabilitiesForSurface(params.surfaceId);
    }

    // Filter by experience if specified
    if (params.experienceId) {
      const experienceCapabilities = mountResolver.getCapabilitiesForExperience(params.experienceId);
      const experienceIds = new Set(experienceCapabilities.map((c) => c.id));
      capabilities = capabilities.filter((c) => experienceIds.has(c.id));
    }

    // Effective enabled state for the caller's scope
    const states = new Map(
      (await configAdminFor(context).listCapabilities(callerScope(context))).map((state) => [
        state.id,
        state,
      ])
    );

    let items = capabilities.map((cap) => ({
      id: cap.id,
      name: cap.name,
      description: cap.description,
      enabled: states.get(cap.id)?.enabled ?? true,
      features: cap.features?.map((f) => f.id),
      aiEnabled: cap.ai?.enabled,
    }));

    if (params.enabledOnly) {
      items = items.filter((item) => item.enabled);
    }

    return {
      capabilities: items,
      total: items.length,
    };
  },
};

/**
 * Get capability action
 */
export const getCapabilityAction: ApiServiceAction<
  GetCapabilityParams,
  GetCapabilityResult,
  typeof GetCapabilityParamsSchema,
  typeof GetCapabilityResultSchema
> = {
  id: 'capabilities.get',
  name: 'Get Capability',
  description: 'Get detailed information about a specific capability',
  category: 'capabilities',
  paramsSchema: GetCapabilityParamsSchema,
  resultSchema: GetCapabilityResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: GetCapabilityParams, context: ServiceContext): Promise<GetCapabilityResult> {
    const runtime = context.runtime;
    const mountResolver = runtime.getMountResolver();

    const capability = mountResolver.getCapability(params.capabilityId);

    if (!capability) {
      throw Object.assign(new Error(`Capability '${params.capabilityId}' not found`), {
        code: 'CAPABILITY_NOT_FOUND',
      });
    }

    // Get actions from action registry
    const actionRegistry = runtime.getActionRegistry();
    const actions = actionRegistry
      .getActions()
      .filter((a) => a.capabilityId === params.capabilityId)
      .map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description,
      }));

    return {
      id: capability.id,
      name: capability.name,
      description: capability.description,
      enabled: await configAdminFor(context).isCapabilityEnabled(
        params.capabilityId,
        callerScope(context)
      ),
      features: capability.features?.map((f) => f.id),
      aiEnabled: capability.ai?.enabled,
      actions,
      events: capability.events?.emits?.map((e) => ({
        id: e.name,
        name: e.name,
        description: e.description,
      })),
    };
  },
};

/**
 * Set capability enabled action
 */
export const setCapabilityEnabledAction: ApiServiceAction<
  SetCapabilityEnabledParams,
  SetCapabilityEnabledResult,
  typeof SetCapabilityEnabledParamsSchema,
  typeof SetCapabilityEnabledResultSchema
> = {
  id: 'capabilities.setEnabled',
  name: 'Set Capability Enabled',
  description: 'Enable or disable a capability',
  category: 'capabilities',
  paramsSchema: SetCapabilityEnabledParamsSchema,
  resultSchema: SetCapabilityEnabledResultSchema,
  readOnly: false,
  requiredScope: 'admin',

  async execute(
    params: SetCapabilityEnabledParams,
    context: ServiceContext
  ): Promise<SetCapabilityEnabledResult> {
    // Build entity ID for capability enabled state
    const entityId = params.surfaceId
      ? `${params.capabilityId}.surfaces.${params.surfaceId}.enabled`
      : `${params.capabilityId}.enabled`;

    const scope = params.tenantId
      ? { global: false as const, tenantId: params.tenantId }
      : { global: true as const };

    // Write through ConfigAdmin so the change lands in the audit log too
    const { previous } = await configAdminFor(context).setValue(`capability:${entityId}`, params.enabled, {
      scope,
      actor: context.userContext.userId,
    });
    const existing = previous === undefined ? null : { value: previous };

    return {
      success: true,
      capabilityId: params.capabilityId,
      enabled: params.enabled,
      previousState: existing?.value as boolean | undefined,
    };
  },
};

/**
 * All capabilities actions
 */
export const capabilitiesActions = [
  listCapabilitiesAction,
  getCapabilityAction,
  setCapabilityEnabledAction,
];
