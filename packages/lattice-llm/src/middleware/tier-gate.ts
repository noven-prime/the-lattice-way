import type { CapabilityTier, LlmChatOptions } from '../types.js';
import type { LlmMiddleware } from './types.js';

export interface TierGateScope {
  scopeType?: string;
  scopeId?: string;
  userId?: string;
  capabilityId?: string;
}

export interface TierGateHandler {
  /**
   * Return true to permit the requested tier for the scope, false to reject.
   * May return an alternate tier to downgrade in place (e.g. 'reasoning' → 'balanced').
   */
  check(
    tier: CapabilityTier,
    scope: TierGateScope
  ): Promise<true | false | CapabilityTier>;
}

export class TierNotPermittedError extends Error {
  constructor(public readonly tier: CapabilityTier) {
    super(`LLM tier "${tier}" is not permitted for this scope`);
    this.name = 'TierNotPermittedError';
  }
}

export interface TierGateMiddlewareOptions {
  handler: TierGateHandler;
}

function toScope(opts: LlmChatOptions): TierGateScope {
  return {
    scopeType: opts.scopeType,
    scopeId: opts.scopeId,
    userId: opts.userId,
    capabilityId: opts.capabilityId,
  };
}

export function createTierGateMiddleware(
  opts: TierGateMiddlewareOptions
): LlmMiddleware {
  return {
    id: 'tier-gate',
    order: 10,
    async apply(ctx, next) {
      const requested = ctx.options.tier ?? 'balanced';
      const decision = await opts.handler.check(requested, toScope(ctx.options));
      if (decision === false) throw new TierNotPermittedError(requested);
      if (decision === true) return next(ctx.options);
      return next({ ...ctx.options, tier: decision });
    },
  };
}
