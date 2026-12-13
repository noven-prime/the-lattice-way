import {
  InMemorySubscriptionStorage,
  SubscriptionBus,
  type Subscription,
  type SubscriptionDataSource,
  type SubscriptionDispatch,
  type SubscriptionEvaluator,
} from '@the-lattice-way/subscriptions';
import type { Task } from './capability.ts';

type Snapshot = { tasks: Task[] };

export type Notification = { at: string; subscriptionId: string; message: string };

export const MAX_SUBSCRIPTIONS = 5;

/**
 * Targets look like `sandbox:<workspace id>:<nonce>`. The nonce gives each
 * subscription its own target: the bus keeps "prior data" per condition type
 * and target, so two subscriptions sharing both would share one change history.
 */
function workspaceOf(target: string): string {
  return target.split(':')[1] ?? '';
}

/**
 * One bus serves every sandbox. It polls the task stores every two seconds,
 * asks each condition's evaluator whether it fires, applies the delivery mode
 * and hands the result to the playground's dispatch handler.
 */
export function createSubscriptions(readTasks: (workspaceId: string) => Task[] | undefined) {
  let storage = new InMemorySubscriptionStorage();
  const feeds = new Map<string, Notification[]>();

  const source: SubscriptionDataSource<Snapshot> = {
    id: 'sandbox-tasks',
    supports: (target) => target.startsWith('sandbox:'),
    fetchBatch: async (targets) => {
      const out = new Map<string, Snapshot>();
      for (const target of targets) {
        const tasks = readTasks(workspaceOf(target));
        if (tasks) out.set(target, { tasks: tasks.map((t) => ({ ...t })) });
      }
      return out;
    },
  };

  const countAtLeast: SubscriptionEvaluator<Snapshot> = {
    id: 'count-at-least',
    conditionType: 'task-count-at-least',
    evaluate: async ({ condition, currentData }) => {
      const count = currentData.tasks.length;
      return { fires: count >= Number(condition.count), payload: { count } };
    },
  };

  const completed: SubscriptionEvaluator<Snapshot> = {
    id: 'completed',
    conditionType: 'task-completed',
    evaluate: async ({ condition, currentData, priorData }) => {
      const match = String(condition.match ?? '').toLowerCase();
      const wasDone = new Set(priorData?.tasks.filter((t) => t.done).map((t) => t.id) ?? []);
      const newlyDone = currentData.tasks.filter(
        (t) => t.done && !wasDone.has(t.id) && t.title.toLowerCase().includes(match),
      );
      // The first poll only records a baseline, so tasks already done don't fire.
      return {
        fires: priorData !== null && newlyDone.length > 0,
        payload: { titles: newlyDone.map((t) => t.title) },
      };
    },
  };

  const onDispatch = (dispatch: SubscriptionDispatch) => {
    const workspaceId = workspaceOf(dispatch.target);
    const payload = dispatch.payload as { count?: number; titles?: string[] };
    const message =
      dispatch.condition.type === 'task-count-at-least'
        ? `You have ${payload.count} tasks (at least ${dispatch.condition.count}).`
        : `Completed: ${payload.titles?.join(', ')}`;
    const feed = feeds.get(workspaceId) ?? [];
    feed.unshift({
      at: dispatch.triggeredAt.toISOString(),
      subscriptionId: dispatch.subscriptionId,
      message,
    });
    feed.length = Math.min(feed.length, 30);
    feeds.set(workspaceId, feed);
  };

  function createBus() {
    const next = new SubscriptionBus({
      storage,
      sources: [source],
      evaluators: [countAtLeast, completed],
      pollIntervalSec: 2,
    });
    next.onDispatch('playground', onDispatch);
    return next;
  }
  let bus = createBus();

  return {
    start: () => bus.start(),

    async subscribe(
      workspaceId: string,
      input: Pick<Subscription, 'condition' | 'delivery' | 'expiration'>,
    ): Promise<Subscription> {
      const existing = await storage.findByFilters({ subscriberId: workspaceId });
      if (existing.length >= MAX_SUBSCRIPTIONS) {
        throw Object.assign(new Error(`At most ${MAX_SUBSCRIPTIONS} subscriptions per sandbox.`), {
          code: 'LIMIT_REACHED',
        });
      }
      return bus.subscribe({
        subscriberId: workspaceId,
        capabilityId: 'playground',
        target: `sandbox:${workspaceId}:${crypto.randomUUID().slice(0, 8)}`,
        ...input,
      });
    },

    async list(workspaceId: string) {
      return storage.findByFilters({ subscriberId: workspaceId });
    },

    async unsubscribe(workspaceId: string, id: string) {
      const sub = await bus.get(id);
      if (sub?.subscriberId === workspaceId) await bus.unsubscribe(id);
    },

    feed: (workspaceId: string) => feeds.get(workspaceId) ?? [],

    async drop(workspaceId: string) {
      feeds.delete(workspaceId);
      await bus.cancelAllForSubscriber(workspaceId);
    },

    /** The daily reset: a new store and a new bus, so no subscription or change history survives. */
    async dropAll() {
      await bus.stop();
      feeds.clear();
      storage = new InMemorySubscriptionStorage();
      bus = createBus();
      await bus.start();
    },
  };
}
