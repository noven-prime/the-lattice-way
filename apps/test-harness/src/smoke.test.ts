import { describe, expect, it } from 'vitest';
import { createTestRegistry, StubLlmAdapter } from '@the-lattice-way/testing';
import {
  AnthropicLlmAdapter,
  type AnthropicChatExtensions,
  type AnthropicClient,
  type AnthropicRequestOptions,
} from '@the-lattice-way/llm-anthropic';

interface RecordedCall {
  body: Record<string, unknown>;
  options?: AnthropicRequestOptions;
}

interface FakeResponseBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  signature?: string;
  thinking?: string;
}

interface FakeResponse {
  id: string;
  model: string;
  stop_reason: string | null;
  content: FakeResponseBlock[];
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
}

function makeFakeAnthropic(respond: () => FakeResponse): {
  client: AnthropicClient;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const client: AnthropicClient = {
    messages: {
      create: async (body, options) => {
        calls.push({ body, options });
        // Fake client erases the real response shape; it's structurally
        // compatible with the internal AnthropicMessageResponse type.
        return respond() as unknown as Awaited<
          ReturnType<AnthropicClient['messages']['create']>
        >;
      },
    },
  };
  return { client, calls };
}

describe('the-lattice-way workspace smoke test', () => {
  it('wires a test registry with the default stub LLM adapter', async () => {
    const harness = await createTestRegistry();

    expect(harness.registry).toBeDefined();
    expect(harness.llm).toBeDefined();
    expect(harness.llmAdapter).toBeInstanceOf(StubLlmAdapter);
  });

  it('round-trips jsonSchema + parsed through the stub LLM adapter', async () => {
    const stub = new StubLlmAdapter();
    expect(stub.capabilities.supportsJsonMode).toBe(true);

    const payload = { verdict: 'approve' as const, confidence: 0.92 };
    stub.queueParsed(payload);

    const result = await stub.chat({
      userMessage: 'Classify this.',
      jsonSchema: {
        name: 'classification',
        schema: {
          type: 'object',
          properties: {
            verdict: { type: 'string', enum: ['approve', 'reject'] },
            confidence: { type: 'number' },
          },
          required: ['verdict', 'confidence'],
        },
      },
    });

    expect(result.parsed).toEqual(payload);
    expect(result.stopReason).toBe('tool_use');
    expect(result.toolCalls?.[0]).toMatchObject({
      name: 'classification',
      input: payload,
    });

    const [call] = stub.getCalls();
    expect(call?.jsonSchema?.name).toBe('classification');
  });

  it('Tier 1 — AnthropicLlmAdapter forces a synthetic tool when jsonSchema is set', async () => {
    const payload = { sentiment: 'positive' as const };
    const { client, calls } = makeFakeAnthropic(() => ({
      id: 'msg_1',
      model: 'claude-sonnet-4-6',
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: 'tu_1', name: 'sentiment', input: payload }],
      usage: { input_tokens: 10, output_tokens: 5 },
    }));

    const adapter = new AnthropicLlmAdapter({ client });
    const result = await adapter.chat({
      userMessage: 'hello',
      jsonSchema: {
        name: 'sentiment',
        schema: { type: 'object', properties: { sentiment: { type: 'string' } } },
      },
    });

    expect(result.parsed).toEqual(payload);
    const [call] = calls;
    expect(call?.body.tool_choice).toEqual({ type: 'tool', name: 'sentiment' });
    const tools = call?.body.tools as Array<Record<string, unknown>>;
    expect(tools?.[0]?.name).toBe('sentiment');
    expect(call?.options).toBeUndefined();
  });

  it('Tier 2 — uses native output_config + beta header when nativeStructuredOutput is enabled', async () => {
    const payload = { verdict: 'approve' as const };
    const { client, calls } = makeFakeAnthropic(() => ({
      id: 'msg_2',
      model: 'claude-sonnet-4-6',
      stop_reason: 'end_turn',
      content: [{ type: 'json', text: JSON.stringify(payload) }],
      usage: { input_tokens: 10, output_tokens: 5 },
    }));

    const adapter = new AnthropicLlmAdapter({
      client,
      nativeStructuredOutput: {
        enabled: true,
        betaHeader: 'structured-outputs-2025-10-21',
      },
    });
    const result = await adapter.chat({
      userMessage: 'classify',
      jsonSchema: {
        name: 'verdict',
        schema: { type: 'object', properties: { verdict: { type: 'string' } } },
      },
    });

    expect(result.parsed).toEqual(payload);
    const [call] = calls;
    expect(call?.body.output_config).toEqual({
      format: {
        type: 'json_schema',
        schema: { type: 'object', properties: { verdict: { type: 'string' } } },
      },
    });
    expect(call?.body.tool_choice).toBeUndefined();
    expect(call?.body.tools).toBeUndefined();
    expect(call?.options?.headers?.['anthropic-beta']).toBe('structured-outputs-2025-10-21');
  });

  it('Tier 2 — refuses to enable without a beta header', () => {
    const { client } = makeFakeAnthropic(() => ({
      id: 'm',
      model: 'x',
      stop_reason: 'end_turn',
      content: [],
      usage: { input_tokens: 0, output_tokens: 0 },
    }));
    expect(
      () => new AnthropicLlmAdapter({ client, nativeStructuredOutput: { enabled: true } }),
    ).toThrow(/betaHeader is required/);
  });

  it('Tier 3 — translates documents, thinking (via effort), webSearch, cacheTtl, and raw overrides', async () => {
    const { client, calls } = makeFakeAnthropic(() => ({
      id: 'msg_3',
      model: 'claude-opus-4-7',
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: 'deliberating...', signature: 'sig_1' },
        { type: 'text', text: 'done' },
      ],
      usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 80 },
    }));

    const adapter = new AnthropicLlmAdapter({ client });
    const ext: AnthropicChatExtensions = {
      documents: [
        {
          source: { type: 'text', media_type: 'text/plain', data: 'policy text' },
          title: 'Refund Policy',
          citations: { enabled: true },
        },
      ],
      webSearch: {
        version: 'web_search_20250305',
        enabled: true,
        allowed_domains: ['example.com'],
        max_uses: 3,
      },
      effort: 'high',
      cacheTtl: 'extended',
      extraHeaders: { 'anthropic-beta': 'web-search-2025-01-01' },
      rawBodyOverrides: { metadata: { user_id: 'u_42' } },
    };

    const result = await adapter.chat({
      system: 'you are helpful',
      cacheSystemPrompt: true,
      userMessage: 'Can I get a refund?',
      tier: 'reasoning',
      adapterOptions: ext,
    });

    const [call] = calls;
    const body = call!.body;

    // Documents prepended to the first user message.
    const messages = body.messages as Array<Record<string, unknown>>;
    const userContent = messages[0]!.content as Array<Record<string, unknown>>;
    expect(userContent[0]?.type).toBe('document');
    expect(userContent[0]?.title).toBe('Refund Policy');
    expect(userContent.at(-1)).toEqual({ type: 'text', text: 'Can I get a refund?' });

    // effort → adaptive thinking + output_config.effort on the reasoning tier's model.
    expect(body.model).toBe('claude-opus-5');
    expect(body.thinking).toEqual({ type: 'adaptive' });
    expect(body.output_config).toEqual({ effort: 'high' });

    // Web search tool.
    const tools = body.tools as Array<Record<string, unknown>>;
    expect(tools[0]).toMatchObject({
      type: 'web_search_20250305',
      name: 'web_search',
      allowed_domains: ['example.com'],
      max_uses: 3,
    });

    // Extended cache TTL applied to system prompt.
    const systemBlocks = body.system as Array<Record<string, unknown>>;
    expect(systemBlocks[0]?.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });

    // Raw overrides merged last.
    expect(body.metadata).toEqual({ user_id: 'u_42' });

    // extraHeaders propagated.
    expect(call?.options?.headers?.['anthropic-beta']).toBe('web-search-2025-01-01');

    // Thinking block surfaces as a content block with text + signature.
    const thinkingBlock = result.contentBlocks.find((b) => b.type === 'thinking');
    expect(thinkingBlock?.text).toBe('deliberating...');
    expect(thinkingBlock?.signature).toBe('sig_1');
    expect(result.text).toBe('done');
  });

  it('Tier 3 — extended structured output beta header merges with caller extraHeaders', async () => {
    const { client, calls } = makeFakeAnthropic(() => ({
      id: 'msg_4',
      model: 'claude-sonnet-4-6',
      stop_reason: 'end_turn',
      content: [{ type: 'json', text: '{}' }],
      usage: { input_tokens: 1, output_tokens: 1 },
    }));
    const adapter = new AnthropicLlmAdapter({
      client,
      nativeStructuredOutput: { enabled: true, betaHeader: 'structured-outputs-2025-10-21' },
    });
    await adapter.chat({
      userMessage: 'x',
      jsonSchema: { name: 's', schema: {} },
      adapterOptions: {
        extraHeaders: { 'anthropic-beta': 'other-beta-2025-01-01' },
      } satisfies AnthropicChatExtensions,
    });
    expect(calls[0]?.options?.headers?.['anthropic-beta']).toBe(
      'other-beta-2025-01-01,structured-outputs-2025-10-21',
    );
  });
});
