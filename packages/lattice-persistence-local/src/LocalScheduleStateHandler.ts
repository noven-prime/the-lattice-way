/**
 * File-backed schedule state handler for local/single-node deployments.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  ScheduleRunResult,
  ScheduleStateHandler,
  ScopeContext,
} from '@the-lattice-way/core';

export interface LocalScheduleStateHandlerOptions {
  dataDir: string;
  filename?: string;
}

interface Row {
  enabled?: boolean;
  lastRun?: ScheduleRunResult;
}

function key(scheduleId: string, scope: ScopeContext): string {
  return `${scheduleId}|${scope.type}|${scope.id}`;
}

export class LocalScheduleStateHandler implements ScheduleStateHandler {
  private readonly filePath: string;

  constructor(opts: LocalScheduleStateHandlerOptions) {
    this.filePath = path.join(opts.dataDir, opts.filename ?? 'schedule-state.json');
  }

  async getEnabled(scheduleId: string, scope: ScopeContext): Promise<boolean | null> {
    const rows = await this.readAll();
    const row = rows[key(scheduleId, scope)];
    return row?.enabled ?? null;
  }

  async setEnabled(scheduleId: string, scope: ScopeContext, enabled: boolean): Promise<void> {
    const rows = await this.readAll();
    const k = key(scheduleId, scope);
    rows[k] = { ...(rows[k] ?? {}), enabled };
    await this.writeAll(rows);
  }

  async getLastRun(scheduleId: string, scope: ScopeContext): Promise<ScheduleRunResult | null> {
    const rows = await this.readAll();
    const row = rows[key(scheduleId, scope)];
    if (!row?.lastRun) return null;
    return {
      ...row.lastRun,
      firedAt: new Date(row.lastRun.firedAt),
    };
  }

  async recordRun(
    scheduleId: string,
    scope: ScopeContext,
    result: ScheduleRunResult
  ): Promise<void> {
    const rows = await this.readAll();
    const k = key(scheduleId, scope);
    rows[k] = { ...(rows[k] ?? {}), lastRun: result };
    await this.writeAll(rows);
  }

  private async readAll(): Promise<Record<string, Row>> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return JSON.parse(raw) as Record<string, Row>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
  }

  private async writeAll(rows: Record<string, Row>): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(rows, null, 2), 'utf8');
  }
}
