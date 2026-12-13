import type {
  CapabilityTier,
  LlmTool,
  LlmContentBlock,
} from '@the-lattice-way/llm';

export interface AgentDispatchTrigger {
  type: string;
  source?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentContext {
  [key: string]: unknown;
}

export interface AgentToolSelection {
  tools: LlmTool[];
  systemPromptAddendum?: string;
}

export interface AgentAction {
  toolName: string;
  input: Record<string, unknown>;
  result: unknown;
  error: string | null;
  durationMs: number;
}

export interface AgentJournalEntry {
  entityId: string;
  trigger: AgentDispatchTrigger;
  action: string;
  detail: string;
  success: boolean;
  metadata?: Record<string, unknown>;
  timestamp: Date;
}

export interface AgentDispatchResult {
  entityId: string;
  trigger: AgentDispatchTrigger;
  actions: AgentAction[];
  finalResponse: string | null;
  tokenUsage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
  };
  durationMs: number;
  roundsUsed: number;
  reason: 'completed' | 'max-rounds' | 'error' | 'no-action';
  error?: string;
}

export interface AgentDispatchConfig<TEntity, TContext extends AgentContext> {
  getEntity(entityId: string): Promise<TEntity | null>;
  isEligible(entity: TEntity): boolean;
  getLockKey(entityId: string): string;
  lockTtlSec?: number;
  buildContext(entity: TEntity, trigger: AgentDispatchTrigger): Promise<TContext>;
  selectTools(
    entity: TEntity,
    context: TContext,
    trigger: AgentDispatchTrigger
  ): Promise<AgentToolSelection>;
  buildSystemPrompt(entity: TEntity, context: TContext, addendum?: string): string;
  buildUserMessage(
    entity: TEntity,
    context: TContext,
    trigger: AgentDispatchTrigger
  ): string;
  executeTool(params: {
    entity: TEntity;
    toolName: string;
    input: Record<string, unknown>;
    trigger: AgentDispatchTrigger;
  }): Promise<unknown>;
  journal(entry: AgentJournalEntry): Promise<void>;
  getLlmConfig(
    trigger: AgentDispatchTrigger
  ): { tier: CapabilityTier; maxTokens: number };
  maxRounds?: number;
}

export type AgentEvent =
  | { type: 'dispatch-started'; entityId: string; trigger: AgentDispatchTrigger }
  | { type: 'dispatch-completed'; entityId: string; result: AgentDispatchResult }
  | { type: 'dispatch-failed'; entityId: string; error: string }
  | { type: 'action-executed'; entityId: string; action: AgentAction };

export type AgentEventHandler = (event: AgentEvent) => void;

// Re-export for consumers that build tool payloads.
export type { LlmContentBlock };
