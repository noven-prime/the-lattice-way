import type { ScopeContext } from '../../types/context.js';
import type { ScheduleRunResult, ScheduleStateHandler } from '../types.js';

function key(scheduleId: string, scope: ScopeContext): string {
  return `${scheduleId}|${scope.type}|${scope.id}`;
}

export class InMemoryScheduleStateHandler implements ScheduleStateHandler {
  private readonly enabled = new Map<string, boolean>();
  private readonly lastRun = new Map<string, ScheduleRunResult>();

  async getEnabled(scheduleId: string, scope: ScopeContext): Promise<boolean | null> {
    const k = key(scheduleId, scope);
    return this.enabled.has(k) ? this.enabled.get(k)! : null;
  }

  async setEnabled(scheduleId: string, scope: ScopeContext, enabled: boolean): Promise<void> {
    this.enabled.set(key(scheduleId, scope), enabled);
  }

  async getLastRun(scheduleId: string, scope: ScopeContext): Promise<ScheduleRunResult | null> {
    return this.lastRun.get(key(scheduleId, scope)) ?? null;
  }

  async recordRun(
    scheduleId: string,
    scope: ScopeContext,
    result: ScheduleRunResult
  ): Promise<void> {
    this.lastRun.set(key(scheduleId, scope), result);
  }
}
