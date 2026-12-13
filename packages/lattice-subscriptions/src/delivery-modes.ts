import type { Subscription, SubscriptionDelivery } from './types.js';

/**
 * Decide whether a fire should actually dispatch given the subscription's
 * delivery mode. Pure function — takes prior state via subscription fields.
 */
export function shouldDispatch(
  sub: Subscription,
  delivery: SubscriptionDelivery,
  now: Date,
  priorFiredOnLastPoll: boolean
): boolean {
  switch (delivery.mode) {
    case 'once':
      return sub.fireCount === 0;
    case 'edge':
      // Fire only on the rising edge (not firing → firing).
      return !priorFiredOnLastPoll;
    case 'level':
      // Fire on every poll where the condition holds.
      return true;
    case 'interval': {
      const intervalSec = delivery.intervalSec ?? 60;
      if (!sub.lastFiredAt) return true;
      return now.getTime() - sub.lastFiredAt.getTime() >= intervalSec * 1000;
    }
    case 'throttled': {
      // Throttle dispatches to at most one per intervalSec, but only while condition holds.
      const intervalSec = delivery.intervalSec ?? 60;
      if (!sub.lastFiredAt) return true;
      return now.getTime() - sub.lastFiredAt.getTime() >= intervalSec * 1000;
    }
    default:
      return false;
  }
}

export function isExpired(sub: Subscription, now: Date): boolean {
  const exp = sub.expiration;
  switch (exp.type) {
    case 'never':
      return false;
    case 'count':
      return sub.fireCount >= Number(exp.value ?? 0);
    case 'datetime':
      return new Date(String(exp.value)).getTime() <= now.getTime();
    case 'duration': {
      const createdAt = sub.createdAt.getTime();
      const ttlMs = Number(exp.value ?? 0);
      return now.getTime() - createdAt >= ttlMs;
    }
    default:
      return false;
  }
}
