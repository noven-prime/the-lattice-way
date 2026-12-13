/**
 * Health Service Actions
 *
 * Actions for health checks and status information.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import {
  HealthCheckParamsSchema,
  GetStatusParamsSchema,
  type HealthCheckParams,
  type GetStatusParams,
} from '../schemas/requests.js';
import {
  HealthCheckResultSchema,
  GetStatusResultSchema,
  type HealthCheckResult,
  type GetStatusResult,
} from '../schemas/responses.js';

/**
 * Health check action
 */
export const healthCheckAction: ApiServiceAction<
  HealthCheckParams,
  HealthCheckResult,
  typeof HealthCheckParamsSchema,
  typeof HealthCheckResultSchema
> = {
  id: 'health.check',
  name: 'Health Check',
  description: 'Check the health status of the lattice runtime',
  category: 'health',
  paramsSchema: HealthCheckParamsSchema,
  resultSchema: HealthCheckResultSchema,
  readOnly: true,
  requiresAuth: false, // Health checks typically don't require auth

  async execute(params: HealthCheckParams, context: ServiceContext): Promise<HealthCheckResult> {
    const runtime = context.runtime;
    const now = new Date().toISOString();

    // Basic health check
    let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
    const details: HealthCheckResult['details'] = {};

    if (params.includeDetails) {
      // Check runtime - RuntimeState has initialized, currentSurface, currentExperience, etc.
      try {
        const state = runtime.getState();
        const isHealthy = state.initialized;
        details.runtime = {
          status: isHealthy ? 'healthy' : 'degraded',
          message: isHealthy ? 'Runtime initialized' : 'Runtime not initialized',
        };
        if (details.runtime.status !== 'healthy') {
          overallStatus = details.runtime.status;
        }
      } catch {
        details.runtime = { status: 'unhealthy', message: 'Failed to get runtime state' };
        overallStatus = 'unhealthy';
      }

      // Check persistence
      try {
        const persistence = runtime.getPersistence();
        // PersistenceProvider doesn't have isReady, assume ready if we can access it
        const isReady = persistence !== null;

        details.persistence = {
          status: isReady ? 'healthy' : 'degraded',
          message: isReady ? 'Persistence ready' : 'Persistence not ready',
        };
        if (!isReady && overallStatus === 'healthy') {
          overallStatus = 'degraded';
        }
      } catch {
        details.persistence = { status: 'unhealthy', message: 'Failed to check persistence' };
        if (overallStatus === 'healthy') {
          overallStatus = 'degraded';
        }
      }

      // Check capabilities
      try {
        const mountResolver = runtime.getMountResolver();
        const capabilities = mountResolver.getAllCapabilities();
        details.capabilities = {
          loaded: capabilities.length,
          failed: 0, // Would track failed capability loads
        };
      } catch {
        details.capabilities = { loaded: 0, failed: 0 };
      }
    }

    return {
      status: overallStatus,
      timestamp: now,
      details: params.includeDetails ? details : undefined,
    };
  },
};

/**
 * Get status action
 */
export const getStatusAction: ApiServiceAction<
  GetStatusParams,
  GetStatusResult,
  typeof GetStatusParamsSchema,
  typeof GetStatusResultSchema
> = {
  id: 'health.status',
  name: 'Get Status',
  description: 'Get detailed status information about the lattice runtime',
  category: 'health',
  paramsSchema: GetStatusParamsSchema,
  resultSchema: GetStatusResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: GetStatusParams, context: ServiceContext): Promise<GetStatusResult> {
    const runtime = context.runtime;
    const result: GetStatusResult = {};

    // Get runtime info
    if (params.includeRuntime) {
      const state = runtime.getState();
      const mountResolver = runtime.getMountResolver();

      result.runtime = {
        state: state.initialized ? 'initialized' : 'uninitialized',
        capabilityCount: mountResolver.getAllCapabilities().length,
        surfaceCount: mountResolver.getSurfaces().length,
        experienceCount: mountResolver.getExperiences().length,
      };
    }

    // Get capabilities
    if (params.includeCapabilities) {
      const mountResolver = runtime.getMountResolver();
      const capabilities = mountResolver.getAllCapabilities();

      result.capabilities = capabilities.map((cap) => ({
        id: cap.id,
        name: cap.name,
        enabled: true, // Would check actual enabled state
      }));
    }

    return result;
  },
};

/**
 * All health actions
 */
export const healthActions = [healthCheckAction, getStatusAction];
