/**
 * Surfaces Service Actions
 *
 * Actions for managing lattice surfaces.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import {
  ListSurfacesParamsSchema,
  GetSurfaceParamsSchema,
  type ListSurfacesParams,
  type GetSurfaceParams,
} from '../schemas/requests.js';
import {
  ListSurfacesResultSchema,
  GetSurfaceResultSchema,
  type ListSurfacesResult,
  type GetSurfaceResult,
} from '../schemas/responses.js';

/**
 * List surfaces action
 */
export const listSurfacesAction: ApiServiceAction<
  ListSurfacesParams,
  ListSurfacesResult,
  typeof ListSurfacesParamsSchema,
  typeof ListSurfacesResultSchema
> = {
  id: 'surfaces.list',
  name: 'List Surfaces',
  description: 'List all registered surfaces',
  category: 'surfaces',
  paramsSchema: ListSurfacesParamsSchema,
  resultSchema: ListSurfacesResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: ListSurfacesParams, context: ServiceContext): Promise<ListSurfacesResult> {
    const runtime = context.runtime;
    const mountResolver = runtime.getMountResolver();
    const experiences = mountResolver.getExperiences();

    const surfaces = mountResolver.getSurfaces();

    return {
      surfaces: surfaces.map((surface) => ({
        id: surface.id,
        name: surface.name ?? surface.id,
        description: surface.description,
        // Note: type is optional in the response schema
        experiences: params.includeExperiences
          ? experiences.map((e) => e.id)
          : undefined,
      })),
      total: surfaces.length,
    };
  },
};

/**
 * Get surface action
 */
export const getSurfaceAction: ApiServiceAction<
  GetSurfaceParams,
  GetSurfaceResult,
  typeof GetSurfaceParamsSchema,
  typeof GetSurfaceResultSchema
> = {
  id: 'surfaces.get',
  name: 'Get Surface',
  description: 'Get detailed information about a specific surface',
  category: 'surfaces',
  paramsSchema: GetSurfaceParamsSchema,
  resultSchema: GetSurfaceResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: GetSurfaceParams, context: ServiceContext): Promise<GetSurfaceResult> {
    const runtime = context.runtime;
    const mountResolver = runtime.getMountResolver();

    const surface = mountResolver.getSurface(params.surfaceId);

    if (!surface) {
      throw Object.assign(new Error(`Surface '${params.surfaceId}' not found`), {
        code: 'SURFACE_NOT_FOUND',
      });
    }

    // Get capabilities for this surface
    const surfaceCapabilities = mountResolver.getCapabilitiesForSurface(params.surfaceId);

    // Get experiences
    const experiences = mountResolver.getExperiences();

    return {
      id: surface.id,
      name: surface.name ?? surface.id,
      description: surface.description,
      experiences: experiences.map((e) => e.id),
      capabilities: surfaceCapabilities.map((c) => c.id),
      config: surface.config,
    };
  },
};

/**
 * All surfaces actions
 */
export const surfacesActions = [listSurfacesAction, getSurfaceAction];
