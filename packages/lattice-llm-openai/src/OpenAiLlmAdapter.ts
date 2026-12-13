import {
  LlmAdapter,
  type CapabilityTier,
  type LlmAdapterCapabilities,
  type LlmChatOptions,
  type LlmChatResult,
  type LlmContentBlock,
  type LlmMessage,
  type LlmStreamEvent,
  type LlmToolCall,
} from '@the-lattice-way/llm';

/** Per-request options the adapter passes; a subset of the SDK's `RequestOptions`. */
export interface OpenAiRequestOptions {
  signal?: AbortSignal;
}

/**
 * Minimal OpenAI SDK shape we rely on. Compatible with openai@4 through @7,
 * and with any OpenAI-compatible client that exposes `chat.completions.create`.
 *
 * `body` is typed `never` so the SDK's overloaded, strictly typed `create`
 * is assignable without a cast. Only the adapter builds the body; a fake
 * client can declare its own parameter type (`body: Record<string, unknown>`).
 */
export interface OpenAiChatCompletionsApi {
  create(body: never, options?: OpenAiRequestOptions): Promise<OpenAiChatResponse>;
}

export interface OpenAiClient {
  chat: { completions: OpenAiChatCompletionsApi };
}

interface OpenAiToolCall {
  id?: string;
  /** `'function'`, or `'custom'` for openai v5+ custom tools. Some compatible servers omit it. */
  type?: string;
  function?: { name: string; arguments?: string };
}

interface OpenAiChatResponse {
  id: string;
  model?: string;
  choices: Array<{
    finish_reason: string | null;
    message: {
      role: string;
      content: string | null;
      refusal?: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }>;
  /** Some OpenAI-compatible servers omit usage. */
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
}

/** A streamed chunk, as far as the adapter reads it: one choice's delta, its finish reason, and usage in the last chunk. */
interface OpenAiChatChunk {
  id?: string;
  model?: string;
  choices?: Array<{
    delta?: {
      content?: string | null;
      refusal?: string | null;
      tool_calls?: Array<{
        /** Which call this piece belongs to; the first piece names it, later ones add to its arguments. */
        index?: number;
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason?: string | null;
  }>;
  usage?: OpenAiChatResponse['usage'];
}

export interface OpenAiTierModelMap {
  fast: string;
  balanced: string;
  reasoning: string;
  vision: string;
}

export interface OpenAiLlmAdapterOptions {
  client: OpenAiClient;
  /** Model for every tier not named in `models`. */
  model?: string;
  /** Model per capability tier. Overrides `model` for the tiers it names. */
  models?: Partial<OpenAiTierModelMap>;
  /** Router key. Give each instance its own (e.g. `'ollama'`, `'xai'`). Default `'openai'`. */
  id?: string;
  displayName?: string;
  /**
   * Body field that carries `LlmChatOptions.maxTokens`. OpenAI's reasoning
   * models (o-series, gpt-5) accept only `'max_completion_tokens'`; some
   * OpenAI-compatible servers read only `'max_tokens'`. Default `'max_tokens'`.
   */
  maxTokensParam?: 'max_tokens' | 'max_completion_tokens';
  /**
   * On a stream, ask for a last chunk carrying the request's token usage
   * (`stream_options: { include_usage: true }`). OpenAI, Ollama, LM Studio,
   * llama.cpp and vLLM take it; turn it off for a server that rejects the
   * field. Default `true`.
   */
  streamUsage?: boolean;
}

function mapFinishReason(reason: string | null): LlmChatResult['stopReason'] {
  switch (reason) {
    case 'stop':
      return 'end_turn';
    case 'length':
      return 'max_tokens';
    case 'tool_calls':
    case 'function_call':
      return 'tool_use';
    case 'content_filter':
      return 'refusal';
    default:
      return 'end_turn';
  }
}

/** Tool arguments arrive as a JSON string; a model can send bad JSON. */
function parseArguments(raw: string | undefined): { input: unknown; error?: string } {
  if (!raw?.trim()) return { input: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { input: raw, error: `Tool arguments are not valid JSON: ${reason}` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { input: raw, error: 'Tool arguments must be a JSON object.' };
  }
  return { input: parsed };
}

function textOf(blocks: LlmContentBlock[]): string {
  return blocks
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text)
    .join('\n');
}

function toolResultContent(block: LlmContentBlock): string {
  const c = block.content;
  const text =
    typeof c === 'string'
      ? c
      : Array.isArray(c)
      ? textOf(c as LlmContentBlock[])
      : c === undefined
      ? ''
      : JSON.stringify(c);
  // Tool messages have no error flag; say so in words.
  return block.is_error ? `Error: ${text}` : text;
}

function toToolCall(block: LlmContentBlock): Record<string, unknown> {
  return {
    id: block.id,
    type: 'function',
    function: {
      name: block.name,
      // A string input is the raw arguments of a call whose JSON didn't parse.
      arguments: typeof block.input === 'string' ? block.input : JSON.stringify(block.input ?? {}),
    },
  };
}

function toUserPart(block: LlmContentBlock): Record<string, unknown> | null {
  if (block.type === 'text' && block.text !== undefined) return { type: 'text', text: block.text };
  if (block.type === 'image' && block.source) {
    const { type, media_type, data } = block.source;
    const url = type === 'url' ? data : `data:${media_type ?? 'image/png'};base64,${data}`;
    return { type: 'image_url', image_url: { url } };
  }
  return null;
}

/**
 * One neutral message as Chat Completions messages. The neutral form is
 * Anthropic-shaped: an assistant turn carries `tool_use` blocks, and the next
 * user turn answers them with `tool_result` blocks. Chat Completions wants
 * `assistant.tool_calls`, then one `role: 'tool'` message per result, directly
 * after the assistant turn. Blocks it can't express (thinking, provider
 * extras) are dropped.
 */
function toOpenAiMessages(message: LlmMessage): Array<Record<string, unknown>> {
  if (typeof message.content === 'string') {
    return [{ role: message.role, content: message.content }];
  }
  const blocks = message.content;

  if (message.role === 'assistant') {
    const text = textOf(blocks);
    const toolCalls = blocks.filter((b) => b.type === 'tool_use').map(toToolCall);
    const out: Record<string, unknown> = { role: 'assistant', content: text || null };
    if (toolCalls.length) out.tool_calls = toolCalls;
    return [out];
  }

  if (message.role === 'system') {
    return [{ role: 'system', content: textOf(blocks) }];
  }

  const out: Array<Record<string, unknown>> = [];
  const parts: Array<Record<string, unknown>> = [];
  for (const block of blocks) {
    if (block.type === 'tool_result') {
      out.push({ role: 'tool', tool_call_id: block.tool_use_id, content: toolResultContent(block) });
      continue;
    }
    const part = toUserPart(block);
    if (part) parts.push(part);
  }
  if (parts.length) {
    const textOnly = parts.every((p) => p.type === 'text');
    out.push({
      role: 'user',
      content: textOnly ? parts.map((p) => p.text).join('\n') : parts,
    });
  }
  return out;
}

/**
 * Lattice adapter for the OpenAI Chat Completions API, and for anything that
 * speaks it: pass a client pointed at the server you want.
 *
 * ```ts
 * import OpenAI from 'openai';
 *
 * // OpenAI
 * const openai = new OpenAiLlmAdapter({
 *   client: new OpenAI(),
 *   models: { fast: 'gpt-5-mini', balanced: 'gpt-5', reasoning: 'gpt-5', vision: 'gpt-5' },
 *   maxTokensParam: 'max_completion_tokens',
 * });
 *
 * // A local server: Ollama (:11434), LM Studio (:1234), llama.cpp, vLLM (:8000).
 * // The server ignores the key, but the SDK wants one.
 * const local = new OpenAiLlmAdapter({
 *   id: 'ollama',
 *   displayName: 'Ollama (local)',
 *   client: new OpenAI({ baseURL: 'http://localhost:11434/v1', apiKey: 'ollama' }),
 *   model: 'qwen3:8b',
 * });
 *
 * // xAI
 * const xai = new OpenAiLlmAdapter({
 *   id: 'xai',
 *   displayName: 'xAI',
 *   client: new OpenAI({ baseURL: 'https://api.x.ai/v1', apiKey: process.env.XAI_API_KEY }),
 *   model: 'grok-4',
 * });
 *
 * const llm = new LlmRouter({
 *   adapters: { [local.id]: local, [openai.id]: openai, [xai.id]: xai },
 *   routing: { default: local.id },
 * });
 * ```
 *
 * There are no default models, since model ids go stale: set `model` and/or
 * `models`, or pass `model` on each call.
 *
 * Tool loop: push `result.contentBlocks` back as the assistant message, then
 * a user message of `tool_result` blocks (one per `result.toolCalls` entry).
 * The adapter turns these into `assistant.tool_calls` and `role: 'tool'`
 * messages. When a call has `inputError`, answer it with an `is_error`
 * tool result instead of running the tool.
 */
export class OpenAiLlmAdapter extends LlmAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: LlmAdapterCapabilities = {
    supportsTools: true,
    supportsPromptCaching: false,
    supportsVision: true,
    supportsJsonMode: true,
    supportsStreaming: true,
    maxContextTokens: 128_000,
  };

  private readonly client: OpenAiClient;
  private readonly defaultModel: string | undefined;
  private readonly models: Partial<OpenAiTierModelMap>;
  private readonly maxTokensParam: 'max_tokens' | 'max_completion_tokens';
  private readonly streamUsage: boolean;

  constructor(opts: OpenAiLlmAdapterOptions) {
    super();
    this.client = opts.client;
    this.defaultModel = opts.model;
    this.models = { ...(opts.models ?? {}) };
    this.id = opts.id ?? 'openai';
    this.displayName = opts.displayName ?? 'OpenAI';
    this.maxTokensParam = opts.maxTokensParam ?? 'max_tokens';
    this.streamUsage = opts.streamUsage ?? true;
  }

  resolveModel(tier: CapabilityTier, explicit?: string): string {
    const model = explicit ?? this.models[tier] ?? this.defaultModel;
    if (!model) {
      throw new Error(
        `OpenAiLlmAdapter "${this.id}": no model for tier "${tier}". ` +
          'Pass `model` on the call, or set `model`/`models` on the adapter.',
      );
    }
    return model;
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    const { model, body } = this.buildBody(options);
    const started = Date.now();
    const response = await this.client.chat.completions.create(
      body as never,
      options.signal ? { signal: options.signal } : undefined,
    );
    return this.toResult(response, model, Date.now() - started);
  }

  /**
   * `chat`, streamed: the same request with `stream: true`. The words are
   * yielded as the chunks bring them; each tool call once the stream has all
   * of its arguments; then the result, assembled from the chunks into the
   * message `chat` would have received, so it is the same result. Stopping
   * early aborts the request.
   */
  async *chatStream(options: LlmChatOptions): AsyncIterable<LlmStreamEvent> {
    const { model, body } = this.buildBody(options);
    body.stream = true;
    if (this.streamUsage) body.stream_options = { include_usage: true };

    const started = Date.now();
    // For `stream: true` the SDK's `create` resolves to a Stream of chunks;
    // the client interface, typed for the message it returns otherwise,
    // doesn't say so.
    const stream = (await this.client.chat.completions.create(
      body as never,
      options.signal ? { signal: options.signal } : undefined,
    )) as unknown as AsyncIterable<OpenAiChatChunk> & { controller?: AbortController };

    let content = '';
    let refusal = '';
    const calls: Array<{ id?: string; type?: string; function: { name: string; arguments: string } }> = [];
    let finishReason: string | null = null;
    let responseModel = '';
    let usage: OpenAiChatResponse['usage'];
    let ended = false;
    try {
      for await (const chunk of stream) {
        if (chunk.model) responseModel = chunk.model;
        if (chunk.usage) usage = chunk.usage;
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta ?? {};
        if (delta.content) {
          content += delta.content;
          yield { type: 'text', text: delta.content };
        }
        if (delta.refusal) refusal += delta.refusal;
        for (const piece of delta.tool_calls ?? []) {
          const at = piece.index ?? Math.max(calls.length - 1, 0);
          const call = (calls[at] ??= { function: { name: '', arguments: '' } });
          if (piece.id) call.id = piece.id;
          if (piece.type) call.type = piece.type;
          if (piece.function?.name) call.function.name += piece.function.name;
          if (piece.function?.arguments) call.function.arguments += piece.function.arguments;
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }
      ended = true;
    } finally {
      // The reader left early: the request is over for us, so end it for the SDK too.
      if (!ended) stream.controller?.abort();
    }

    const response: OpenAiChatResponse = {
      id: '',
      model: responseModel,
      choices: [
        {
          finish_reason: finishReason,
          message: {
            role: 'assistant',
            content: content || null,
            ...(refusal ? { refusal } : {}),
            ...(calls.length ? { tool_calls: calls.filter(Boolean) } : {}),
          },
        },
      ],
      usage,
    };
    const result = this.toResult(response, model, Date.now() - started);
    for (const toolCall of result.toolCalls ?? []) yield { type: 'tool_call', toolCall };
    yield { type: 'result', result };
  }

  /** The request body for these options, and the model it names. */
  private buildBody(options: LlmChatOptions): { model: string; body: Record<string, unknown> } {
    const tier = options.tier ?? 'balanced';
    const model = this.resolveModel(tier, options.model);

    const messages = this.buildMessages(options);
    const body: Record<string, unknown> = { model, messages };
    if (options.maxTokens !== undefined) body[this.maxTokensParam] = options.maxTokens;
    if (options.temperature !== undefined) body.temperature = options.temperature;
    if (options.tools?.length) {
      body.tools = options.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema,
        },
      }));
    }
    return { model, body };
  }

  /** The neutral result for a response, whether it came whole or was assembled from a stream. */
  private toResult(response: OpenAiChatResponse, model: string, latencyMs: number): LlmChatResult {
    const choice = response.choices?.[0];
    if (!choice) {
      throw new Error('OpenAI response contained no choices');
    }
    const message = choice.message;

    const text = message.content ?? message.refusal ?? '';
    const contentBlocks: LlmContentBlock[] = text ? [{ type: 'text', text }] : [];

    const toolCalls: LlmToolCall[] = [];
    for (const [i, call] of (message.tool_calls ?? []).entries()) {
      // Only function tools are declared; skip anything else (openai v5+ custom tools).
      if ((call.type ?? 'function') !== 'function' || !call.function) continue;
      const { input, error } = parseArguments(call.function.arguments);
      const toolCall: LlmToolCall = {
        // Some local servers send no id; the tool result still needs one to answer.
        id: call.id || `call_${i}`,
        name: call.function.name,
        input,
      };
      if (error) toolCall.inputError = error;
      toolCalls.push(toolCall);
      contentBlocks.push({ type: 'tool_use', id: toolCall.id, name: toolCall.name, input });
    }

    let stopReason = mapFinishReason(choice.finish_reason);
    if (message.refusal) stopReason = 'refusal';
    // Some compatible servers finish with 'stop' even when they call tools.
    else if (toolCalls.length && stopReason === 'end_turn') stopReason = 'tool_use';

    return {
      text,
      contentBlocks,
      stopReason,
      providerStopReason: choice.finish_reason ?? undefined,
      model: response.model || model,
      adapter: this.id,
      inputTokens: response.usage?.prompt_tokens ?? 0,
      outputTokens: response.usage?.completion_tokens ?? 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      latencyMs,
    };
  }

  private buildMessages(
    options: LlmChatOptions
  ): Array<Record<string, unknown>> {
    const msgs: Array<Record<string, unknown>> = [];
    if (options.system) msgs.push({ role: 'system', content: options.system });
    const convo: LlmMessage[] = options.messages?.length
      ? options.messages
      : options.userMessage
      ? [{ role: 'user', content: options.userMessage }]
      : [];
    for (const m of convo) {
      msgs.push(...toOpenAiMessages(m));
    }
    return msgs;
  }
}
