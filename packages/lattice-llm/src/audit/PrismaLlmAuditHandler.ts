import type { LlmAuditHandler, LlmCallAuditEntry } from './types.js';

/**
 * Minimal Prisma client shape the handler needs. Apps pass in their own
 * PrismaClient; we only touch the `lattice_llm_call` model.
 */
export interface PrismaLlmAuditClient {
  lattice_llm_call: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export interface PrismaLlmAuditHandlerOptions {
  prisma: PrismaLlmAuditClient;
}

export class PrismaLlmAuditHandler implements LlmAuditHandler {
  private readonly prisma: PrismaLlmAuditClient;

  constructor(opts: PrismaLlmAuditHandlerOptions) {
    this.prisma = opts.prisma;
  }

  async record(entry: LlmCallAuditEntry): Promise<void> {
    await this.prisma.lattice_llm_call.create({
      data: {
        traceId: entry.traceId ?? null,
        capabilityId: entry.capabilityId ?? null,
        actionId: entry.actionId ?? null,
        userId: entry.userId ?? null,
        scopeType: entry.scopeType ?? null,
        scopeId: entry.scopeId ?? null,
        adapter: entry.adapter,
        model: entry.model,
        tier: entry.tier ?? null,
        systemPromptHash: entry.systemPromptHash ?? null,
        messageCount: entry.messageCount,
        toolCount: entry.toolCount,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        cacheReadTokens: entry.cacheReadTokens,
        cacheCreationTokens: entry.cacheCreationTokens,
        latencyMs: entry.latencyMs,
        stopReason: entry.stopReason,
        toolCalls: entry.toolCalls ? JSON.stringify(entry.toolCalls) : null,
        error: entry.error ?? null,
        createdAt: entry.createdAt,
      },
    });
  }
}
