import { randomUUID } from '../internal/portable-crypto.js';
import type { LockManager } from '../locks/index.js';
import type { ScopeContext } from '../types/context.js';
import type {
  ScheduleDefinition,
  ScheduleFireContext,
  ScheduleRunnerConfig,
  ScheduleRunnerDriver,
  ScheduleStateHandler,
  ScheduleRunResult,
} from './types.js';

export type ScheduleEvent =
  | { type: 'fired'; scheduleId: string; capabilityId: string; scope: ScopeContext; fireTime: Date }
  | { type: 'completed'; scheduleId: string; capabilityId: string; scope: ScopeContext; durationMs: number }
  | { type: 'failed'; scheduleId: string; capabilityId: string; scope: ScopeContext; error: string; durationMs: number }
  | { type: 'skipped'; scheduleId: string; capabilityId: string; scope: ScopeContext; reason: string };

export type ScheduleEventHandler = (event: ScheduleEvent) => void;

export interface ScheduleRegistration {
  definition: ScheduleDefinition;
  capabilityId: string;
  /** Invoked per-scope with the fire context. Return resolves on success. */
  handler: (scope: ScopeContext, fireCtx: ScheduleFireContext) => Promise<void>;
}

export interface ScheduleListing {
  scheduleId: string;
  capabilityId: string;
  cron: string;
  scope: string;
  enabled: boolean;
  lastFiredAt: Date | null;
  lastStatus: 'success' | 'failure' | null;
  nextFireAt: Date | null;
}

/**
 * Orchestrates schedule fan-out across scopes. Capabilities register schedules;
 * the runner evaluates gates, acquires locks, invokes handlers, emits events,
 * and records run state.
 */
export class ScheduleRunner {
  private readonly driver: ScheduleRunnerDriver;
  private readonly stateHandler: ScheduleStateHandler | null;
  private readonly maxFanoutConcurrency: number;
  private readonly registrations = new Map<string, ScheduleRegistration>();
  private readonly eventHandlers = new Set<ScheduleEventHandler>();
  private readonly tierGate?: (tier: string, scope: ScopeContext) => Promise<boolean>;
  private readonly featureGate?: (feature: string, scope: ScopeContext) => Promise<boolean>;

  constructor(
    private readonly locks: LockManager,
    private readonly resolveScopes: (scope: string) => ScopeContext[],
    config: ScheduleRunnerConfig
  ) {
    this.driver = config.driver;
    this.stateHandler = config.stateHandler ?? null;
    this.maxFanoutConcurrency = config.maxFanoutConcurrency ?? 50;
    this.tierGate = config.tierGatePredicate;
    this.featureGate = config.featureGatePredicate;
  }

  register(reg: ScheduleRegistration): void {
    if (this.registrations.has(reg.definition.id)) {
      throw new Error(`Schedule "${reg.definition.id}" already registered`);
    }
    this.registrations.set(reg.definition.id, reg);
  }

  onEvent(handler: ScheduleEventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  private emit(event: ScheduleEvent): void {
    for (const h of this.eventHandlers) {
      try {
        h(event);
      } catch {
        /* swallow */
      }
    }
  }

  async initialize(): Promise<void> {
    for (const reg of this.registrations.values()) {
      if (reg.definition.enabled === false) continue;
      await this.driver.register({
        id: reg.definition.id,
        cron: reg.definition.cron,
        timezone: reg.definition.timezone,
        onFire: () => this.fireAll(reg),
      });
    }
  }

  async start(): Promise<void> {
    await this.driver.start();
  }

  async stop(): Promise<void> {
    await this.driver.stop();
  }

  listSchedules(): ScheduleListing[] {
    return Array.from(this.registrations.values()).map((reg) => ({
      scheduleId: reg.definition.id,
      capabilityId: reg.capabilityId,
      cron: reg.definition.cron,
      scope: reg.definition.scope,
      enabled: reg.definition.enabled !== false,
      lastFiredAt: null,
      lastStatus: null,
      nextFireAt: null,
    }));
  }

  async setEnabled(scheduleId: string, scope: ScopeContext, enabled: boolean): Promise<void> {
    if (!this.stateHandler) return;
    await this.stateHandler.setEnabled(scheduleId, scope, enabled);
  }

  async getEnabled(scheduleId: string, scope: ScopeContext): Promise<boolean> {
    if (!this.stateHandler) return true;
    const v = await this.stateHandler.getEnabled(scheduleId, scope);
    return v === null ? true : v;
  }

  async fire(scheduleId: string, scope?: ScopeContext): Promise<void> {
    const reg = this.registrations.get(scheduleId);
    if (!reg) throw new Error(`Schedule "${scheduleId}" not registered`);
    if (scope) await this.fireOne(reg, scope);
    else await this.fireAll(reg);
  }

  private async fireAll(reg: ScheduleRegistration): Promise<void> {
    const scopes = this.resolveScopes(reg.definition.scope);
    const cap = reg.definition.maxFanoutConcurrency ?? this.maxFanoutConcurrency;
    // Simple bounded-concurrency runner.
    const queue = [...scopes];
    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(cap, queue.length); i++) {
      workers.push(
        (async () => {
          while (queue.length) {
            const next = queue.shift();
            if (!next) break;
            await this.fireOne(reg, next).catch(() => {
              /* per-scope errors surface via events */
            });
          }
        })()
      );
    }
    await Promise.all(workers);
  }

  private async fireOne(reg: ScheduleRegistration, scope: ScopeContext): Promise<void> {
    const def = reg.definition;

    if (this.stateHandler) {
      const enabled = await this.stateHandler.getEnabled(def.id, scope);
      if (enabled === false) {
        this.emit({ type: 'skipped', scheduleId: def.id, capabilityId: reg.capabilityId, scope, reason: 'disabled' });
        return;
      }
    }

    if (def.featureGate && this.featureGate) {
      const ok = await this.featureGate(def.featureGate, scope);
      if (!ok) {
        this.emit({ type: 'skipped', scheduleId: def.id, capabilityId: reg.capabilityId, scope, reason: 'feature-gate' });
        return;
      }
    }

    if (def.tierGate && this.tierGate) {
      const ok = await this.tierGate(def.tierGate, scope);
      if (!ok) {
        this.emit({ type: 'skipped', scheduleId: def.id, capabilityId: reg.capabilityId, scope, reason: 'tier-gate' });
        return;
      }
    }

    const fireTime = new Date();
    this.emit({ type: 'fired', scheduleId: def.id, capabilityId: reg.capabilityId, scope, fireTime });

    const fireCtx: ScheduleFireContext = {
      scheduleId: def.id,
      capabilityId: reg.capabilityId,
      scope,
      fireTime,
      traceId: randomUUID(),
    };

    const concurrency = def.concurrency ?? 'lock';
    const run = async (): Promise<void> => {
      const started = Date.now();
      try {
        await reg.handler(scope, fireCtx);
        const durationMs = Date.now() - started;
        const result: ScheduleRunResult = { firedAt: fireTime, status: 'success', durationMs };
        await this.stateHandler?.recordRun(def.id, scope, result);
        this.emit({ type: 'completed', scheduleId: def.id, capabilityId: reg.capabilityId, scope, durationMs });
      } catch (err) {
        const durationMs = Date.now() - started;
        const message = err instanceof Error ? err.message : String(err);
        const result: ScheduleRunResult = {
          firedAt: fireTime,
          status: 'failure',
          error: message,
          durationMs,
        };
        await this.stateHandler?.recordRun(def.id, scope, result);
        this.emit({
          type: 'failed',
          scheduleId: def.id,
          capabilityId: reg.capabilityId,
          scope,
          error: message,
          durationMs,
        });
      }
    };

    if (concurrency === 'lock') {
      const lockKey = `schedule:${def.id}:${scope.type}:${scope.id}`;
      const ttlSec = def.lockTtlSec ?? Math.max(60, 60);
      if (!(await this.locks.isLocked(lockKey))) {
        await this.locks.withLock(lockKey, run, { ttlSec });
      } else {
        this.emit({ type: 'skipped', scheduleId: def.id, capabilityId: reg.capabilityId, scope, reason: 'locked' });
      }
    } else {
      await run();
    }
  }
}
