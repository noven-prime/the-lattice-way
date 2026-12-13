/**
 * Subscription bus for external-condition pub/sub.
 *
 * Applications supply sources (fetch current data for targets) and evaluators
 * (decide whether a condition fires given current + prior data). The bus
 * polls on a cadence, dedupes targets, and dispatches fire events.
 */

export interface SubscriptionCondition {
  type: string;
  [key: string]: unknown;
}

export interface SubscriptionExpiration {
  type: 'never' | 'datetime' | 'duration' | 'count';
  value?: string | number;
}

export type SubscriptionDeliveryMode = 'once' | 'edge' | 'level' | 'interval' | 'throttled';

export interface SubscriptionDelivery {
  mode: SubscriptionDeliveryMode;
  intervalSec?: number;
}

export interface Subscription {
  id: string;
  subscriberId: string;
  capabilityId: string;
  target: string;
  condition: SubscriptionCondition;
  delivery: SubscriptionDelivery;
  expiration: SubscriptionExpiration;
  paused: boolean;
  createdAt: Date;
  lastFiredAt: Date | null;
  fireCount: number;
  metadata?: Record<string, unknown>;
}

export interface SubscriptionDispatch {
  subscriptionId: string;
  target: string;
  condition: SubscriptionCondition;
  triggeredAt: Date;
  payload: unknown;
}

export interface SubscriptionDataSource<TData = unknown> {
  readonly id: string;
  supports(target: string): boolean;
  fetchBatch(targets: string[]): Promise<Map<string, TData>>;
}

export interface SubscriptionEvaluator<TData = unknown> {
  readonly id: string;
  readonly conditionType: string;
  evaluate(params: {
    condition: SubscriptionCondition;
    currentData: TData;
    priorData: TData | null;
    subscription: Subscription;
  }): Promise<{ fires: boolean; payload?: unknown }>;
}

export type SubscriptionDispatchHandler = (
  dispatch: SubscriptionDispatch
) => Promise<void> | void;

export interface SubscriptionStorage {
  save(sub: Subscription): Promise<void>;
  update(id: string, partial: Partial<Subscription>): Promise<void>;
  delete(id: string): Promise<void>;
  findById(id: string): Promise<Subscription | null>;
  findActive(): Promise<Subscription[]>;
  findByFilters(filters: {
    subscriberId?: string;
    capabilityId?: string;
    target?: string;
  }): Promise<Subscription[]>;
  recordFire(id: string, firedAt: Date): Promise<void>;
}

export interface SubscriptionBusConfig {
  storage: SubscriptionStorage;
  sources: SubscriptionDataSource[];
  evaluators: SubscriptionEvaluator[];
  pollIntervalSec?: number;
  maxTargetsPerPoll?: number;
  maxBatchSize?: number;
  maxDispatchConcurrency?: number;
}
