import type { LlmChatOptions } from '../types.js';
import type { LlmMiddleware } from './types.js';

export interface BudgetScope {
  scopeType?: string;
  scopeId?: string;
  userId?: string;
  capabilityId?: string;
}

export interface BudgetHandler {
  /**
   * Check whether the caller is within budget. Resolve with true to allow,
   * false to reject. May throw to surface specific error detail.
   */
  check(scope: BudgetScope): Promise<boolean>;

  /** Record usage after a successful call. */
  record(scope: BudgetScope, tokens: number, cents?: number): Promise<void>;
}

export class BudgetExceededError extends Error {
  constructor(public readonly scope: BudgetScope) {
    super('LLM budget exceeded for scope');
    this.name = 'BudgetExceededError';
  }
}

export interface BudgetMiddlewareOptions {
  handler: BudgetHandler;
}

function toScope(opts: LlmChatOptions): BudgetScope {
  return {
    scopeType: opts.scopeType,
    scopeId: opts.scopeId,
    userId: opts.userId,
    capabilityId: opts.capabilityId,
  };
}

export function createBudgetMiddleware(opts: BudgetMiddlewareOptions): LlmMiddleware {
  return {
    id: 'budget',
    order: 20,
    async apply(ctx, next) {
      const scope = toScope(ctx.options);
      const allowed = await opts.handler.check(scope);
      if (!allowed) throw new BudgetExceededError(scope);
      const result = await next(ctx.options);
      opts.handler
        .record(scope, result.inputTokens + result.outputTokens)
        .catch(() => {});
      return result;
    },
  };
}
