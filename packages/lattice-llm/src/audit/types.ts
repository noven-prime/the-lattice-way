import type { LlmStopReason, LlmToolCall } from '../types.js';

export interface LlmCallAuditEntry {
  traceId?: string;
  capabilityId?: string;
  actionId?: string;
  userId?: string;
  scopeType?: string;
  scopeId?: string;
  adapter: string;
  model: string;
  tier?: string;
  systemPromptHash?: string;
  messageCount: number;
  toolCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  latencyMs: number;
  stopReason: LlmStopReason;
  toolCalls?: LlmToolCall[];
  error?: string;
  createdAt: Date;
}

export interface LlmAuditHandler {
  record(entry: LlmCallAuditEntry): Promise<void>;
}

/** Default no-op audit handler for apps that don't wire one. */
export class NoopLlmAuditHandler implements LlmAuditHandler {
  async record(): Promise<void> {
    // no-op
  }
}
