import {
  LlmAdapter,
  type CapabilityTier,
  type LlmAdapterCapabilities,
  type LlmChatOptions,
  type LlmChatResult,
  type LlmContentBlock,
  type LlmToolCall,
} from '@the-lattice-way/llm';

/**
 * Minimal shape of the AWS Bedrock Runtime converse API. Keeps this adapter
 * independent of a specific @aws-sdk/client-bedrock-runtime version.
 */
export interface BedrockConverseRequest {
  modelId: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: Array<Record<string, unknown>>;
  }>;
  system?: Array<{ text: string }>;
  inferenceConfig?: {
    maxTokens?: number;
    temperature?: number;
  };
  toolConfig?: {
    tools: Array<{
      toolSpec: {
        name: string;
        description: string;
        inputSchema: { json: unknown };
      };
    }>;
  };
}

export interface BedrockConverseResponse {
  output: {
    message: {
      role: string;
      content: Array<Record<string, unknown>>;
    };
  };
  stopReason: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

export interface BedrockConverseApi {
  (request: BedrockConverseRequest): Promise<BedrockConverseResponse>;
}

export interface BedrockTierModelMap {
  fast: string;
  balanced: string;
  reasoning: string;
  vision: string;
}

export interface BedrockLlmAdapterOptions {
  /** A function that invokes Bedrock converse. Apps wire their own AWS client. */
  converse: BedrockConverseApi;
  models?: Partial<BedrockTierModelMap>;
  id?: string;
  displayName?: string;
}

const DEFAULT_MODELS: BedrockTierModelMap = {
  fast: 'anthropic.claude-3-5-haiku-20241022-v1:0',
  balanced: 'anthropic.claude-sonnet-4-20250514-v1:0',
  reasoning: 'anthropic.claude-opus-4-20250514-v1:0',
  vision: 'anthropic.claude-sonnet-4-20250514-v1:0',
};

function mapStopReason(reason: string): LlmChatResult['stopReason'] {
  switch (reason) {
    case 'end_turn':
      return 'end_turn';
    case 'max_tokens':
      return 'max_tokens';
    case 'tool_use':
      return 'tool_use';
    case 'stop_sequence':
      return 'stop_sequence';
    default:
      return 'end_turn';
  }
}

export class BedrockLlmAdapter extends LlmAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: LlmAdapterCapabilities = {
    supportsTools: true,
    supportsPromptCaching: false,
    supportsVision: true,
    supportsJsonMode: false,
    supportsStreaming: true,
    maxContextTokens: 200_000,
  };

  private readonly converse: BedrockConverseApi;
  private readonly models: BedrockTierModelMap;

  constructor(opts: BedrockLlmAdapterOptions) {
    super();
    this.converse = opts.converse;
    this.models = { ...DEFAULT_MODELS, ...(opts.models ?? {}) };
    this.id = opts.id ?? 'bedrock';
    this.displayName = opts.displayName ?? 'AWS Bedrock';
  }

  resolveModel(tier: CapabilityTier, explicit?: string): string {
    if (explicit) return explicit;
    return this.models[tier];
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    const tier = options.tier ?? 'balanced';
    const modelId = this.resolveModel(tier, options.model);

    const messages = this.buildMessages(options);
    const request: BedrockConverseRequest = {
      modelId,
      messages,
    };
    if (options.system) request.system = [{ text: options.system }];
    if (options.maxTokens !== undefined || options.temperature !== undefined) {
      request.inferenceConfig = {
        maxTokens: options.maxTokens,
        temperature: options.temperature,
      };
    }
    if (options.tools?.length) {
      request.toolConfig = {
        tools: options.tools.map((t) => ({
          toolSpec: {
            name: t.name,
            description: t.description,
            inputSchema: { json: t.input_schema },
          },
        })),
      };
    }

    const started = Date.now();
    const response = await this.converse(request);
    const latencyMs = Date.now() - started;

    const content = response.output.message.content;
    const text = content
      .filter((c) => typeof (c as { text?: string }).text === 'string')
      .map((c) => (c as { text: string }).text)
      .join('');

    const contentBlocks: LlmContentBlock[] = content.map((c) => {
      const maybe = c as Record<string, unknown>;
      if (typeof maybe.text === 'string') {
        return { type: 'text', text: maybe.text as string };
      }
      if (maybe.toolUse) {
        const tu = maybe.toolUse as { toolUseId: string; name: string; input: unknown };
        return {
          type: 'tool_use',
          id: tu.toolUseId,
          name: tu.name,
          input: tu.input,
        };
      }
      return { type: 'text', text: '' };
    });

    const toolCalls: LlmToolCall[] | undefined = contentBlocks
      .filter((b) => b.type === 'tool_use' && b.id && b.name)
      .map((b) => ({ id: b.id ?? '', name: b.name ?? '', input: b.input ?? {} }));
    const toolCallsOut = toolCalls?.length ? toolCalls : undefined;

    return {
      text,
      contentBlocks,
      stopReason: mapStopReason(response.stopReason),
      model: modelId,
      adapter: this.id,
      inputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      toolCalls: toolCallsOut,
      latencyMs,
    };
  }

  private buildMessages(
    options: LlmChatOptions
  ): BedrockConverseRequest['messages'] {
    if (options.messages?.length) {
      return options.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          content:
            typeof m.content === 'string'
              ? [{ text: m.content }]
              : (m.content as unknown as Array<Record<string, unknown>>),
        }));
    }
    if (options.userMessage) {
      return [{ role: 'user', content: [{ text: options.userMessage }] }];
    }
    return [];
  }
}
