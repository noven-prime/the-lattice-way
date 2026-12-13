import {
  LlmAdapter,
  type CapabilityTier,
  type LlmAdapterCapabilities,
  type LlmChatOptions,
  type LlmChatResult,
  type LlmContentBlock,
  type LlmStreamEvent,
  type LlmToolCall,
} from '@the-lattice-way/llm';

/**
 * Minimal Anthropic SDK shape we rely on. Keeps the adapter independent of a
 * specific @anthropic-ai/sdk major version. The optional second argument
 * mirrors the real SDK's request options: per-request headers (e.g.
 * `anthropic-beta`) and the caller's abort `signal`. Existing
 * implementations that ignore it remain valid.
 */
export interface AnthropicRequestOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * `body` is typed `never` so the SDK's overloaded, strictly typed `create`
 * is assignable without a cast. Only the adapter builds the body; a fake
 * client can declare its own parameter type (`body: Record<string, unknown>`).
 */
export interface AnthropicMessagesApi {
  create(body: never, options?: AnthropicRequestOptions): Promise<AnthropicMessageResponse>;
}

export interface AnthropicClient {
  messages: AnthropicMessagesApi;
  /**
   * The SDK's beta surface (`client.beta.messages`). When present, requests
   * that need a beta (refusal fallbacks, native structured output, an
   * `anthropic-beta` in `extraHeaders`) go through it with `betas`; without
   * it they go through `messages.create` with an `anthropic-beta` header.
   */
  beta?: { messages: AnthropicMessagesApi };
}

interface AnthropicResponseBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  /** Can be null on the beta compaction block. */
  signature?: string | null;
  thinking?: string;
}

interface AnthropicMessageResponse {
  id: string;
  model: string;
  stop_reason: string | null;
  content: AnthropicResponseBlock[];
  usage?: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
}

/** A streamed Messages event, as far as the adapter reads it. */
interface AnthropicStreamEvent {
  type: string;
  index?: number;
  /** `message_start`: the message so far — id, model, input-side usage. */
  message?: Partial<AnthropicMessageResponse>;
  /** `content_block_start`: the block, empty; its deltas fill it. */
  content_block?: AnthropicResponseBlock & Record<string, unknown>;
  /** A block's delta, or on `message_delta` the stop reason. */
  delta?: {
    type?: string;
    text?: string;
    partial_json?: string;
    thinking?: string;
    signature?: string;
    citation?: unknown;
    stop_reason?: string | null;
  };
  /** `message_delta`: cumulative output usage; input-side fields may be null here. */
  usage?: Partial<Record<string, number | null>>;
}

export interface AnthropicTierModelMap {
  fast: string;
  balanced: string;
  reasoning: string;
  vision: string;
}

/**
 * Tier 2 — native Anthropic structured output. Off by default; when enabled
 * and a request supplies `jsonSchema`, the adapter uses `output_config` with
 * the supplied beta header instead of injecting a forced-tool-use tool.
 */
export interface AnthropicNativeStructuredOutputConfig {
  enabled: boolean;
  /**
   * Beta header value sent with structured-output requests
   * (e.g. `'structured-outputs-2025-10-21'`). Required when `enabled: true` —
   * the exact value depends on the beta Anthropic currently publishes.
   */
  betaHeader?: string;
}

export interface AnthropicLlmAdapterOptions {
  client: AnthropicClient;
  /**
   * Override the default tier map: fast `claude-haiku-4-5`, balanced and
   * vision `claude-sonnet-5`, reasoning `claude-opus-5`.
   */
  models?: Partial<AnthropicTierModelMap>;
  id?: string;
  displayName?: string;
  /** Opt in to native Anthropic structured output (Tier 2). */
  nativeStructuredOutput?: AnthropicNativeStructuredOutputConfig;
  /**
   * Opt in to server-side refusal fallbacks: when a model's safety
   * classifiers decline a request, the API re-runs it on Anthropic's
   * recommended substitute inside the same call (`fallbacks: 'default'`,
   * beta `server-side-fallback-2026-07-01`) instead of returning a refusal.
   * Applies only to models that take it: `claude-opus-5` and
   * `claude-fable-5-1` by default, or the ids in `models`. Claude API and
   * Claude Platform on AWS only (not Bedrock, Vertex AI or Foundry).
   * Override per call with `AnthropicChatExtensions.refusalFallbacks`.
   */
  refusalFallbacks?: boolean | { models: string[] };
}

// ---------------------------------------------------------------------------
// Tier 3 — adapter-specific extensions
// ---------------------------------------------------------------------------

export interface AnthropicDocumentSource {
  type: 'base64' | 'url' | 'text' | 'content';
  media_type?: string;
  data?: string;
  url?: string;
  content?: unknown;
}

export interface AnthropicDocument {
  source: AnthropicDocumentSource;
  title?: string;
  context?: string;
  citations?: { enabled: boolean };
  cache_control?: { type: 'ephemeral'; ttl?: '5m' | '1h' };
}

export interface AnthropicSearchResultContent {
  type: 'text';
  text: string;
}

export interface AnthropicSearchResult {
  source: string;
  title: string;
  content: AnthropicSearchResultContent[] | string;
  citations?: { enabled: boolean };
  cache_control?: { type: 'ephemeral'; ttl?: '5m' | '1h' };
}

/**
 * Thinking configuration, sent as-is. Claude 4.6 and later take
 * `{ type: 'adaptive' }` (`budget_tokens` is rejected with a 400 by
 * claude-opus-4-7 and later, claude-sonnet-5 and claude-fable-5-x);
 * earlier models such as claude-haiku-4-5 take `{ type: 'enabled', budget_tokens }`.
 * Prefer `effort`, which picks the right form for the model.
 */
export type AnthropicThinkingOption =
  | { type: 'adaptive'; display?: 'summarized' | 'omitted' | (string & {}) }
  | { type: 'enabled'; budget_tokens: number }
  | { type: 'disabled' };

export interface AnthropicWebSearchOption {
  /** Tool version identifier (e.g. `'web_search_20260209'`, or `'web_search_20250305'` on older models). */
  version: string;
  enabled: true;
  allowed_domains?: string[];
  blocked_domains?: string[];
  max_uses?: number;
  user_location?: {
    type: 'approximate';
    city?: string;
    region?: string;
    country?: string;
    timezone?: string;
  };
}

/**
 * How hard the model works: thinking depth and overall token spend.
 * `'minimal'` and `'moderate'` are the 0.4 names for `'low'` and `'medium'`.
 * `'xhigh'` needs claude-opus-4-7 or later.
 */
export type AnthropicEffort =
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'
  | 'minimal'
  | 'moderate';
export type AnthropicCacheTtl = 'standard' | 'extended';

/**
 * Vendor-specific extensions callers pass via `LlmChatOptions.adapterOptions`.
 * Cast at the call site:
 *   ```ts
 *   await llm.chat({
 *     tier: 'balanced',
 *     adapterOptions: { thinking: {...} } satisfies AnthropicChatExtensions,
 *   });
 *   ```
 */
export interface AnthropicChatExtensions {
  /** Document content blocks prepended to the first user message. */
  documents?: AnthropicDocument[];
  /** Search-result content blocks prepended to the first user message. */
  searchResults?: AnthropicSearchResult[];
  /** Extended-thinking configuration (top-level request field). */
  thinking?: AnthropicThinkingOption;
  /** Web-search tool (added to the tools array). */
  webSearch?: AnthropicWebSearchOption;
  /**
   * Effort level. On Claude 4.6 and later this is sent as
   * `output_config: { effort }` with `thinking: { type: 'adaptive' }` (unless
   * `thinking` is supplied). Models before 4.6 (e.g. claude-haiku-4-5) get a
   * thinking budget instead:
   * low→1024, medium→4096, high→8192, xhigh→12288, max→16384 budget_tokens,
   * kept below `max_tokens` (raised to fit when `maxTokens` isn't set).
   */
  effort?: AnthropicEffort;
  /** Per-call override of the adapter's `refusalFallbacks` switch (still model-gated). */
  refusalFallbacks?: boolean;
  /**
   * Applies to cache_control markers the adapter produces (currently the
   * system prompt when `cacheSystemPrompt` is set). 'standard' uses
   * Anthropic's default 5-minute TTL; 'extended' sets ttl='1h'.
   */
  cacheTtl?: AnthropicCacheTtl;
  /** Extra request headers merged with any adapter-generated headers. */
  extraHeaders?: Record<string, string>;
  /**
   * Escape hatch — keys are merged into the request body last, overriding
   * any translation the adapter produced. Use this for forward-looking
   * Anthropic features not yet modeled on this interface.
   */
  rawBodyOverrides?: Record<string, unknown>;
}

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

const EFFORT_ALIASES: Record<AnthropicEffort, Effort> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
  minimal: 'low',
  moderate: 'medium',
};

/**
 * Thinking budgets for models that predate effort. With the default answer
 * room added, the largest stays under the SDK's non-streaming ceiling.
 */
const THINKING_BUDGETS: Record<Effort, number> = {
  low: 1024,
  medium: 4096,
  high: 8192,
  xhigh: 12288,
  max: 16384,
};
const MIN_THINKING_BUDGET = 1024;

/** Current models think by default, and thinking counts against max_tokens. */
const DEFAULT_MAX_TOKENS = 16_000;
/** Models before 4.6 don't think unless asked. */
const LEGACY_DEFAULT_MAX_TOKENS = 4096;

const DEFAULT_MODELS: AnthropicTierModelMap = {
  fast: 'claude-haiku-4-5',
  balanced: 'claude-sonnet-5',
  reasoning: 'claude-opus-5',
  vision: 'claude-sonnet-5',
};

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const FALLBACK_MODELS = ['claude-opus-5', 'claude-fable-5-1'];

/** `rawFormat` of blocks this adapter produces, and replays verbatim. */
const RAW_FORMAT = 'anthropic';

/** Claude models before 4.6: thinking takes a token budget, and effort is sent as one. */
const BUDGET_THINKING_MODELS = [
  'claude-3',
  'claude-opus-4-0',
  'claude-opus-4-2025',
  'claude-sonnet-4-0',
  'claude-sonnet-4-2025',
  'claude-opus-4-1',
  'claude-opus-4-5',
  'claude-sonnet-4-5',
  'claude-haiku-4-5',
];

/** Models that still take temperature: the above, plus the 4.6 generation. */
const SAMPLING_MODELS = [...BUDGET_THINKING_MODELS, 'claude-opus-4-6', 'claude-sonnet-4-6'];

/** Matches a model id by family, ignoring platform prefixes (`us.anthropic.`) and suffixes. */
function isModelIn(model: string, families: string[]): boolean {
  const at = model.indexOf('claude-');
  const id = at === -1 ? model : model.slice(at);
  return families.some((f) => id.startsWith(f));
}

function mapStopReason(reason: string | null): LlmChatResult['stopReason'] {
  switch (reason) {
    case 'end_turn':
      return 'end_turn';
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return 'max_tokens';
    case 'tool_use':
      return 'tool_use';
    case 'stop_sequence':
      return 'stop_sequence';
    case 'refusal':
      return 'refusal';
    case 'pause_turn':
      return 'pause_turn';
    default:
      return 'end_turn';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A neutral block as the Messages API takes it. The neutral form is
 * Anthropic-shaped, so most blocks pass through. A block this adapter
 * produced goes back exactly as it came, so thinking signatures, redacted
 * thinking and block types the neutral form doesn't model survive a tool loop.
 */
function toAnthropicBlock(block: LlmContentBlock): Record<string, unknown> {
  if (block.rawFormat === RAW_FORMAT && isRecord(block.raw)) return block.raw;
  const { raw: _raw, rawFormat: _rawFormat, ...rest } = block;
  switch (block.type) {
    case 'thinking': {
      // Neutral thinking blocks carry their thinking in `text`.
      const { text, ...others } = rest;
      return { ...others, thinking: text ?? '' };
    }
    case 'tool_use':
      // Another provider's call whose arguments didn't parse carries a string.
      return { ...rest, input: isRecord(block.input) ? block.input : {} };
    default:
      return rest;
  }
}

/** The SDK's per-request options, or none when there is nothing to send. */
function requestOptions(
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
): AnthropicRequestOptions | undefined {
  const options: AnthropicRequestOptions = {};
  if (Object.keys(headers).length) options.headers = headers;
  if (signal) options.signal = signal;
  return options.headers || options.signal ? options : undefined;
}

function normalizeContent(content: unknown): Array<Record<string, unknown>> {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (Array.isArray(content)) return content as Array<Record<string, unknown>>;
  return [];
}

/**
 * Lattice adapter for Anthropic's Messages API. Pass an `@anthropic-ai/sdk`
 * client (0.30 or later), or anything with the same `messages.create`.
 *
 * Tool loop: push `result.contentBlocks` back unchanged as the assistant
 * message, then a user message of `tool_result` blocks, one per
 * `result.toolCalls` entry, all in that one message. Each block carries the
 * API's own block in `raw`, which is what goes back on the wire, so thinking
 * blocks keep their signatures. On `stopReason: 'pause_turn'`, push the
 * assistant message and call again. On `'refusal'`, don't treat the content
 * as an answer (see `refusalFallbacks`).
 */
export class AnthropicLlmAdapter extends LlmAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: LlmAdapterCapabilities = {
    supportsTools: true,
    supportsPromptCaching: true,
    supportsVision: true,
    supportsJsonMode: true,
    supportsStreaming: true,
    maxContextTokens: 200_000,
  };

  private readonly client: AnthropicClient;
  private readonly models: AnthropicTierModelMap;
  private readonly nativeStructuredOutput: AnthropicNativeStructuredOutputConfig;
  private readonly refusalFallbacks: boolean;
  private readonly fallbackModels: ReadonlySet<string>;

  constructor(opts: AnthropicLlmAdapterOptions) {
    super();
    this.client = opts.client;
    this.models = { ...DEFAULT_MODELS, ...(opts.models ?? {}) };
    this.id = opts.id ?? 'anthropic';
    this.displayName = opts.displayName ?? 'Anthropic Claude';
    this.nativeStructuredOutput = opts.nativeStructuredOutput ?? { enabled: false };
    this.refusalFallbacks = opts.refusalFallbacks !== undefined && opts.refusalFallbacks !== false;
    this.fallbackModels = new Set(
      typeof opts.refusalFallbacks === 'object' ? opts.refusalFallbacks.models : FALLBACK_MODELS,
    );
    if (this.nativeStructuredOutput.enabled && !this.nativeStructuredOutput.betaHeader) {
      throw new Error(
        'AnthropicLlmAdapter: nativeStructuredOutput.betaHeader is required when enabled is true.',
      );
    }
  }

  resolveModel(tier: CapabilityTier, explicit?: string): string {
    if (explicit) return explicit;
    return this.models[tier];
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    const { model, body, headers, betas } = this.buildRequest(options);
    const started = Date.now();
    const response = await this.send(body, headers, betas, options.signal);
    return this.toResult(response, options, model, Date.now() - started);
  }

  /**
   * `chat`, streamed: the same request with `stream: true`. Text is yielded
   * as its deltas arrive; a tool call when its block closes, arguments
   * complete; then the result, built from the events into the message
   * `chat` would have received — every block in the API's own form,
   * thinking signatures included — so a streamed turn replays into a tool
   * loop exactly as a `chat` turn does. Stopping early aborts the request.
   */
  async *chatStream(options: LlmChatOptions): AsyncIterable<LlmStreamEvent> {
    const { model, body, headers, betas } = this.buildRequest(options);
    const started = Date.now();
    // For `stream: true` the SDK's `create` resolves to a Stream of events;
    // the client interface, typed for the message it returns otherwise,
    // doesn't say so.
    const stream = (await this.send(
      { ...body, stream: true },
      headers,
      betas,
      options.signal,
    )) as unknown as AsyncIterable<AnthropicStreamEvent> & { controller?: AbortController };

    const message: AnthropicMessageResponse = { id: '', model, stop_reason: null, content: [] };
    const blocks: Array<AnthropicResponseBlock & Record<string, unknown>> = [];
    const partialJson: string[] = [];
    let ended = false;
    try {
      for await (const event of stream) {
        switch (event.type) {
          case 'message_start': {
            const head = event.message ?? {};
            if (head.id) message.id = head.id;
            if (head.model) message.model = head.model;
            if (head.usage) message.usage = { ...head.usage };
            break;
          }
          case 'content_block_start': {
            if (event.index === undefined || !event.content_block) break;
            blocks[event.index] = { ...event.content_block };
            partialJson[event.index] = '';
            break;
          }
          case 'content_block_delta': {
            const block = event.index === undefined ? undefined : blocks[event.index];
            const delta = event.delta;
            if (!block || !delta || event.index === undefined) break;
            switch (delta.type) {
              case 'text_delta':
                if (delta.text) {
                  block.text = (block.text ?? '') + delta.text;
                  yield { type: 'text', text: delta.text };
                }
                break;
              case 'input_json_delta':
                partialJson[event.index] = (partialJson[event.index] ?? '') + (delta.partial_json ?? '');
                break;
              case 'thinking_delta':
                block.thinking = (block.thinking ?? '') + (delta.thinking ?? '');
                break;
              case 'signature_delta':
                if (delta.signature !== undefined) block.signature = delta.signature;
                break;
              case 'citations_delta': {
                const citations = Array.isArray(block.citations) ? block.citations : [];
                block.citations = [...citations, delta.citation];
                break;
              }
              default:
                break;
            }
            break;
          }
          case 'content_block_stop': {
            const block = event.index === undefined ? undefined : blocks[event.index];
            if (!block || event.index === undefined) break;
            const json = partialJson[event.index];
            if ((block.type === 'tool_use' || block.type === 'server_tool_use') && json) {
              try {
                block.input = JSON.parse(json);
              } catch {
                // Not JSON: keep what the block started with, as chat would surface it.
              }
            }
            if (block.type === 'tool_use') {
              yield {
                type: 'tool_call',
                toolCall: { id: block.id ?? '', name: block.name ?? '', input: block.input ?? {} },
              };
            }
            break;
          }
          case 'message_delta': {
            if (event.delta && 'stop_reason' in event.delta) message.stop_reason = event.delta.stop_reason ?? null;
            if (event.usage) {
              const usage: Record<string, number | null | undefined> = { ...(message.usage ?? { input_tokens: 0, output_tokens: 0 }) };
              // The delta's input-side fields are null when they carry nothing.
              for (const [key, value] of Object.entries(event.usage)) if (typeof value === 'number') usage[key] = value;
              message.usage = usage as AnthropicMessageResponse['usage'];
            }
            break;
          }
          default:
            break;
        }
      }
      ended = true;
    } finally {
      // The reader left early: the request is over for us, so end it for the SDK too.
      if (!ended) stream.controller?.abort();
    }

    message.content = blocks.filter(Boolean);
    const result = this.toResult(message, options, model, Date.now() - started);
    yield { type: 'result', result };
  }

  /** One request, through the beta surface when a beta is needed and the client has one. */
  private send(
    body: Record<string, unknown>,
    headers: Record<string, string>,
    betas: string[],
    signal: AbortSignal | undefined,
  ): Promise<AnthropicMessageResponse> {
    if (betas.length && this.client.beta) {
      return this.client.beta.messages.create({ ...body, betas } as never, requestOptions(headers, signal));
    }
    const withBetas = { ...headers };
    if (betas.length) withBetas['anthropic-beta'] = betas.join(',');
    return this.client.messages.create(body as never, requestOptions(withBetas, signal));
  }

  /** The request for these options: the model it names, the body, the headers, and the betas it needs. */
  private buildRequest(options: LlmChatOptions): {
    model: string;
    body: Record<string, unknown>;
    headers: Record<string, string>;
    betas: string[];
  } {
    const tier = options.tier ?? 'balanced';
    const model = this.resolveModel(tier, options.model);
    const ext = (options.adapterOptions ?? {}) as unknown as AnthropicChatExtensions;

    const cacheControl: Record<string, unknown> = { type: 'ephemeral' };
    if (ext.cacheTtl === 'extended') cacheControl.ttl = '1h';

    const budgetThinking = isModelIn(model, BUDGET_THINKING_MODELS);
    const effort = ext.effort ? EFFORT_ALIASES[ext.effort] : undefined;
    let maxTokens =
      options.maxTokens ?? (budgetThinking ? LEGACY_DEFAULT_MAX_TOKENS : DEFAULT_MAX_TOKENS);
    const outputConfig: Record<string, unknown> = {};

    const messages = this.buildMessages(options, ext);
    const body: Record<string, unknown> = { model, messages };

    if (ext.thinking) {
      body.thinking = ext.thinking;
    } else if (effort && budgetThinking) {
      const wanted = THINKING_BUDGETS[effort];
      // budget_tokens counts against max_tokens: leave room to answer.
      if (options.maxTokens === undefined) maxTokens = wanted + LEGACY_DEFAULT_MAX_TOKENS;
      const budget = Math.min(wanted, maxTokens - 1);
      if (budget >= MIN_THINKING_BUDGET) {
        body.thinking = { type: 'enabled', budget_tokens: budget };
      }
    } else if (effort) {
      body.thinking = { type: 'adaptive' };
    }
    if (effort && !budgetThinking) outputConfig.effort = effort;
    body.max_tokens = maxTokens;

    // Temperature is a hint: models from claude-opus-4-7 on reject it, as does
    // any model while it thinks, so it's only sent where it's accepted.
    const thinkingOn =
      body.thinking !== undefined && (body.thinking as { type?: string }).type !== 'disabled';
    const takesTemperature = !model.includes('claude-') || isModelIn(model, SAMPLING_MODELS);
    if (options.temperature !== undefined && takesTemperature && !thinkingOn) {
      body.temperature = options.temperature;
    }

    if (options.system !== undefined) {
      body.system = options.cacheSystemPrompt
        ? [
            {
              type: 'text',
              text: options.system,
              cache_control: cacheControl,
            },
          ]
        : options.system;
    }

    const useNativeStructured =
      this.nativeStructuredOutput.enabled && options.jsonSchema !== undefined;

    const tools: Array<Record<string, unknown>> = [];
    if (options.tools?.length) {
      for (const t of options.tools) {
        tools.push({
          name: t.name,
          description: t.description,
          input_schema: t.input_schema,
        });
      }
    }
    if (options.jsonSchema && useNativeStructured) {
      outputConfig.format = { type: 'json_schema', schema: options.jsonSchema.schema };
    } else if (options.jsonSchema) {
      tools.push({
        name: options.jsonSchema.name,
        description:
          options.jsonSchema.description ??
          'Return the response in this JSON format.',
        input_schema: options.jsonSchema.schema,
      });
      body.tool_choice = { type: 'tool', name: options.jsonSchema.name };
    }
    if (ext.webSearch) {
      const webSearchTool: Record<string, unknown> = {
        type: ext.webSearch.version,
        name: 'web_search',
      };
      if (ext.webSearch.allowed_domains)
        webSearchTool.allowed_domains = ext.webSearch.allowed_domains;
      if (ext.webSearch.blocked_domains)
        webSearchTool.blocked_domains = ext.webSearch.blocked_domains;
      if (ext.webSearch.max_uses !== undefined)
        webSearchTool.max_uses = ext.webSearch.max_uses;
      if (ext.webSearch.user_location)
        webSearchTool.user_location = ext.webSearch.user_location;
      tools.push(webSearchTool);
    }
    if (tools.length) body.tools = tools;
    if (Object.keys(outputConfig).length) body.output_config = outputConfig;

    const headers: Record<string, string> = { ...(ext.extraHeaders ?? {}) };
    // Caller betas first, then the adapter's.
    const betas = (headers['anthropic-beta'] ?? '')
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean);
    delete headers['anthropic-beta'];
    if (useNativeStructured && this.nativeStructuredOutput.betaHeader) {
      betas.push(this.nativeStructuredOutput.betaHeader);
    }
    if ((ext.refusalFallbacks ?? this.refusalFallbacks) && this.fallbackModels.has(model)) {
      betas.push(FALLBACK_BETA);
      body.fallbacks = 'default';
    }

    if (ext.rawBodyOverrides) {
      for (const [k, v] of Object.entries(ext.rawBodyOverrides)) {
        body[k] = v;
      }
    }

    return { model, body, headers, betas: [...new Set(betas)] };
  }

  /** The neutral result for a response, whether it came whole or was assembled from a stream. */
  private toResult(
    response: AnthropicMessageResponse,
    options: LlmChatOptions,
    model: string,
    latencyMs: number,
  ): LlmChatResult {
    const text = response.content
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text ?? '')
      .join('');

    const contentBlocks: LlmContentBlock[] = response.content.map((c) => ({
      type: c.type as LlmContentBlock['type'],
      text: c.type === 'thinking' && c.thinking !== undefined ? c.thinking : c.text,
      id: c.id,
      name: c.name,
      input: c.input,
      tool_use_id: c.tool_use_id,
      content: c.content,
      signature: c.signature ?? undefined,
      // Replayed verbatim when the turn is echoed back (see toAnthropicBlock).
      raw: c,
      rawFormat: RAW_FORMAT,
    }));

    const toolCalls: LlmToolCall[] = response.content
      .filter((c) => c.type === 'tool_use')
      .map((c) => ({
        id: c.id ?? '',
        name: c.name ?? '',
        input: c.input ?? {},
      }));

    let parsed: unknown;
    if (options.jsonSchema) {
      const jsonBlock = response.content.find((c) => c.type === 'json');
      if (jsonBlock?.text !== undefined) {
        try {
          parsed = JSON.parse(jsonBlock.text);
        } catch {
          // Native block present but unparsable — fall through to tool-use path.
        }
      }
      if (parsed === undefined) {
        const schemaName = options.jsonSchema.name;
        const hit = response.content.find(
          (c) => c.type === 'tool_use' && c.name === schemaName,
        );
        if (hit) parsed = hit.input;
      }
    }

    return {
      text,
      contentBlocks,
      stopReason: mapStopReason(response.stop_reason),
      providerStopReason: response.stop_reason ?? undefined,
      model: response.model || model,
      adapter: this.id,
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
      cacheReadTokens: response.usage?.cache_read_input_tokens ?? 0,
      cacheCreationTokens: response.usage?.cache_creation_input_tokens ?? 0,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      parsed,
      latencyMs,
    };
  }

  private buildMessages(
    options: LlmChatOptions,
    ext: AnthropicChatExtensions,
  ): Array<Record<string, unknown>> {
    const prefixBlocks: Array<Record<string, unknown>> = [];
    if (ext.documents) {
      for (const d of ext.documents) prefixBlocks.push({ type: 'document', ...d });
    }
    if (ext.searchResults) {
      for (const s of ext.searchResults) prefixBlocks.push({ type: 'search_result', ...s });
    }

    if (options.messages?.length) {
      const mapped = options.messages.map((m) => ({
        role: m.role === 'system' ? 'user' : m.role,
        content:
          typeof m.content === 'string'
            ? (m.content as unknown)
            : m.content.map(toAnthropicBlock),
      }));
      if (prefixBlocks.length) {
        const firstUserIdx = mapped.findIndex((m) => m.role === 'user');
        if (firstUserIdx !== -1) {
          const existing = normalizeContent(mapped[firstUserIdx]!.content);
          mapped[firstUserIdx] = {
            role: 'user',
            content: [...prefixBlocks, ...existing],
          };
        } else {
          mapped.unshift({ role: 'user', content: prefixBlocks });
        }
      }
      return mapped as Array<Record<string, unknown>>;
    }
    if (options.userMessage) {
      if (prefixBlocks.length) {
        return [
          {
            role: 'user',
            content: [...prefixBlocks, { type: 'text', text: options.userMessage }],
          },
        ];
      }
      return [{ role: 'user', content: options.userMessage }];
    }
    if (prefixBlocks.length) {
      return [{ role: 'user', content: prefixBlocks }];
    }
    return [];
  }
}
