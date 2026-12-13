/**
 * Variants Service Actions
 *
 * Actions for managing lattice variants.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import {
  GetActiveVariantParamsSchema,
  SetActiveVariantParamsSchema,
  type GetActiveVariantParams,
  type SetActiveVariantParams,
} from '../schemas/requests.js';
import {
  GetActiveVariantResultSchema,
  SetActiveVariantResultSchema,
  type GetActiveVariantResult,
  type SetActiveVariantResult,
} from '../schemas/responses.js';

/**
 * Get active variant action
 */
export const getActiveVariantAction: ApiServiceAction<
  GetActiveVariantParams,
  GetActiveVariantResult,
  typeof GetActiveVariantParamsSchema,
  typeof GetActiveVariantResultSchema
> = {
  id: 'variants.getActive',
  name: 'Get Active Variant',
  description: 'Get the currently active variant for a surface/experience',
  category: 'variants',
  paramsSchema: GetActiveVariantParamsSchema,
  resultSchema: GetActiveVariantResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(
    params: GetActiveVariantParams,
    context: ServiceContext
  ): Promise<GetActiveVariantResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();

    // Build entity ID for active variant
    const entityId = params.experienceId
      ? `${params.surfaceId}.${params.experienceId}.active`
      : `${params.surfaceId}.active`;

    const config = await persistence.getConfig({
      entityType: 'variant',
      entityId,
      scope: { global: true },
    });

    return {
      surfaceId: params.surfaceId,
      experienceId: params.experienceId,
      variantId: (config?.value as string) ?? null,
    };
  },
};

/**
 * Set active variant action
 */
export const setActiveVariantAction: ApiServiceAction<
  SetActiveVariantParams,
  SetActiveVariantResult,
  typeof SetActiveVariantParamsSchema,
  typeof SetActiveVariantResultSchema
> = {
  id: 'variants.setActive',
  name: 'Set Active Variant',
  description: 'Set the active variant for a surface/experience',
  category: 'variants',
  paramsSchema: SetActiveVariantParamsSchema,
  resultSchema: SetActiveVariantResultSchema,
  readOnly: false,
  requiredScope: 'admin',

  async execute(
    params: SetActiveVariantParams,
    context: ServiceContext
  ): Promise<SetActiveVariantResult> {
    const runtime = context.runtime;
    const persistence = runtime.getPersistence();
    const mountResolver = runtime.getMountResolver();

    // Validate surface exists
    const surface = mountResolver.getSurface(params.surfaceId);
    if (!surface) {
      throw Object.assign(new Error(`Surface '${params.surfaceId}' not found`), {
        code: 'SURFACE_NOT_FOUND',
      });
    }

    // Validate experience exists if specified
    if (params.experienceId) {
      const experience = mountResolver.getExperience(params.experienceId);
      if (!experience) {
        throw Object.assign(new Error(`Experience '${params.experienceId}' not found`), {
          code: 'EXPERIENCE_NOT_FOUND',
        });
      }
      // Note: Variant validation would require additional configuration
      // that defines which variants are valid for each experience
    }

    // Build entity ID
    const entityId = params.experienceId
      ? `${params.surfaceId}.${params.experienceId}.active`
      : `${params.surfaceId}.active`;

    const scope = { global: true as const };

    // Get previous variant
    const existing = await persistence.getConfig({
      entityType: 'variant',
      entityId,
      scope,
    });
    const previousVariantId = existing?.value as string | undefined;

    // Set new variant
    await persistence.setConfig({
      entityType: 'variant',
      entityId,
      value: params.variantId,
      scope,
      metadata: {
        modifiedBy: context.userContext.userId,
      },
    });

    return {
      success: true,
      surfaceId: params.surfaceId,
      experienceId: params.experienceId,
      variantId: params.variantId,
      previousVariantId,
    };
  },
};

/**
 * All variants actions
 */
export const variantsActions = [getActiveVariantAction, setActiveVariantAction];
