import type {
  CapabilityTier,
  LlmAdapterCapabilities,
  LlmChatOptions,
  LlmChatResult,
  LlmStreamEvent,
  LlmStreamingClient,
} from './types.js';

/**
 * Base class for LLM provider adapters. Subclasses live in separate packages:
 * `@the-lattice-way/llm-anthropic`, `@the-lattice-way/llm-openai`, etc.
 */
export abstract class LlmAdapter implements LlmStreamingClient {
  abstract readonly id: string;
  abstract readonly displayName: string;
  abstract readonly capabilities: LlmAdapterCapabilities;

  /** Map capability tier to concrete model for this adapter. */
  abstract resolveModel(tier: CapabilityTier, explicit?: string): string;

  /** Execute a chat call. Implementations handle their own API specifics. */
  abstract chat(options: LlmChatOptions): Promise<LlmChatResult>;

  /**
   * `chat`, streamed. This base version runs `chat` and yields what it
   * returned — the text once, each tool call, then the result — so every
   * adapter streams, if only trivially, and a caller can build on
   * `chatStream` without asking which adapter it has. An adapter whose
   * provider streams overrides it; `capabilities.supportsStreaming` says so.
   */
  async *chatStream(options: LlmChatOptions): AsyncIterable<LlmStreamEvent> {
    const result = await this.chat(options);
    if (result.text) yield { type: 'text', text: result.text };
    for (const toolCall of result.toolCalls ?? []) yield { type: 'tool_call', toolCall };
    yield { type: 'result', result };
  }
}
