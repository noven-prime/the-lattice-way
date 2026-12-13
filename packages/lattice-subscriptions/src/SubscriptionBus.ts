import { randomUUID } from './internal/portable-crypto.js';
import { isExpired, shouldDispatch } from './delivery-modes.js';
import type {
  Subscription,
  SubscriptionBusConfig,
  SubscriptionDataSource,
  SubscriptionDispatch,
  SubscriptionDispatchHandler,
  SubscriptionEvaluator,
  SubscriptionExpiration,
} from './types.js';

export interface SubscriptionBusStatus {
  running: boolean;
  subscriptionCount: number;
  activeTargets: number;
  lastPollAt: Date | null;
  lastPollDurationMs: number | null;
  errors24h: number;
}

/**
 * General-purpose subscription bus. Polls on cadence, dedupes targets,
 * batches fetches, evaluates conditions, dispatches through delivery modes.
 */
export class SubscriptionBus {
  private readonly storage;
  private readonly sources: SubscriptionDataSource[];
  private readonly evaluators = new Map<string, SubscriptionEvaluator>();
  private readonly pollIntervalSec: number;
  private readonly maxTargetsPerPoll: number;
  private readonly maxBatchSize: number;
  private readonly maxDispatchConcurrency: number;

  private readonly handlersByCapability = new Map<string, Set<SubscriptionDispatchHandler>>();
  /** Each subscription's data from its previous evaluation, keyed by subscription id. */
  private readonly priorData = new Map<string, unknown>();
  private readonly firedOnLastPoll = new Set<string>();
  private activeTargets = 0;

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private lastPollAt: Date | null = null;
  private lastPollDurationMs: number | null = null;
  private errors24h = 0;

  constructor(config: SubscriptionBusConfig) {
    this.storage = config.storage;
    this.sources = config.sources;
    for (const evaluator of config.evaluators) {
      this.evaluators.set(evaluator.conditionType, evaluator);
    }
    this.pollIntervalSec = config.pollIntervalSec ?? 15;
    this.maxTargetsPerPoll = config.maxTargetsPerPoll ?? 500;
    this.maxBatchSize = config.maxBatchSize ?? 50;
    this.maxDispatchConcurrency = config.maxDispatchConcurrency ?? 20;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.schedulePoll();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async subscribe(
    params: Omit<Subscription, 'id' | 'createdAt' | 'lastFiredAt' | 'fireCount' | 'paused'>
  ): Promise<Subscription> {
    const sub: Subscription = {
      ...params,
      id: randomUUID(),
      createdAt: new Date(),
      lastFiredAt: null,
      fireCount: 0,
      paused: false,
    };
    await this.storage.save(sub);
    return sub;
  }

  async unsubscribe(id: string): Promise<void> {
    await this.storage.delete(id);
    this.forget(id);
  }

  async pause(id: string): Promise<void> {
    await this.storage.update(id, { paused: true });
  }

  async resume(id: string): Promise<void> {
    await this.storage.update(id, { paused: false });
  }

  async update(
    id: string,
    changes: Partial<Pick<Subscription, 'condition' | 'delivery' | 'expiration' | 'metadata'>>
  ): Promise<Subscription> {
    await this.storage.update(id, changes);
    const next = await this.storage.findById(id);
    if (!next) throw new Error(`Subscription "${id}" not found after update`);
    return next;
  }

  get(id: string): Promise<Subscription | null> {
    return this.storage.findById(id);
  }

  list(filters?: {
    subscriberId?: string;
    capabilityId?: string;
    target?: string;
  }): Promise<Subscription[]> {
    return this.storage.findByFilters(filters ?? {});
  }

  async cancelAllForSubscriber(subscriberId: string): Promise<number> {
    const subs = await this.storage.findByFilters({ subscriberId });
    for (const s of subs) {
      await this.storage.delete(s.id);
      this.forget(s.id);
    }
    return subs.length;
  }

  onDispatch(capabilityId: string, handler: SubscriptionDispatchHandler): () => void {
    let set = this.handlersByCapability.get(capabilityId);
    if (!set) {
      set = new Set();
      this.handlersByCapability.set(capabilityId, set);
    }
    set.add(handler);
    return () => {
      set!.delete(handler);
      if (set!.size === 0) this.handlersByCapability.delete(capabilityId);
    };
  }

  getStatus(): SubscriptionBusStatus {
    return {
      running: this.running,
      subscriptionCount: 0, // Populated in poll; cheap sync answer
      activeTargets: this.activeTargets,
      lastPollAt: this.lastPollAt,
      lastPollDurationMs: this.lastPollDurationMs,
      errors24h: this.errors24h,
    };
  }

  /**
   * Force one poll cycle now. Mainly for tests.
   */
  async pollOnce(): Promise<void> {
    await this.runPoll();
  }

  private schedulePoll(): void {
    if (!this.running) return;
    this.pollTimer = setTimeout(() => {
      this.runPoll().finally(() => this.schedulePoll());
    }, this.pollIntervalSec * 1000);
  }

  private async runPoll(): Promise<void> {
    const started = Date.now();
    const now = new Date();
    try {
      const active = await this.storage.findActive();

      // Expire stale subs.
      for (const sub of active) {
        if (isExpired(sub, now)) {
          await this.storage.delete(sub.id);
          this.forget(sub.id);
        }
      }

      await this.pruneDeleted(active);

      const live = active.filter((s) => !isExpired(s, now));
      this.activeTargets = new Set(live.map((s) => s.target)).size;
      if (!live.length) {
        return;
      }

      // Dedupe targets and gather data source plan.
      const targetsBySource = new Map<SubscriptionDataSource, string[]>();
      for (const sub of live) {
        const source = this.sources.find((s) => s.supports(sub.target));
        if (!source) continue;
        let list = targetsBySource.get(source);
        if (!list) {
          list = [];
          targetsBySource.set(source, list);
        }
        if (!list.includes(sub.target)) list.push(sub.target);
      }

      // Fetch per source in parallel, chunked.
      const dataBySource = new Map<SubscriptionDataSource, Map<string, unknown>>();
      await Promise.all(
        Array.from(targetsBySource.entries()).map(async ([source, targets]) => {
          const chunks: string[][] = [];
          for (let i = 0; i < targets.length; i += this.maxBatchSize) {
            chunks.push(targets.slice(i, i + this.maxBatchSize));
          }
          const merged = new Map<string, unknown>();
          for (const chunk of chunks) {
            try {
              const res = await source.fetchBatch(chunk);
              for (const [k, v] of res) merged.set(k, v);
            } catch {
              this.errors24h++;
            }
          }
          dataBySource.set(source, merged);
        })
      );

      // Evaluate each sub.
      const dispatches: SubscriptionDispatch[] = [];
      for (const sub of live) {
        const source = this.sources.find((s) => s.supports(sub.target));
        if (!source) continue;
        const map = dataBySource.get(source);
        if (!map) continue;
        const current = map.get(sub.target);
        if (current === undefined) continue;

        const evaluator = this.evaluators.get(sub.condition.type);
        if (!evaluator) continue;

        try {
          // Per subscription: two subscriptions on the same target and condition
          // type each compare against what they themselves last saw.
          const priorData = this.priorData.has(sub.id) ? this.priorData.get(sub.id) : null;
          const result = await evaluator.evaluate({
            condition: sub.condition,
            currentData: current,
            priorData,
            subscription: sub,
          });
          this.priorData.set(sub.id, current);

          const priorFiredOnLastPoll = this.firedOnLastPoll.has(sub.id);
          if (result.fires && shouldDispatch(sub, sub.delivery, now, priorFiredOnLastPoll)) {
            dispatches.push({
              subscriptionId: sub.id,
              target: sub.target,
              condition: sub.condition,
              triggeredAt: now,
              payload: result.payload ?? current,
            });
            await this.storage.recordFire(sub.id, now);
            this.firedOnLastPoll.add(sub.id);
          } else if (!result.fires) {
            this.firedOnLastPoll.delete(sub.id);
          }
        } catch {
          this.errors24h++;
        }
      }

      // Dispatch with bounded concurrency.
      if (dispatches.length) {
        await this.dispatchAll(dispatches);
      }
    } finally {
      this.lastPollAt = now;
      this.lastPollDurationMs = Date.now() - started;
    }
  }

  /** Drop the per-subscription state of a subscription that no longer exists. */
  private forget(id: string): void {
    this.priorData.delete(id);
    this.firedOnLastPoll.delete(id);
  }

  /**
   * Forget state for subscriptions deleted outside this bus (another process
   * sharing the storage, or a direct storage delete). Paused subscriptions are
   * not in `active` but still exist, so they keep their state for resume.
   */
  private async pruneDeleted(active: Subscription[]): Promise<void> {
    const activeIds = new Set(active.map((s) => s.id));
    const tracked = new Set([...this.priorData.keys(), ...this.firedOnLastPoll]);
    for (const id of tracked) {
      if (activeIds.has(id)) continue;
      if (!(await this.storage.findById(id))) this.forget(id);
    }
  }

  private async dispatchAll(dispatches: SubscriptionDispatch[]): Promise<void> {
    const queue = [...dispatches];
    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(this.maxDispatchConcurrency, queue.length); i++) {
      workers.push(
        (async () => {
          while (queue.length) {
            const d = queue.shift();
            if (!d) break;
            const sub = await this.storage.findById(d.subscriptionId);
            if (!sub) continue;
            const handlers = this.handlersByCapability.get(sub.capabilityId);
            if (!handlers) continue;
            for (const h of handlers) {
              try {
                await h(d);
              } catch {
                this.errors24h++;
              }
            }
          }
        })()
      );
    }
    await Promise.all(workers);
  }
}

// Re-export helpers for callers that want direct access.
export { isExpired, shouldDispatch };
export type { SubscriptionExpiration };
