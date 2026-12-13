import type { ScheduleRunnerDriver } from '../types.js';

/**
 * Test / disabled driver. Registers schedules but never fires them.
 * `force-fire` on the runner still works for tests.
 */
export class NoopScheduleDriver implements ScheduleRunnerDriver {
  readonly id = 'noop';
  private readonly registrations = new Map<string, { cron: string }>();

  async register(params: {
    id: string;
    cron: string;
    timezone?: string;
    onFire: () => Promise<void>;
  }): Promise<void> {
    this.registrations.set(params.id, { cron: params.cron });
  }

  async unregister(id: string): Promise<void> {
    this.registrations.delete(id);
  }

  async start(): Promise<void> {
    // no-op
  }

  async stop(): Promise<void> {
    // no-op
  }

  listRegistered(): Array<{ id: string; cron: string; nextFire: Date | null }> {
    return Array.from(this.registrations.entries()).map(([id, v]) => ({
      id,
      cron: v.cron,
      nextFire: null,
    }));
  }
}
