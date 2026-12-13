/**
 * Service Response Schemas
 *
 * Zod schemas for validating service action results.
 */

import { z } from 'zod';

// =============================================================================
// Config Actions
// =============================================================================

export const GetConfigResultSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  tenantId: z.string().optional(),
  surfaceId: z.string().optional(),
  metadata: z
    .object({
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
    })
    .optional(),
});

export const SetConfigResultSchema = z.object({
  success: z.boolean(),
  key: z.string(),
  previousValue: z.unknown().optional(),
});

export const DeleteConfigResultSchema = z.object({
  success: z.boolean(),
  key: z.string(),
  deleted: z.boolean(),
});

export const ListConfigsResultSchema = z.object({
  configs: z.array(
    z.object({
      key: z.string(),
      value: z.unknown(),
      tenantId: z.string().optional(),
      surfaceId: z.string().optional(),
    })
  ),
  cursor: z.string().optional(),
  hasMore: z.boolean(),
});

// =============================================================================
// Capability Actions
// =============================================================================

const CapabilityInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  enabled: z.boolean(),
  features: z.array(z.string()).optional(),
  aiEnabled: z.boolean().optional(),
});

export const ListCapabilitiesResultSchema = z.object({
  capabilities: z.array(CapabilityInfoSchema),
  total: z.number(),
});

export const GetCapabilityResultSchema = CapabilityInfoSchema.extend({
  actions: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().optional(),
      })
    )
    .optional(),
  events: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().optional(),
      })
    )
    .optional(),
});

export const SetCapabilityEnabledResultSchema = z.object({
  success: z.boolean(),
  capabilityId: z.string(),
  enabled: z.boolean(),
  previousState: z.boolean().optional(),
});

// =============================================================================
// AI Tool Actions
// =============================================================================

const AiToolInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  capabilityId: z.string(),
  enabled: z.boolean(),
  parameters: z.unknown().optional(),
});

export const ListAiToolsResultSchema = z.object({
  tools: z.array(AiToolInfoSchema),
  total: z.number(),
});

export const SetAiToolEnabledResultSchema = z.object({
  success: z.boolean(),
  toolId: z.string(),
  enabled: z.boolean(),
});

export const GetAiToolStatsResultSchema = z.object({
  toolId: z.string().optional(),
  capabilityId: z.string().optional(),
  stats: z.object({
    totalCalls: z.number(),
    successfulCalls: z.number(),
    failedCalls: z.number(),
    averageDuration: z.number().optional(),
    lastUsed: z.string().datetime().optional(),
  }),
  period: z.object({
    start: z.string().datetime(),
    end: z.string().datetime(),
  }),
});

// =============================================================================
// Surface Actions
// =============================================================================

const SurfaceInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  type: z.string().optional(),
});

export const ListSurfacesResultSchema = z.object({
  surfaces: z.array(
    SurfaceInfoSchema.extend({
      experiences: z.array(z.string()).optional(),
    })
  ),
  total: z.number(),
});

export const GetSurfaceResultSchema = SurfaceInfoSchema.extend({
  experiences: z.array(z.string()).optional(),
  capabilities: z.array(z.string()).optional(),
  config: z.unknown().optional(),
});

// =============================================================================
// Experience Actions
// =============================================================================

const ExperienceInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  surfaceId: z.string().optional(),
});

export const ListExperiencesResultSchema = z.object({
  experiences: z.array(ExperienceInfoSchema),
  total: z.number(),
});

export const GetExperienceResultSchema = ExperienceInfoSchema.extend({
  capabilities: z.array(z.string()).optional(),
  variants: z.array(z.string()).optional(),
  config: z.unknown().optional(),
});

// =============================================================================
// Variant Actions
// =============================================================================

export const GetActiveVariantResultSchema = z.object({
  surfaceId: z.string(),
  experienceId: z.string().optional(),
  variantId: z.string().nullable(),
  variantName: z.string().optional(),
});

export const SetActiveVariantResultSchema = z.object({
  success: z.boolean(),
  surfaceId: z.string(),
  experienceId: z.string().optional(),
  variantId: z.string(),
  previousVariantId: z.string().optional(),
});

// =============================================================================
// Audit Actions
// =============================================================================

const AuditLogEntrySchema = z.object({
  id: z.string().optional(),
  timestamp: z.string().datetime(),
  userId: z.string(),
  tenantId: z.string().optional(),
  category: z.string(),
  action: z.string(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  previousValue: z.unknown().optional(),
  newValue: z.unknown().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const GetAuditLogResultSchema = z.object({
  entries: z.array(AuditLogEntrySchema),
  cursor: z.string().optional(),
  hasMore: z.boolean(),
  total: z.number().optional(),
});

// =============================================================================
// Health Actions
// =============================================================================

export const HealthCheckResultSchema = z.object({
  status: z.enum(['healthy', 'degraded', 'unhealthy']),
  timestamp: z.string().datetime(),
  details: z
    .object({
      runtime: z
        .object({
          status: z.enum(['healthy', 'degraded', 'unhealthy']),
          message: z.string().optional(),
        })
        .optional(),
      persistence: z
        .object({
          status: z.enum(['healthy', 'degraded', 'unhealthy']),
          message: z.string().optional(),
        })
        .optional(),
      capabilities: z
        .object({
          loaded: z.number(),
          failed: z.number(),
        })
        .optional(),
    })
    .optional(),
});

export const GetStatusResultSchema = z.object({
  version: z.string().optional(),
  environment: z.string().optional(),
  uptime: z.number().optional(),
  runtime: z
    .object({
      state: z.string(),
      capabilityCount: z.number().optional(),
      surfaceCount: z.number().optional(),
      experienceCount: z.number().optional(),
    })
    .optional(),
  capabilities: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        enabled: z.boolean(),
      })
    )
    .optional(),
});

// =============================================================================
// Type exports
// =============================================================================

export type GetConfigResult = z.infer<typeof GetConfigResultSchema>;
export type SetConfigResult = z.infer<typeof SetConfigResultSchema>;
export type DeleteConfigResult = z.infer<typeof DeleteConfigResultSchema>;
export type ListConfigsResult = z.infer<typeof ListConfigsResultSchema>;

export type ListCapabilitiesResult = z.infer<typeof ListCapabilitiesResultSchema>;
export type GetCapabilityResult = z.infer<typeof GetCapabilityResultSchema>;
export type SetCapabilityEnabledResult = z.infer<typeof SetCapabilityEnabledResultSchema>;

export type ListAiToolsResult = z.infer<typeof ListAiToolsResultSchema>;
export type SetAiToolEnabledResult = z.infer<typeof SetAiToolEnabledResultSchema>;
export type GetAiToolStatsResult = z.infer<typeof GetAiToolStatsResultSchema>;

export type ListSurfacesResult = z.infer<typeof ListSurfacesResultSchema>;
export type GetSurfaceResult = z.infer<typeof GetSurfaceResultSchema>;

export type ListExperiencesResult = z.infer<typeof ListExperiencesResultSchema>;
export type GetExperienceResult = z.infer<typeof GetExperienceResultSchema>;

export type GetActiveVariantResult = z.infer<typeof GetActiveVariantResultSchema>;
export type SetActiveVariantResult = z.infer<typeof SetActiveVariantResultSchema>;

export type GetAuditLogResult = z.infer<typeof GetAuditLogResultSchema>;

export type HealthCheckResult = z.infer<typeof HealthCheckResultSchema>;
export type GetStatusResult = z.infer<typeof GetStatusResultSchema>;
