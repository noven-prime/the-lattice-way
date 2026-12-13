/**
 * Provider-agnostic LLM types for the Lattice framework.
 *
 * Middleware and consumers operate on these shapes; adapters translate them
 * to and from provider-specific APIs.
 */

export type CapabilityTier = 'fast' | 'balanced' | 'reasoning' | 'vision';

export interface LlmMessage {
  role: 'user' | 'assistant' | 'system';
  content: string | LlmContentBlock[];
}

export interface LlmContentBlock {
  /**
   * Provider-neutral block type. `'thinking'` surfaces extended-reasoning
   * output; `'json'` surfaces native structured-output payloads. Blocks whose
   * type isn't modeled here (future provider features) may appear as arbitrary
   * strings — consumers should treat unknown types as opaque passthrough.
   */
  type: 'text' | 'image' | 'tool_use' | 'tool_result' | 'thinking' | 'json' | (string & {});
  text?: string;
  source?: { type: 'base64' | 'url'; media_type?: string; data: string };
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  /** Marks a `tool_result` block as a failed tool call. */
  is_error?: boolean;
  /** Signature accompanying a `thinking` block (Anthropic extended thinking). */
  signature?: string;
  /**
   * The provider's own form of this block, exactly as the adapter received it.
   * Opaque to consumers: keep it when echoing an assistant turn back in a tool
   * loop. An adapter whose wire format matches `rawFormat` replays `raw`
   * verbatim (thinking signatures, redacted thinking and block types this
   * interface doesn't model survive the round trip); any other adapter
   * ignores it and translates the neutral fields above.
   */
  raw?: unknown;
  /** Wire format `raw` is in, e.g. `'anthropic'` or `'openai'`. */
  rawFormat?: string;
}

export interface LlmTool {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/**
 * Provider-agnostic request for structured JSON output.
 *
 * Adapters translate this to their native structured-output API (OpenAI
 * `response_format`, Gemini `responseSchema`, Anthropic output_config) or,
 * as a universal fallback, inject a synthetic tool and force its use so the
 * model returns a typed payload regardless of model/beta support.
 */
export interface LlmJsonSchema {
  /** Schema identifier. Required by OpenAI; used as the synthetic tool name
   *  on tool-use-based backends. */
  name: string;
  /** Optional description — improves model compliance. */
  description?: string;
  /** JSON Schema Draft-7 object describing the response shape. */
  schema: Record<string, unknown>;
}

export interface LlmChatOptions {
  system?: string;
  userMessage?: string;
  messages?: LlmMessage[];
  maxTokens?: number;
  temperature?: number;

  /** Capability tier — router maps to concrete model. */
  tier?: CapabilityTier;

  /** Explicit adapter override (skips tier routing). */
  adapter?: string;

  /** Explicit model override (passed to adapter). */
  model?: string;

  /** Tools for tool-use mode. */
  tools?: LlmTool[];

  /** Request a structured JSON response conforming to the given schema. The
   *  adapter is responsible for translating this to its provider's native
   *  structured-output API (or a forced-tool-use fallback). */
  jsonSchema?: LlmJsonSchema;

  /**
   * Provider-specific extensions. Each adapter defines its own typed shape
   * (e.g. `AnthropicChatExtensions` from `@the-lattice-way/llm-anthropic`).
   * Passed through to the adapter unchanged — features not recognized by the
   * active adapter are ignored.
   *
   * Typed as `object` so callers can pass strongly-typed extension interfaces
   * without needing an index signature; adapters cast to their own shape.
   *
   * Prefer this for vendor-specific features (extended thinking, citations,
   * web search, cache TTL tuning) that don't yet have cross-provider analogs.
   * If a capability is later supported by multiple providers, it should be
   * promoted to a neutral field on this options type.
   */
  adapterOptions?: object;

  /**
   * Cancels the request. The router and middleware pass it through untouched;
   * adapters hand it to their SDK as the per-request `signal`, so aborting
   * ends the HTTP call and `chat` rejects with the SDK's abort error. Adapters
   * without cancellation support ignore it.
   */
  signal?: AbortSignal;

  /** Per-call middleware hints. */
  cacheSystemPrompt?: boolean;

  /** Correlation for observability. */
  traceId?: string;
  capabilityId?: string;
  actionId?: string;
  userId?: string;
  scopeType?: string;
  scopeId?: string;
}

/**
 * Why the model stopped.
 *
 * - `'refusal'`: the model or a provider safety filter declined. Content may
 *   be empty or partial; don't treat it as an answer.
 * - `'pause_turn'`: the provider paused a long-running turn. Echo the
 *   assistant content back unchanged and call again to let it continue.
 */
export type LlmStopReason =
  | 'end_turn'
  | 'max_tokens'
  | 'tool_use'
  | 'stop_sequence'
  | 'refusal'
  | 'pause_turn'
  | 'error';

export interface LlmToolCall {
  id: string;
  name: string;
  /**
   * Parsed tool arguments. When `inputError` is set, this holds the raw
   * argument string the model sent instead.
   */
  input: unknown;
  /**
   * Set when the provider's tool arguments couldn't be parsed (e.g. a model
   * emitted invalid JSON). Don't run the tool: answer the call with a
   * `tool_result` block marked `is_error: true` so the model can retry.
   */
  inputError?: string;
}

export interface LlmChatResult {
  text: string;
  contentBlocks: LlmContentBlock[];
  stopReason: LlmStopReason;
  /** The provider's own stop/finish reason, unmapped. */
  providerStopReason?: string;
  model: string;
  adapter: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  toolCalls?: LlmToolCall[];
  /** Parsed structured output — populated when the request supplied
   *  `jsonSchema` and the adapter was able to produce a conforming payload. */
  parsed?: unknown;
  latencyMs: number;
}

export interface LlmClient {
  chat(options: LlmChatOptions): Promise<LlmChatResult>;
}

/**
 * One event of a streamed chat (`chatStream`).
 *
 * - `text`: the model's words as they arrive, a piece at a time.
 * - `tool_call`: a tool call, once its arguments are complete — never a
 *   partial one, so it can be run as it comes.
 * - `result`: the last event, unless the stream throws: the whole turn,
 *   exactly what `chat()` returns for the same request. A tool loop is built
 *   on it the same way — push `result.contentBlocks` back as the assistant
 *   turn and answer `result.toolCalls`.
 *
 * Thinking is not streamed; it arrives assembled in the result's content
 * blocks, signatures included, ready to replay.
 */
export type LlmStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; toolCall: LlmToolCall }
  | { type: 'result'; result: LlmChatResult };

/**
 * A client that can also stream. `LlmAdapter` and `LlmRouter` are both one;
 * `LlmClient` alone is kept for callers and fakes that only `chat`.
 */
export interface LlmStreamingClient extends LlmClient {
  /**
   * `chat`, streamed: the same request, its words yielded as they are
   * generated, and the same result at the end. Stop reading (break out of
   * the loop) to cancel the request; `options.signal` cancels it too.
   */
  chatStream(options: LlmChatOptions): AsyncIterable<LlmStreamEvent>;
}

export interface LlmAdapterCapabilities {
  supportsTools: boolean;
  supportsPromptCaching: boolean;
  supportsVision: boolean;
  supportsJsonMode: boolean;
  supportsStreaming: boolean;
  maxContextTokens: number;
}
