import {
  LlmAdapter,
  type CapabilityTier,
  type LlmAdapterCapabilities,
  type LlmChatOptions,
  type LlmChatResult,
  type LlmContentBlock,
  type LlmToolCall,
} from '@the-lattice-way/llm';

type Queued =
  | { kind: 'response'; payload: Partial<LlmChatResult> }
  | { kind: 'tool-use'; calls: Array<{ name: string; input: unknown }> }
  | { kind: 'parsed'; parsed: unknown }
  | { kind: 'error'; error: Error };

/**
 * Scripted LLM adapter for tests. Queue responses in the order the code under
 * test will consume them; assert on `getCalls()` afterward.
 */
export class StubLlmAdapter extends LlmAdapter {
  readonly id = 'stub';
  readonly displayName = 'Stub LLM';
  readonly capabilities: LlmAdapterCapabilities = {
    supportsTools: true,
    supportsPromptCaching: false,
    supportsVision: false,
    supportsJsonMode: true,
    supportsStreaming: false,
    maxContextTokens: 200_000,
  };

  private readonly queue: Queued[] = [];
  private readonly calls: LlmChatOptions[] = [];

  resolveModel(_tier: CapabilityTier, explicit?: string): string {
    return explicit ?? 'stub-model';
  }

  queueResponse(response: Partial<LlmChatResult>): void {
    this.queue.push({ kind: 'response', payload: response });
  }

  queueToolUse(toolCalls: Array<{ name: string; input: unknown }>): void {
    this.queue.push({ kind: 'tool-use', calls: toolCalls });
  }

  /**
   * Queue a structured-output response. The next `chat()` call receives this
   * value as `result.parsed`; it is also surfaced as a synthetic `tool_use`
   * block using the call's `options.jsonSchema.name` (falling back to
   * `"structured_output"`) so consumers that inspect `contentBlocks` or
   * `toolCalls` behave the same as they would against the real adapter.
   */
  queueParsed(parsed: unknown): void {
    this.queue.push({ kind: 'parsed', parsed });
  }

  queueError(error: Error): void {
    this.queue.push({ kind: 'error', error });
  }

  getCalls(): LlmChatOptions[] {
    return [...this.calls];
  }

  reset(): void {
    this.queue.length = 0;
    this.calls.length = 0;
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    this.calls.push(options);
    const next = this.queue.shift();
    if (!next) {
      return this.defaultResponse();
    }
    if (next.kind === 'error') throw next.error;
    if (next.kind === 'parsed') {
      const name = options.jsonSchema?.name ?? 'structured_output';
      const toolCall: LlmToolCall = {
        id: 'stub-parsed-0',
        name,
        input: next.parsed,
      };
      return {
        text: '',
        contentBlocks: [
          { type: 'tool_use', id: toolCall.id, name, input: next.parsed },
        ],
        stopReason: 'tool_use',
        model: 'stub-model',
        adapter: this.id,
        inputTokens: 10,
        outputTokens: 10,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        toolCalls: [toolCall],
        parsed: next.parsed,
        latencyMs: 1,
      };
    }
    if (next.kind === 'tool-use') {
      const toolCalls: LlmToolCall[] = next.calls.map((c, i) => ({
        id: `stub-tool-${i}`,
        name: c.name,
        input: c.input,
      }));
      const contentBlocks: LlmContentBlock[] = toolCalls.map((c) => ({
        type: 'tool_use',
        id: c.id,
        name: c.name,
        input: c.input,
      }));
      return {
        text: '',
        contentBlocks,
        stopReason: 'tool_use',
        model: 'stub-model',
        adapter: this.id,
        inputTokens: 10,
        outputTokens: 10,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        toolCalls,
        latencyMs: 1,
      };
    }
    return this.buildResponse(next.payload);
  }

  private defaultResponse(): LlmChatResult {
    return {
      text: '',
      contentBlocks: [],
      stopReason: 'end_turn',
      model: 'stub-model',
      adapter: this.id,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      latencyMs: 1,
    };
  }

  private buildResponse(partial: Partial<LlmChatResult>): LlmChatResult {
    return {
      text: partial.text ?? '',
      contentBlocks: partial.contentBlocks ?? [{ type: 'text', text: partial.text ?? '' }],
      stopReason: partial.stopReason ?? 'end_turn',
      model: partial.model ?? 'stub-model',
      adapter: partial.adapter ?? this.id,
      inputTokens: partial.inputTokens ?? 10,
      outputTokens: partial.outputTokens ?? 10,
      cacheReadTokens: partial.cacheReadTokens ?? 0,
      cacheCreationTokens: partial.cacheCreationTokens ?? 0,
      toolCalls: partial.toolCalls,
      parsed: partial.parsed,
      latencyMs: partial.latencyMs ?? 1,
    };
  }
}
