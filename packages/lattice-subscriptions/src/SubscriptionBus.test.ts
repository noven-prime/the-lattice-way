import { describe, it, expect } from 'vitest';
import { SubscriptionBus } from './SubscriptionBus.js';
import { InMemorySubscriptionStorage } from './storage/InMemorySubscriptionStorage.js';
import type {
  Subscription,
  SubscriptionDataSource,
  SubscriptionDispatch,
  SubscriptionEvaluator,
} from './types.js';

type Snapshot = { value: number };

/** A bus over one mutable value per target, with a "changed" evaluator that needs prior data. */
function setup() {
  const values = new Map<string, number>([['t1', 0]]);
  const source: SubscriptionDataSource<Snapshot> = {
    id: 'values',
    supports: () => true,
    fetchBatch: async (targets) =>
      new Map(targets.filter((t) => values.has(t)).map((t) => [t, { value: values.get(t)! }])),
  };
  const changed: SubscriptionEvaluator<Snapshot> = {
    id: 'changed',
    conditionType: 'changed',
    evaluate: async ({ currentData, priorData }) => ({
      fires: priorData !== null && priorData.value !== currentData.value,
      payload: currentData.value,
    }),
  };
  const storage = new InMemorySubscriptionStorage();
  const bus = new SubscriptionBus({ storage, sources: [source], evaluators: [changed] });
  const dispatched: SubscriptionDispatch[] = [];
  bus.onDispatch('cap', (d) => {
    dispatched.push(d);
  });
  const subscribe = (overrides: Partial<Subscription> = {}) =>
    bus.subscribe({
      subscriberId: 'user-1',
      capabilityId: 'cap',
      target: 't1',
      condition: { type: 'changed' },
      delivery: { mode: 'level' },
      expiration: { type: 'never' },
      ...overrides,
    });
  const tracked = (id: string) => {
    const internals = bus as unknown as {
      priorData: Map<string, unknown>;
      firedOnLastPoll: Set<string>;
    };
    return internals.priorData.has(id) || internals.firedOnLastPoll.has(id);
  };
  return { bus, storage, values, dispatched, subscribe, tracked };
}

describe('SubscriptionBus prior data', () => {
  it('lets two subscriptions with the same condition type and target both see a change', async () => {
    const { bus, values, dispatched, subscribe } = setup();
    const a = await subscribe();
    const b = await subscribe({ subscriberId: 'user-2' });

    await bus.pollOnce(); // baseline
    values.set('t1', 1);
    await bus.pollOnce();

    expect(dispatched.map((d) => d.subscriptionId).sort()).toEqual([a.id, b.id].sort());
  });

  it('gives a subscription added later its own baseline', async () => {
    const { bus, values, dispatched, subscribe } = setup();
    await subscribe();
    await bus.pollOnce();
    values.set('t1', 1);
    await bus.pollOnce();

    // A new subscription's first poll is a baseline, not a change.
    const late = await subscribe({ subscriberId: 'user-2' });
    dispatched.length = 0;
    await bus.pollOnce();
    expect(dispatched.find((d) => d.subscriptionId === late.id)).toBeUndefined();

    values.set('t1', 2);
    await bus.pollOnce();
    expect(dispatched.find((d) => d.subscriptionId === late.id)?.payload).toBe(2);
  });

  it('forgets a subscription on unsubscribe', async () => {
    const { bus, values, subscribe, tracked } = setup();
    const sub = await subscribe();
    await bus.pollOnce();
    values.set('t1', 1);
    await bus.pollOnce();
    expect(tracked(sub.id)).toBe(true);

    await bus.unsubscribe(sub.id);
    expect(tracked(sub.id)).toBe(false);
  });

  it('forgets subscriptions cancelled for a subscriber', async () => {
    const { bus, subscribe, tracked } = setup();
    const sub = await subscribe();
    await bus.pollOnce();

    await bus.cancelAllForSubscriber('user-1');
    expect(tracked(sub.id)).toBe(false);
  });

  it('forgets a subscription when it expires', async () => {
    const { bus, values, subscribe, tracked } = setup();
    const sub = await subscribe({ expiration: { type: 'count', value: 1 } });
    await bus.pollOnce();
    values.set('t1', 1);
    await bus.pollOnce(); // fires once, reaching its count
    await bus.pollOnce(); // expires

    expect(tracked(sub.id)).toBe(false);
  });

  it('forgets a subscription deleted straight from storage', async () => {
    const { bus, storage, subscribe, tracked } = setup();
    const sub = await subscribe();
    const other = await subscribe({ subscriberId: 'user-2' });
    await bus.pollOnce();

    await storage.delete(sub.id);
    await bus.pollOnce();
    expect(tracked(sub.id)).toBe(false);
    expect(tracked(other.id)).toBe(true);
  });

  it('keeps a paused subscription’s state for when it resumes', async () => {
    const { bus, values, dispatched, subscribe, tracked } = setup();
    const sub = await subscribe();
    await bus.pollOnce();

    await bus.pause(sub.id);
    await bus.pollOnce();
    expect(tracked(sub.id)).toBe(true);

    await bus.resume(sub.id);
    values.set('t1', 1);
    await bus.pollOnce();
    expect(dispatched.map((d) => d.subscriptionId)).toEqual([sub.id]);
  });

  it('reports distinct targets as active targets', async () => {
    const { bus, values, subscribe } = setup();
    values.set('t2', 0);
    await subscribe();
    await subscribe({ subscriberId: 'user-2' });
    await subscribe({ target: 't2' });
    await bus.pollOnce();

    expect(bus.getStatus().activeTargets).toBe(2);
  });
});
