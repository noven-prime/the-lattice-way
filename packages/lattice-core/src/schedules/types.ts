import type { ScopeContext } from '../types/context.js';

export type ScheduleConcurrency = 'lock' | 'parallel' | 'queue';
export type ScheduleScope = 'global' | 'org' | 'team' | 'user' | string;

export interface ScheduleDefinition {
  id: string;
  cron: string;
  timezone?: string;
  /** Service handler method name */
  handler: string;
  scope: ScheduleScope;
  concurrency?: ScheduleConcurrency;
  lockTtlSec?: number;
  featureGate?: string;
  tierGate?: string;
  maxFanoutConcurrency?: number;
  enabled?: boolean;
  description?: string;
}

export interface ScheduleFireContext {
  scheduleId: string;
  capabilityId: string;
  scope: ScopeContext;
  fireTime: Date;
  traceId: string;
}

export interface ScheduleRunnerDriver {
  readonly id: string;
  register(params: {
    id: string;
    cron: string;
    timezone?: string;
    onFire: () => Promise<void>;
  }): Promise<void>;
  unregister(id: string): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  listRegistered(): Array<{ id: string; cron: string; nextFire: Date | null }>;
}

export interface ScheduleRunResult {
  firedAt: Date;
  status: 'success' | 'failure';
  error?: string;
  durationMs: number;
}

export interface ScheduleStateHandler {
  getEnabled(scheduleId: string, scope: ScopeContext): Promise<boolean | null>;
  setEnabled(scheduleId: string, scope: ScopeContext, enabled: boolean): Promise<void>;
  getLastRun(
    scheduleId: string,
    scope: ScopeContext
  ): Promise<ScheduleRunResult | null>;
  recordRun(
    scheduleId: string,
    scope: ScopeContext,
    result: ScheduleRunResult
  ): Promise<void>;
}

export interface ScheduleRunnerConfig {
  driver: ScheduleRunnerDriver;
  stateHandler?: ScheduleStateHandler;
  /** Cap simultaneous per-scope invocations across all schedules. Default: 50. */
  maxFanoutConcurrency?: number;
  /**
   * Predicate that returns true if the scope passes the tier gate.
   * Apps wire their own tier model.
   */
  tierGatePredicate?: (tier: string, scope: ScopeContext) => Promise<boolean>;
  /**
   * Predicate returning true if the feature gate is available at scope.
   * Apps wire their own feature gating.
   */
  featureGatePredicate?: (
    feature: string,
    scope: ScopeContext
  ) => Promise<boolean>;
}
