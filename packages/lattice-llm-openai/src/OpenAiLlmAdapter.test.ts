import { describe, expect, it } from 'vitest';
import {
  createAuditPostMiddleware,
  createAuditPreMiddleware,
  createBudgetMiddleware,
  createCacheMiddleware,
  createObservabilityMiddleware,
  createPromptCachingMiddleware,
  createRetryMiddleware,
  createTierGateMiddleware,
  InMemoryLlmResponseCache,
  LlmRouter,
  NoopLlmAuditHandler,
  type LlmChatResult,
  type LlmClient,
  type LlmContentBlock,
  type LlmMessage,
  type LlmStreamEvent,
  type LlmTool,
} from '@the-lattice-way/llm';
import { OpenAiLlmAdapter, type OpenAiClient, type OpenAiRequestOptions } from './OpenAiLlmAdapter.js';

// The SDK, faked: each test queues the responses the model gives, and reads
// back the requests the adapter sent, and the request options beside them.
function fakeOpenAi(...replies: unknown[]): {
  client: OpenAiClient;
  sent: Array<Record<string, unknown>>;
  sentOptions: Array<OpenAiRequestOptions | undefined>;
} {
  const sent: Array<Record<string, unknown>> = [];
  const sentOptions: Array<OpenAiRequestOptions | undefined> = [];
  const client: OpenAiClient = {
    chat: {
      completions: {
        create: async (body: Record<string, unknown>, options?: OpenAiRequestOptions) => {
          sent.push(structuredClone(body));
          sentOptions.push(options);
          const reply = replies.shift();
          if (!reply) throw new Error('no reply queued');
          return reply as never;
        },
      },
    },
  };
  return { client, sent, sentOptions };
}

const lights: LlmTool = {
  name: 'home_setSpaceLights',
  description: 'Lights in a space',
  input_schema: { type: 'object', properties: { spaceId: { type: 'string' }, on: { type: 'boolean' } } },
};

const toolCallReply = (...calls: unknown[]) => ({
  id: 'r1',
  model: 'qwen3:8b',
  choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: calls } }],
});

const textReply = (text: string) => ({
  id: 'r2',
  model: 'qwen3:8b',
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }],
  usage: { prompt_tokens: 40, completion_tokens: 8, total_tokens: 48 },
});

/** The loop a caller runs (as lattice-core's AgentDispatcher does): echo the turn, answer every call. */
async function toolLoop(llm: LlmClient, text: string): Promise<{ results: LlmChatResult[]; messages: LlmMessage[] }> {
  const messages: LlmMessage[] = [{ role: 'user', content: text }];
  const results: LlmChatResult[] = [];
  for (let step = 0; step < 4; step++) {
    const result = await llm.chat({ system: 'You are the house.', messages, tools: [lights] });
    results.push(result);
    messages.push({ role: 'assistant', content: result.contentBlocks });
    if (!result.toolCalls?.length) return { results, messages };
    messages.push({
      role: 'user',
      content: result.toolCalls.map(
        (call): LlmContentBlock =>
          call.inputError
            ? { type: 'tool_result', tool_use_id: call.id, content: call.inputError, is_error: true }
            : { type: 'tool_result', tool_use_id: call.id, content: '{"ok":true}' },
      ),
    });
  }
  throw new Error('the loop never finished');
}

describe('OpenAiLlmAdapter', () => {
  it('runs a two-step tool loop through LlmRouter: tool calls, then tool messages, then an answer', async () => {
    const { client, sent } = fakeOpenAi(
      toolCallReply(
        { id: 'call_1', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{"spaceId":"kitchen","on":false}' } },
        { id: 'call_2', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{"spaceId":"hall","on":false}' } },
      ),
      textReply('Both are off.'),
    );
    const adapter = new OpenAiLlmAdapter({ id: 'ollama', client, model: 'qwen3:8b' });
    const llm = new LlmRouter({ adapters: { ollama: adapter }, routing: { default: 'ollama' } });

    const { results } = await toolLoop(llm, 'kitchen and hall lights off');

    expect(results[0]).toMatchObject({
      stopReason: 'tool_use',
      providerStopReason: 'tool_calls',
      adapter: 'ollama',
      toolCalls: [
        { id: 'call_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
        { id: 'call_2', name: 'home_setSpaceLights', input: { spaceId: 'hall', on: false } },
      ],
      // This reply carried no usage, as some local servers do.
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(results[1]).toMatchObject({ text: 'Both are off.', stopReason: 'end_turn', inputTokens: 40, outputTokens: 8 });

    expect(sent[0]).toMatchObject({
      model: 'qwen3:8b',
      tools: [{ type: 'function', function: { name: 'home_setSpaceLights', description: 'Lights in a space', parameters: lights.input_schema } }],
    });
    expect(sent[1]!.messages).toEqual([
      { role: 'system', content: 'You are the house.' },
      { role: 'user', content: 'kitchen and hall lights off' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{"spaceId":"kitchen","on":false}' } },
          { id: 'call_2', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{"spaceId":"hall","on":false}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
      { role: 'tool', tool_call_id: 'call_2', content: '{"ok":true}' },
    ]);
  });

  it('surfaces arguments that are not JSON, so the caller answers with an error instead of running the tool', async () => {
    const { client, sent } = fakeOpenAi(
      toolCallReply({ id: 'c', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{oops' } }),
      textReply('Sorry.'),
    );
    const adapter = new OpenAiLlmAdapter({ client, model: 'm' });

    const { results } = await toolLoop(adapter, 'kitchen lights off');

    expect(results[0]!.toolCalls?.[0]).toMatchObject({ id: 'c', input: '{oops', inputError: expect.stringMatching(/not valid JSON/) });
    const messages = sent[1]!.messages as Array<Record<string, unknown>>;
    // The call goes back as the model sent it, and the error answers it.
    expect(messages.at(-2)).toMatchObject({ tool_calls: [{ id: 'c', function: { arguments: '{oops' } }] });
    expect(messages.at(-1)).toEqual({
      role: 'tool',
      tool_call_id: 'c',
      content: expect.stringMatching(/^Error: Tool arguments are not valid JSON/),
    });
  });

  it('flags arguments that parse to something other than an object, and reads empty arguments as {}', async () => {
    const { client } = fakeOpenAi(
      toolCallReply(
        { id: 'a', type: 'function', function: { name: 'x', arguments: '[1,2]' } },
        { id: 'b', type: 'function', function: { name: 'y', arguments: '' } },
      ),
    );
    const result = await new OpenAiLlmAdapter({ client, model: 'm' }).chat({ userMessage: 'go' });
    expect(result.toolCalls?.[0]).toMatchObject({ input: '[1,2]', inputError: 'Tool arguments must be a JSON object.' });
    expect(result.toolCalls?.[1]).toEqual({ id: 'b', name: 'y', input: {} });
  });

  it('skips tool calls that are not function calls (openai v5+ custom tools)', async () => {
    const { client } = fakeOpenAi(
      toolCallReply(
        { id: 'custom_1', type: 'custom', custom: { name: 'grammar_tool', input: 'raw text' } },
        { id: 'call_1', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{}' } },
      ),
    );
    const result = await new OpenAiLlmAdapter({ client, model: 'm' }).chat({ userMessage: 'go' });
    expect(result.toolCalls).toEqual([{ id: 'call_1', name: 'home_setSpaceLights', input: {} }]);
    expect(result.contentBlocks).toEqual([{ type: 'tool_use', id: 'call_1', name: 'home_setSpaceLights', input: {} }]);
  });

  it('copes with local servers that finish with "stop" while calling tools, and send no call ids', async () => {
    const { client } = fakeOpenAi({
      id: 'r',
      choices: [
        {
          finish_reason: 'stop',
          message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'home_setSpaceLights', arguments: '{}' } }] },
        },
      ],
    });
    const result = await new OpenAiLlmAdapter({ client, model: 'llama3.1' }).chat({ userMessage: 'go' });
    expect(result.stopReason).toBe('tool_use');
    expect(result.toolCalls).toEqual([{ id: 'call_0', name: 'home_setSpaceLights', input: {} }]);
    expect(result.model).toBe('llama3.1');
  });

  it('maps refusals and content filtering to "refusal"', async () => {
    const { client } = fakeOpenAi(
      { id: 'r', model: 'm', choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: null, refusal: "I can't help with that." } }] },
      { id: 'r', model: 'm', choices: [{ finish_reason: 'content_filter', message: { role: 'assistant', content: null } }] },
    );
    const adapter = new OpenAiLlmAdapter({ client, model: 'm' });
    expect(await adapter.chat({ userMessage: 'x' })).toMatchObject({ stopReason: 'refusal', text: "I can't help with that." });
    expect(await adapter.chat({ userMessage: 'x' })).toMatchObject({ stopReason: 'refusal', providerStopReason: 'content_filter' });
  });

  it('translates an Anthropic-shaped history: thinking dropped, tool_use to tool_calls, error results said in words', async () => {
    const { client, sent } = fakeOpenAi(textReply('Done.'));
    await new OpenAiLlmAdapter({ client, model: 'grok-4' }).chat({
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'lights off' }] },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', text: '', signature: 'sig', raw: { type: 'thinking', thinking: '', signature: 'sig' }, rawFormat: 'anthropic' },
            { type: 'text', text: 'On it.' },
            { type: 'tool_use', id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen' } },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'tu_1', content: [{ type: 'text', text: 'no such space' }], is_error: true },
            { type: 'text', text: 'try the hall' },
          ],
        },
      ],
    });
    expect(sent[0]!.messages).toEqual([
      { role: 'user', content: 'lights off' },
      {
        role: 'assistant',
        content: 'On it.',
        tool_calls: [{ id: 'tu_1', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{"spaceId":"kitchen"}' } }],
      },
      { role: 'tool', tool_call_id: 'tu_1', content: 'Error: no such space' },
      { role: 'user', content: 'try the hall' },
    ]);
  });

  it('sends images as image_url parts', async () => {
    const { client, sent } = fakeOpenAi(textReply('A cat.'));
    await new OpenAiLlmAdapter({ client, model: 'm' }).chat({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
            { type: 'text', text: 'What is this?' },
          ],
        },
      ],
    });
    expect(sent[0]!.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
          { type: 'text', text: 'What is this?' },
        ],
      },
    ]);
  });

  it('requires a model: from the call, the tier map, or the adapter default', async () => {
    const { client, sent } = fakeOpenAi(textReply('a'), textReply('b'), textReply('c'));
    await expect(new OpenAiLlmAdapter({ client }).chat({ userMessage: 'x' })).rejects.toThrow(
      /no model for tier "balanced"/,
    );

    const adapter = new OpenAiLlmAdapter({ client, model: 'default-model', models: { fast: 'fast-model' } });
    await adapter.chat({ userMessage: 'x' });
    await adapter.chat({ userMessage: 'x', tier: 'fast' });
    await adapter.chat({ userMessage: 'x', tier: 'fast', model: 'explicit-model' });
    expect(sent.map((b) => b.model)).toEqual(['default-model', 'fast-model', 'explicit-model']);
  });

  it('sends maxTokens as max_tokens, or max_completion_tokens when configured', async () => {
    const { client, sent } = fakeOpenAi(textReply('a'), textReply('b'));
    await new OpenAiLlmAdapter({ client, model: 'm' }).chat({ userMessage: 'x', maxTokens: 100 });
    await new OpenAiLlmAdapter({ client, model: 'gpt-5', maxTokensParam: 'max_completion_tokens' }).chat({
      userMessage: 'x',
      maxTokens: 100,
    });
    expect(sent[0]).toMatchObject({ max_tokens: 100 });
    expect(sent[1]).toMatchObject({ max_completion_tokens: 100 });
    expect(sent[1]).not.toHaveProperty('max_tokens');
  });

  it("hands the caller's abort signal to the SDK, through LlmRouter and every built-in middleware", async () => {
    const { client, sentOptions } = fakeOpenAi(textReply('a'), textReply('b'));
    const adapter = new OpenAiLlmAdapter({ client, model: 'm' });
    const noAudit = new NoopLlmAuditHandler();
    const llm = new LlmRouter({
      adapters: { openai: adapter },
      routing: { default: 'openai' },
      middleware: [
        // Downgrades the tier, so the options are copied on the way down.
        createTierGateMiddleware({ handler: { check: async () => 'fast' } }),
        createBudgetMiddleware({ handler: { check: async () => true, record: async () => {} } }),
        createAuditPreMiddleware({ handler: noAudit }),
        createPromptCachingMiddleware(),
        createCacheMiddleware({ cache: new InMemoryLlmResponseCache() }),
        createObservabilityMiddleware({
          tracer: { startSpan: () => ({ end() {}, setAttribute() {}, recordException() {} }) },
        }),
        createRetryMiddleware(),
        createAuditPostMiddleware({ handler: noAudit }),
      ],
    });

    const { signal } = new AbortController();
    await llm.chat({ userMessage: 'x', signal });
    await adapter.chat({ userMessage: 'y' });

    expect(sentOptions[0]?.signal).toBe(signal);
    // No signal, no request options.
    expect(sentOptions[1]).toBeUndefined();
  });

  it('rejects when the caller aborts mid-request, without a retry', async () => {
    let calls = 0;
    const client: OpenAiClient = {
      chat: {
        completions: {
          // Like the SDK: the request ends when its signal aborts.
          create: (_body: Record<string, unknown>, options?: OpenAiRequestOptions) => {
            calls++;
            return new Promise((_resolve, reject) => {
              const signal = options?.signal;
              if (signal?.aborted) return reject(signal.reason);
              signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
            });
          },
        },
      },
    };
    const llm = new LlmRouter({
      adapters: { openai: new OpenAiLlmAdapter({ client, model: 'm' }) },
      routing: { default: 'openai' },
      middleware: [createRetryMiddleware({ initialDelayMs: 0 })],
    });

    const controller = new AbortController();
    const pending = llm.chat({ userMessage: 'x', signal: controller.signal });
    controller.abort(new Error('the person stopped talking'));

    await expect(pending).rejects.toThrow('the person stopped talking');
    expect(calls).toBe(1);
  });
});

// ── streaming ────────────────────────────────────────────────────────────────

/** The SDK's stream, faked: `create` with `stream: true` resolves to an async iterable of these chunks, with a controller the adapter can abort. */
function fakeOpenAiStream(chunks: unknown[]): {
  client: OpenAiClient;
  sent: Array<Record<string, unknown>>;
  sentOptions: Array<OpenAiRequestOptions | undefined>;
  aborted: () => boolean;
  delivered: () => number;
} {
  const sent: Array<Record<string, unknown>> = [];
  const sentOptions: Array<OpenAiRequestOptions | undefined> = [];
  let aborted = false;
  let delivered = 0;
  const client: OpenAiClient = {
    chat: {
      completions: {
        create: async (body: Record<string, unknown>, options?: OpenAiRequestOptions) => {
          sent.push(structuredClone(body));
          sentOptions.push(options);
          const controller = new AbortController();
          controller.signal.addEventListener('abort', () => {
            aborted = true;
          });
          const stream = {
            controller,
            async *[Symbol.asyncIterator]() {
              for (const chunk of chunks) {
                if (controller.signal.aborted) return;
                delivered++;
                yield structuredClone(chunk);
              }
            },
          };
          return stream as never;
        },
      },
    },
  };
  return { client, sent, sentOptions, aborted: () => aborted, delivered: () => delivered };
}

async function collect(stream: AsyncIterable<LlmStreamEvent>): Promise<LlmStreamEvent[]> {
  const events: LlmStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const chunk = (delta: Record<string, unknown>, finish_reason: string | null = null) => ({
  id: 'r',
  model: 'qwen3:8b',
  choices: [{ index: 0, delta, finish_reason }],
});
const usageChunk = { id: 'r', model: 'qwen3:8b', choices: [], usage: { prompt_tokens: 40, completion_tokens: 8, total_tokens: 48 } };

describe('OpenAiLlmAdapter.chatStream', () => {
  it('yields the words as they come, then each tool call whole, then the result chat would give', async () => {
    const { client, sent } = fakeOpenAiStream([
      chunk({ role: 'assistant', content: 'The kitchen' }),
      chunk({ content: ' lights are off.' }),
      chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'home_setSpaceLights', arguments: '' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '{"spaceId":' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '"kitchen","on":false}' } }] }),
      chunk({ tool_calls: [{ index: 1, id: 'call_2', type: 'function', function: { name: 'home_setSpaceLights', arguments: '{"spaceId":"hall","on":false}' } }] }),
      chunk({}, 'tool_calls'),
      usageChunk,
    ]);
    const adapter = new OpenAiLlmAdapter({ id: 'ollama', client, model: 'qwen3:8b' });

    const events = await collect(adapter.chatStream({ system: 'You are the house.', userMessage: 'kitchen and hall lights off', tools: [lights] }));

    expect(events.map((e) => e.type)).toEqual(['text', 'text', 'tool_call', 'tool_call', 'result']);
    expect(events[0]).toEqual({ type: 'text', text: 'The kitchen' });
    expect(events[2]).toEqual({ type: 'tool_call', toolCall: { id: 'call_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } } });
    expect(events[3]).toEqual({ type: 'tool_call', toolCall: { id: 'call_2', name: 'home_setSpaceLights', input: { spaceId: 'hall', on: false } } });
    const { result } = events[4] as { result: LlmChatResult };
    expect(result).toMatchObject({
      text: 'The kitchen lights are off.',
      stopReason: 'tool_use',
      providerStopReason: 'tool_calls',
      model: 'qwen3:8b',
      adapter: 'ollama',
      inputTokens: 40,
      outputTokens: 8,
      contentBlocks: [
        { type: 'text', text: 'The kitchen lights are off.' },
        { type: 'tool_use', id: 'call_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
        { type: 'tool_use', id: 'call_2', name: 'home_setSpaceLights', input: { spaceId: 'hall', on: false } },
      ],
    });
    expect(sent[0]).toMatchObject({ stream: true, stream_options: { include_usage: true }, model: 'qwen3:8b', tools: [{ type: 'function' }] });
  });

  it('assembles the same result chat gives for the same reply', async () => {
    const whole = fakeOpenAi(textReply('Done.'));
    const streamed = fakeOpenAiStream([chunk({ role: 'assistant', content: 'Do' }), chunk({ content: 'ne.' }, 'stop'), usageChunk]);
    const viaChat = await new OpenAiLlmAdapter({ client: whole.client, model: 'qwen3:8b' }).chat({ userMessage: 'x' });
    const events = await collect(new OpenAiLlmAdapter({ client: streamed.client, model: 'qwen3:8b' }).chatStream({ userMessage: 'x' }));
    const { result } = events.at(-1) as { result: LlmChatResult };
    const { latencyMs: _a, ...a } = viaChat;
    const { latencyMs: _b, ...b } = result;
    expect(b).toEqual(a);
  });

  it('leaves the usage request out for a server that rejects it', async () => {
    const { client, sent } = fakeOpenAiStream([chunk({ content: 'Hi' }, 'stop')]);
    await collect(new OpenAiLlmAdapter({ client, model: 'm', streamUsage: false }).chatStream({ userMessage: 'x' }));
    expect(sent[0]).toMatchObject({ stream: true });
    expect(sent[0]).not.toHaveProperty('stream_options');
  });

  it("hands the caller's abort signal to the SDK, and aborts the stream when the reader stops early", async () => {
    const { client, sentOptions, aborted, delivered } = fakeOpenAiStream([chunk({ content: 'one' }), chunk({ content: 'two' }), chunk({ content: 'three' }, 'stop')]);
    const signal = new AbortController().signal;
    for await (const event of new OpenAiLlmAdapter({ client, model: 'm' }).chatStream({ userMessage: 'x', signal })) {
      if (event.type === 'text') break;
    }
    expect(sentOptions[0]).toEqual({ signal });
    expect(aborted()).toBe(true);
    expect(delivered()).toBe(1);
  });
});
