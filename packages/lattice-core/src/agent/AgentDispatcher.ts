import { randomUUID } from '../internal/portable-crypto.js';
import type { LlmRouter, LlmMessage, LlmContentBlock } from '@the-lattice-way/llm';
import type { LockManager } from '../locks/index.js';
import type {
  AgentAction,
  AgentContext,
  AgentDispatchConfig,
  AgentDispatchResult,
  AgentDispatchTrigger,
  AgentEvent,
  AgentEventHandler,
  AgentJournalEntry,
} from './types.js';

export interface AgentDispatcherDeps {
  llm: LlmRouter;
  locks: LockManager;
}

/**
 * Composable helper for the LLM → tool-selection → tool-use loop pattern.
 *
 * Applications bring the business logic (entity shape, tools, journaling);
 * AgentDispatcher orchestrates the loop with bounded tool rounds, lock-based
 * mutual exclusion per entity, and event emission.
 */
export class AgentDispatcher<TEntity, TContext extends AgentContext> {
  private readonly llm: LlmRouter;
  private readonly locks: LockManager;
  private readonly config: AgentDispatchConfig<TEntity, TContext>;
  private readonly eventHandlers = new Set<AgentEventHandler>();

  constructor(
    deps: AgentDispatcherDeps,
    config: AgentDispatchConfig<TEntity, TContext>
  ) {
    this.llm = deps.llm;
    this.locks = deps.locks;
    this.config = config;
  }

  onEvent(handler: AgentEventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  private emit(event: AgentEvent): void {
    for (const h of this.eventHandlers) {
      try {
        h(event);
      } catch {
        /* swallow */
      }
    }
  }

  async dispatch(
    entityId: string,
    trigger: AgentDispatchTrigger
  ): Promise<AgentDispatchResult> {
    const started = Date.now();
    this.emit({ type: 'dispatch-started', entityId, trigger });

    const entity = await this.config.getEntity(entityId);
    if (!entity) {
      const result = this.buildNoActionResult(entityId, trigger, started, 'entity-not-found');
      this.emit({ type: 'dispatch-completed', entityId, result });
      return result;
    }

    if (!this.config.isEligible(entity)) {
      const result = this.buildNoActionResult(entityId, trigger, started, 'ineligible');
      this.emit({ type: 'dispatch-completed', entityId, result });
      return result;
    }

    const lockKey = this.config.getLockKey(entityId);
    const ttlSec = this.config.lockTtlSec ?? 60;

    try {
      return await this.locks.withLock(
        lockKey,
        async () => this.runLoop(entityId, entity, trigger, started),
        { ttlSec }
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emit({ type: 'dispatch-failed', entityId, error: message });
      return {
        entityId,
        trigger,
        actions: [],
        finalResponse: null,
        tokenUsage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
        durationMs: Date.now() - started,
        roundsUsed: 0,
        reason: 'error',
        error: message,
      };
    }
  }

  private buildNoActionResult(
    entityId: string,
    trigger: AgentDispatchTrigger,
    started: number,
    note: string
  ): AgentDispatchResult {
    return {
      entityId,
      trigger,
      actions: [],
      finalResponse: null,
      tokenUsage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
      durationMs: Date.now() - started,
      roundsUsed: 0,
      reason: 'no-action',
      error: note,
    };
  }

  private async runLoop(
    entityId: string,
    entity: TEntity,
    trigger: AgentDispatchTrigger,
    started: number
  ): Promise<AgentDispatchResult> {
    const context = await this.config.buildContext(entity, trigger);
    const selection = await this.config.selectTools(entity, context, trigger);
    const systemPrompt = this.config.buildSystemPrompt(
      entity,
      context,
      selection.systemPromptAddendum
    );
    const userMessage = this.config.buildUserMessage(entity, context, trigger);
    const llmConfig = this.config.getLlmConfig(trigger);
    const maxRounds = this.config.maxRounds ?? 5;

    const messages: LlmMessage[] = [{ role: 'user', content: userMessage }];
    const actions: AgentAction[] = [];
    const tokenUsage = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    };
    const traceId = randomUUID();

    let finalResponse: string | null = null;
    let reason: AgentDispatchResult['reason'] = 'completed';
    let round = 0;

    for (round = 0; round < maxRounds; round++) {
      const chatResult = await this.llm.chat({
        system: systemPrompt,
        messages,
        tools: selection.tools,
        maxTokens: llmConfig.maxTokens,
        tier: llmConfig.tier,
        traceId,
      });

      tokenUsage.inputTokens += chatResult.inputTokens;
      tokenUsage.outputTokens += chatResult.outputTokens;
      tokenUsage.cacheReadTokens += chatResult.cacheReadTokens;
      tokenUsage.cacheCreationTokens += chatResult.cacheCreationTokens;

      messages.push({
        role: 'assistant',
        content: chatResult.contentBlocks,
      });

      if (!chatResult.toolCalls?.length) {
        finalResponse = chatResult.text || null;
        break;
      }

      const toolResultBlocks: LlmContentBlock[] = [];
      for (const call of chatResult.toolCalls) {
        const toolStarted = Date.now();
        try {
          const toolResult = await this.config.executeTool({
            entity,
            toolName: call.name,
            input: (call.input ?? {}) as Record<string, unknown>,
            trigger,
          });
          const action: AgentAction = {
            toolName: call.name,
            input: (call.input ?? {}) as Record<string, unknown>,
            result: toolResult,
            error: null,
            durationMs: Date.now() - toolStarted,
          };
          actions.push(action);
          this.emit({ type: 'action-executed', entityId, action });
          toolResultBlocks.push({
            type: 'tool_result',
            tool_use_id: call.id,
            content: JSON.stringify(toolResult ?? null),
          });
          const journalEntry: AgentJournalEntry = {
            entityId,
            trigger,
            action: call.name,
            detail: JSON.stringify({ input: call.input, output: toolResult }).slice(0, 4000),
            success: true,
            timestamp: new Date(),
          };
          this.config.journal(journalEntry).catch(() => {});
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const action: AgentAction = {
            toolName: call.name,
            input: (call.input ?? {}) as Record<string, unknown>,
            result: null,
            error: message,
            durationMs: Date.now() - toolStarted,
          };
          actions.push(action);
          this.emit({ type: 'action-executed', entityId, action });
          toolResultBlocks.push({
            type: 'tool_result',
            tool_use_id: call.id,
            content: JSON.stringify({ error: message }),
          });
          this.config.journal({
            entityId,
            trigger,
            action: call.name,
            detail: message,
            success: false,
            timestamp: new Date(),
          }).catch(() => {});
        }
      }

      messages.push({ role: 'user', content: toolResultBlocks });
    }

    if (round >= maxRounds && finalResponse === null) {
      reason = 'max-rounds';
    }

    const result: AgentDispatchResult = {
      entityId,
      trigger,
      actions,
      finalResponse,
      tokenUsage,
      durationMs: Date.now() - started,
      roundsUsed: Math.min(round + 1, maxRounds),
      reason,
    };
    this.emit({ type: 'dispatch-completed', entityId, result });
    return result;
  }
}
