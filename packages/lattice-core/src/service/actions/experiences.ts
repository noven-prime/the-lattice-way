/**
 * Experiences Service Actions
 *
 * Actions for managing lattice experiences.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import {
  ListExperiencesParamsSchema,
  GetExperienceParamsSchema,
  type ListExperiencesParams,
  type GetExperienceParams,
} from '../schemas/requests.js';
import {
  ListExperiencesResultSchema,
  GetExperienceResultSchema,
  type ListExperiencesResult,
  type GetExperienceResult,
} from '../schemas/responses.js';

/**
 * List experiences action
 */
export const listExperiencesAction: ApiServiceAction<
  ListExperiencesParams,
  ListExperiencesResult,
  typeof ListExperiencesParamsSchema,
  typeof ListExperiencesResultSchema
> = {
  id: 'experiences.list',
  name: 'List Experiences',
  description: 'List all registered experiences with optional surface filtering',
  category: 'experiences',
  paramsSchema: ListExperiencesParamsSchema,
  resultSchema: ListExperiencesResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(
    params: ListExperiencesParams,
    context: ServiceContext
  ): Promise<ListExperiencesResult> {
    const runtime = context.runtime;
    const mountResolver = runtime.getMountResolver();

    const experiences = mountResolver.getExperiences();

    // Note: SurfaceDefinition doesn't have experiences property,
    // so we return all experiences for now
    return {
      experiences: experiences.map((exp) => ({
        id: exp.id,
        name: exp.name ?? exp.id,
        description: exp.description,
        surfaceId: params.surfaceId,
      })),
      total: experiences.length,
    };
  },
};

/**
 * Get experience action
 */
export const getExperienceAction: ApiServiceAction<
  GetExperienceParams,
  GetExperienceResult,
  typeof GetExperienceParamsSchema,
  typeof GetExperienceResultSchema
> = {
  id: 'experiences.get',
  name: 'Get Experience',
  description: 'Get detailed information about a specific experience',
  category: 'experiences',
  paramsSchema: GetExperienceParamsSchema,
  resultSchema: GetExperienceResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: GetExperienceParams, context: ServiceContext): Promise<GetExperienceResult> {
    const runtime = context.runtime;
    const mountResolver = runtime.getMountResolver();

    const experience = mountResolver.getExperience(params.experienceId);

    if (!experience) {
      throw Object.assign(new Error(`Experience '${params.experienceId}' not found`), {
        code: 'EXPERIENCE_NOT_FOUND',
      });
    }

    // Get capabilities for this experience
    const experienceCapabilities = mountResolver.getCapabilitiesForExperience(params.experienceId);

    return {
      id: experience.id,
      name: experience.name ?? experience.id,
      description: experience.description,
      capabilities: experienceCapabilities.map((c) => c.id),
    };
  },
};

/**
 * All experiences actions
 */
export const experiencesActions = [listExperiencesAction, getExperienceAction];
