import { sha256Hex } from '../internal/hash.js';
import type { LlmAuditHandler, LlmCallAuditEntry } from '../audit/types.js';
import type { LlmMiddleware } from './types.js';

export interface AuditMiddlewareOptions {
  handler: LlmAuditHandler;
  /** Include prompt hashes in audit (on by default — full prompts never persisted here). */
  includeSystemHash?: boolean;
}

/**
 * Pre-call audit middleware: records the attempt so partial failures are visible.
 * Order 30 — runs before cache and retry so all attempts get audited.
 */
export function createAuditPreMiddleware(opts: AuditMiddlewareOptions): LlmMiddleware {
  const includeHash = opts.includeSystemHash ?? true;
  return {
    id: 'audit-pre',
    order: 30,
    async apply(ctx, next) {
      const started = Date.now();
      try {
        const result = await next(ctx.options);
        // Successful completion will also go through audit-post; we emit nothing here.
        return result;
      } catch (err) {
        const systemPromptHash =
          includeHash && ctx.options.system
            ? await sha256Hex(ctx.options.system)
            : undefined;
        const entry: LlmCallAuditEntry = {
          traceId: ctx.options.traceId,
          capabilityId: ctx.options.capabilityId,
          actionId: ctx.options.actionId,
          userId: ctx.options.userId,
          scopeType: ctx.options.scopeType,
          scopeId: ctx.options.scopeId,
          adapter: ctx.adapter.id,
          model: ctx.adapter.resolveModel(
            ctx.options.tier ?? 'balanced',
            ctx.options.model
          ),
          tier: ctx.options.tier,
          systemPromptHash,
          messageCount: (ctx.options.messages?.length ?? 0) + (ctx.options.userMessage ? 1 : 0),
          toolCount: ctx.options.tools?.length ?? 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheCreationTokens: 0,
          latencyMs: Date.now() - started,
          stopReason: 'error',
          error: err instanceof Error ? err.message : String(err),
          createdAt: new Date(),
        };
        // Best-effort; never let audit failures mask the original error.
        opts.handler.record(entry).catch(() => {});
        throw err;
      }
    },
  };
}

/**
 * Post-call audit middleware: records successful completions with token usage.
 * Order 80 — runs last so it sees the final (possibly cached or retried) result.
 */
export function createAuditPostMiddleware(opts: AuditMiddlewareOptions): LlmMiddleware {
  const includeHash = opts.includeSystemHash ?? true;
  return {
    id: 'audit-post',
    order: 80,
    async apply(ctx, next) {
      const started = Date.now();
      const result = await next(ctx.options);
      const systemPromptHash =
        includeHash && ctx.options.system
          ? await sha256Hex(ctx.options.system)
          : undefined;
      const entry: LlmCallAuditEntry = {
        traceId: ctx.options.traceId,
        capabilityId: ctx.options.capabilityId,
        actionId: ctx.options.actionId,
        userId: ctx.options.userId,
        scopeType: ctx.options.scopeType,
        scopeId: ctx.options.scopeId,
        adapter: result.adapter,
        model: result.model,
        tier: ctx.options.tier,
        systemPromptHash,
        messageCount: (ctx.options.messages?.length ?? 0) + (ctx.options.userMessage ? 1 : 0),
        toolCount: ctx.options.tools?.length ?? 0,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        cacheReadTokens: result.cacheReadTokens,
        cacheCreationTokens: result.cacheCreationTokens,
        latencyMs: result.latencyMs || Date.now() - started,
        stopReason: result.stopReason,
        toolCalls: result.toolCalls,
        createdAt: new Date(),
      };
      opts.handler.record(entry).catch(() => {});
      return result;
    },
  };
}
