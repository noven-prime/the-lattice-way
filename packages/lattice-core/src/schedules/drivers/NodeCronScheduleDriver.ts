import type { ScheduleRunnerDriver } from '../types.js';

/**
 * Minimal node-cron type surface. We keep this adapter independent of a
 * specific node-cron version so callers can bring their own.
 */
export interface NodeCronLike {
  schedule(
    expression: string,
    fn: () => void,
    options?: { scheduled?: boolean; timezone?: string }
  ): NodeCronTask;
  validate(expression: string): boolean;
}

export interface NodeCronTask {
  start(): void;
  stop(): void;
}

export interface NodeCronScheduleDriverOptions {
  cron: NodeCronLike;
}

/**
 * In-process cron driver backed by `node-cron`. Suitable for dev and
 * single-worker deployments. Multi-worker setups should use an external driver
 * (BullMQ, Temporal, etc.) to avoid duplicate fires.
 */
export class NodeCronScheduleDriver implements ScheduleRunnerDriver {
  readonly id = 'node-cron';
  private readonly cron: NodeCronLike;
  private readonly tasks = new Map<
    string,
    { task: NodeCronTask; cron: string; timezone?: string }
  >();
  private started = false;

  constructor(opts: NodeCronScheduleDriverOptions) {
    this.cron = opts.cron;
  }

  async register(params: {
    id: string;
    cron: string;
    timezone?: string;
    onFire: () => Promise<void>;
  }): Promise<void> {
    if (!this.cron.validate(params.cron)) {
      throw new Error(`Invalid cron expression for schedule "${params.id}": ${params.cron}`);
    }
    const task = this.cron.schedule(
      params.cron,
      () => {
        params.onFire().catch((err) => {
          // Driver-level errors are swallowed; the runner handles per-scope failures.
          // eslint-disable-next-line no-console
          console.error(`[schedule:${params.id}] fire error`, err);
        });
      },
      { scheduled: this.started, timezone: params.timezone }
    );
    this.tasks.set(params.id, { task, cron: params.cron, timezone: params.timezone });
  }

  async unregister(id: string): Promise<void> {
    const entry = this.tasks.get(id);
    if (!entry) return;
    entry.task.stop();
    this.tasks.delete(id);
  }

  async start(): Promise<void> {
    this.started = true;
    for (const { task } of this.tasks.values()) task.start();
  }

  async stop(): Promise<void> {
    this.started = false;
    for (const { task } of this.tasks.values()) task.stop();
  }

  listRegistered(): Array<{ id: string; cron: string; nextFire: Date | null }> {
    return Array.from(this.tasks.entries()).map(([id, v]) => ({
      id,
      cron: v.cron,
      nextFire: null, // node-cron doesn't expose this uniformly
    }));
  }
}
