/**
 * Service Request Schemas
 *
 * Zod schemas for validating service action parameters.
 */

import { z } from 'zod';

// =============================================================================
// Config Actions
// =============================================================================

export const GetConfigParamsSchema = z.object({
  key: z.string().min(1, 'Key is required'),
  tenantId: z.string().optional(),
  surfaceId: z.string().optional(),
});

export const SetConfigParamsSchema = z.object({
  key: z.string().min(1, 'Key is required'),
  value: z.unknown(),
  tenantId: z.string().optional(),
  surfaceId: z.string().optional(),
  metadata: z
    .object({
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
    })
    .optional(),
});

export const DeleteConfigParamsSchema = z.object({
  key: z.string().min(1, 'Key is required'),
  tenantId: z.string().optional(),
  surfaceId: z.string().optional(),
});

export const ListConfigsParamsSchema = z.object({
  prefix: z.string().optional(),
  tenantId: z.string().optional(),
  surfaceId: z.string().optional(),
  limit: z.number().int().positive().max(1000).default(100),
  cursor: z.string().optional(),
});

// =============================================================================
// Capability Actions
// =============================================================================

export const ListCapabilitiesParamsSchema = z.object({
  surfaceId: z.string().optional(),
  experienceId: z.string().optional(),
  enabledOnly: z.boolean().default(false),
});

export const GetCapabilityParamsSchema = z.object({
  capabilityId: z.string().min(1, 'Capability ID is required'),
});

export const SetCapabilityEnabledParamsSchema = z.object({
  capabilityId: z.string().min(1, 'Capability ID is required'),
  enabled: z.boolean(),
  surfaceId: z.string().optional(),
  tenantId: z.string().optional(),
});

// =============================================================================
// AI Tool Actions
// =============================================================================

export const ListAiToolsParamsSchema = z.object({
  capabilityId: z.string().optional(),
  enabledOnly: z.boolean().default(false),
});

export const SetAiToolEnabledParamsSchema = z.object({
  toolId: z.string().min(1, 'Tool ID is required'),
  enabled: z.boolean(),
});

export const GetAiToolStatsParamsSchema = z.object({
  toolId: z.string().optional(),
  capabilityId: z.string().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
});

// =============================================================================
// Surface Actions
// =============================================================================

export const ListSurfacesParamsSchema = z.object({
  includeExperiences: z.boolean().default(false),
});

export const GetSurfaceParamsSchema = z.object({
  surfaceId: z.string().min(1, 'Surface ID is required'),
});

// =============================================================================
// Experience Actions
// =============================================================================

export const ListExperiencesParamsSchema = z.object({
  surfaceId: z.string().optional(),
});

export const GetExperienceParamsSchema = z.object({
  experienceId: z.string().min(1, 'Experience ID is required'),
});

// =============================================================================
// Variant Actions
// =============================================================================

export const GetActiveVariantParamsSchema = z.object({
  surfaceId: z.string().min(1, 'Surface ID is required'),
  experienceId: z.string().optional(),
});

export const SetActiveVariantParamsSchema = z.object({
  surfaceId: z.string().min(1, 'Surface ID is required'),
  experienceId: z.string().optional(),
  variantId: z.string().min(1, 'Variant ID is required'),
});

// =============================================================================
// Audit Actions
// =============================================================================

export const GetAuditLogParamsSchema = z.object({
  /** @deprecated Use `action`. Kept as an alias for older callers. */
  actionId: z.string().optional(),
  category: z
    .enum(['config', 'capability', 'ai-tool', 'surface', 'experience', 'variant', 'system'])
    .optional(),
  action: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  userId: z.string().optional(),
  tenantId: z.string().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  limit: z.number().int().positive().max(1000).default(100),
  cursor: z.string().optional(),
});

// =============================================================================
// Health Actions
// =============================================================================

export const HealthCheckParamsSchema = z.object({
  includeDetails: z.boolean().default(false),
});

export const GetStatusParamsSchema = z.object({
  includeRuntime: z.boolean().default(true),
  includeCapabilities: z.boolean().default(false),
});

// =============================================================================
// Type exports
// =============================================================================

export type GetConfigParams = z.infer<typeof GetConfigParamsSchema>;
export type SetConfigParams = z.infer<typeof SetConfigParamsSchema>;
export type DeleteConfigParams = z.infer<typeof DeleteConfigParamsSchema>;
export type ListConfigsParams = z.infer<typeof ListConfigsParamsSchema>;

export type ListCapabilitiesParams = z.infer<typeof ListCapabilitiesParamsSchema>;
export type GetCapabilityParams = z.infer<typeof GetCapabilityParamsSchema>;
export type SetCapabilityEnabledParams = z.infer<typeof SetCapabilityEnabledParamsSchema>;

export type ListAiToolsParams = z.infer<typeof ListAiToolsParamsSchema>;
export type SetAiToolEnabledParams = z.infer<typeof SetAiToolEnabledParamsSchema>;
export type GetAiToolStatsParams = z.infer<typeof GetAiToolStatsParamsSchema>;

export type ListSurfacesParams = z.infer<typeof ListSurfacesParamsSchema>;
export type GetSurfaceParams = z.infer<typeof GetSurfaceParamsSchema>;

export type ListExperiencesParams = z.infer<typeof ListExperiencesParamsSchema>;
export type GetExperienceParams = z.infer<typeof GetExperienceParamsSchema>;

export type GetActiveVariantParams = z.infer<typeof GetActiveVariantParamsSchema>;
export type SetActiveVariantParams = z.infer<typeof SetActiveVariantParamsSchema>;

export type GetAuditLogParams = z.infer<typeof GetAuditLogParamsSchema>;

export type HealthCheckParams = z.infer<typeof HealthCheckParamsSchema>;
export type GetStatusParams = z.infer<typeof GetStatusParamsSchema>;
