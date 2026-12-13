import type { ScopeContext } from '../../types/context.js';
import type { ScheduleRunResult, ScheduleStateHandler } from '../types.js';

export interface PrismaScheduleClient {
  lattice_schedule_state: {
    findUnique(args: {
      where: { scheduleId_scopeType_scopeId: { scheduleId: string; scopeType: string; scopeId: string } };
    }): Promise<Record<string, unknown> | null>;
    upsert(args: {
      where: { scheduleId_scopeType_scopeId: { scheduleId: string; scopeType: string; scopeId: string } };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }): Promise<unknown>;
  };
}

export interface PrismaScheduleStateHandlerOptions {
  prisma: PrismaScheduleClient;
}

export class PrismaScheduleStateHandler implements ScheduleStateHandler {
  private readonly prisma: PrismaScheduleClient;

  constructor(opts: PrismaScheduleStateHandlerOptions) {
    this.prisma = opts.prisma;
  }

  private pk(scheduleId: string, scope: ScopeContext) {
    return {
      scheduleId_scopeType_scopeId: {
        scheduleId,
        scopeType: scope.type,
        scopeId: scope.id,
      },
    };
  }

  async getEnabled(scheduleId: string, scope: ScopeContext): Promise<boolean | null> {
    const row = await this.prisma.lattice_schedule_state.findUnique({
      where: this.pk(scheduleId, scope),
    });
    if (!row) return null;
    return Boolean(row.enabled);
  }

  async setEnabled(scheduleId: string, scope: ScopeContext, enabled: boolean): Promise<void> {
    await this.prisma.lattice_schedule_state.upsert({
      where: this.pk(scheduleId, scope),
      create: {
        scheduleId,
        scopeType: scope.type,
        scopeId: scope.id,
        enabled,
      },
      update: { enabled },
    });
  }

  async getLastRun(scheduleId: string, scope: ScopeContext): Promise<ScheduleRunResult | null> {
    const row = await this.prisma.lattice_schedule_state.findUnique({
      where: this.pk(scheduleId, scope),
    });
    if (!row || !row.lastFiredAt) return null;
    return {
      firedAt: new Date(row.lastFiredAt as string | Date),
      status: (row.lastStatus as 'success' | 'failure') ?? 'success',
      error: (row.lastError as string | null) ?? undefined,
      durationMs: Number(row.lastDurationMs ?? 0),
    };
  }

  async recordRun(
    scheduleId: string,
    scope: ScopeContext,
    result: ScheduleRunResult
  ): Promise<void> {
    await this.prisma.lattice_schedule_state.upsert({
      where: this.pk(scheduleId, scope),
      create: {
        scheduleId,
        scopeType: scope.type,
        scopeId: scope.id,
        enabled: true,
        lastFiredAt: result.firedAt,
        lastStatus: result.status,
        lastError: result.error ?? null,
        lastDurationMs: result.durationMs,
      },
      update: {
        lastFiredAt: result.firedAt,
        lastStatus: result.status,
        lastError: result.error ?? null,
        lastDurationMs: result.durationMs,
      },
    });
  }
}
