/**
 * Audit Service Actions
 *
 * Actions for accessing audit logs.
 */

import type { ApiServiceAction } from '../types.js';
import type { ServiceContext } from '../../middleware/types.js';
import type { ConfigEntityType } from '../../config/types.js';
import { GetAuditLogParamsSchema, type GetAuditLogParams } from '../schemas/requests.js';
import { GetAuditLogResultSchema, type GetAuditLogResult } from '../schemas/responses.js';

/**
 * Get audit log action
 */
export const getAuditLogAction: ApiServiceAction<
  GetAuditLogParams,
  GetAuditLogResult,
  typeof GetAuditLogParamsSchema,
  typeof GetAuditLogResultSchema
> = {
  id: 'audit.getLog',
  name: 'Get Audit Log',
  description: 'Retrieve audit log entries with optional filtering',
  category: 'audit',
  paramsSchema: GetAuditLogParamsSchema,
  resultSchema: GetAuditLogResultSchema,
  readOnly: true,
  requiredScope: 'admin',

  async execute(params: GetAuditLogParams, context: ServiceContext): Promise<GetAuditLogResult> {
    const persistence = context.runtime.getPersistence();

    // Audit support is optional on persistence providers.
    if (!persistence.getAuditLog) {
      return { entries: [], hasMore: false, total: 0 };
    }

    const result = await persistence.getAuditLog({
      category: params.category,
      action: params.action ?? params.actionId,
      entityType: params.entityType as ConfigEntityType | undefined,
      entityId: params.entityId,
      userId: params.userId,
      tenantId: params.tenantId,
      startDate: params.startDate ? new Date(params.startDate) : undefined,
      endDate: params.endDate ? new Date(params.endDate) : undefined,
      limit: params.limit,
      cursor: params.cursor,
    });

    return {
      entries: result.entries.map((entry) => ({
        ...(entry.id ? { id: entry.id } : {}),
        timestamp: new Date(entry.timestamp).toISOString(),
        userId: entry.userId,
        ...(entry.tenantId ? { tenantId: entry.tenantId } : {}),
        category: entry.category,
        action: entry.action,
        ...(entry.entityType ? { entityType: entry.entityType } : {}),
        ...(entry.entityId ? { entityId: entry.entityId } : {}),
        ...(entry.previousValue !== undefined ? { previousValue: entry.previousValue } : {}),
        ...(entry.newValue !== undefined ? { newValue: entry.newValue } : {}),
        ...(entry.metadata ? { metadata: entry.metadata } : {}),
      })),
      cursor: result.nextCursor,
      hasMore: Boolean(result.nextCursor),
      total: result.total,
    };
  },
};

export const auditActions = [getAuditLogAction];
