import { describe, expect, it } from 'vitest';
import {
  createPromptCachingMiddleware,
  createRetryMiddleware,
  LlmRouter,
  type LlmChatOptions,
  type LlmChatResult,
  type LlmClient,
  type LlmMessage,
  type LlmStreamEvent,
  type LlmTool,
} from '@the-lattice-way/llm';
import {
  AnthropicLlmAdapter,
  type AnthropicChatExtensions,
  type AnthropicClient,
  type AnthropicRequestOptions,
} from './AnthropicLlmAdapter.js';

interface Sent {
  surface: 'messages' | 'beta';
  body: Record<string, unknown>;
  options?: AnthropicRequestOptions;
}

// The SDK, faked: each test queues the responses the model gives, and reads
// back the requests the adapter sent. `beta: false` fakes a client without
// the beta surface.
function fakeAnthropic(
  replies: unknown[],
  { beta = true }: { beta?: boolean } = {},
): { client: AnthropicClient; sent: Sent[] } {
  const sent: Sent[] = [];
  const api = (surface: Sent['surface']) => ({
    create: async (body: Record<string, unknown>, options?: AnthropicRequestOptions) => {
      sent.push({ surface, body: structuredClone(body), options });
      const reply = replies.shift();
      if (!reply) throw new Error('no reply queued');
      return reply as never;
    },
  });
  const client: AnthropicClient = { messages: api('messages'), ...(beta ? { beta: { messages: api('beta') } } : {}) };
  return { client, sent };
}

const reply = (stop_reason: string, content: unknown[], model = 'claude-opus-5') => ({
  id: 'msg',
  model,
  stop_reason,
  content,
  usage: { input_tokens: 10, output_tokens: 5 },
});

const lights: LlmTool = {
  name: 'home_setSpaceLights',
  description: 'Lights in a space',
  input_schema: { type: 'object', properties: { spaceId: { type: 'string' }, on: { type: 'boolean' } } },
};

/** The loop a caller runs (as lattice-core's AgentDispatcher does): echo the turn, answer every call. */
async function toolLoop(
  llm: LlmClient,
  text: string,
  options: Partial<LlmChatOptions> = {},
): Promise<{ results: LlmChatResult[]; messages: LlmMessage[] }> {
  const messages: LlmMessage[] = [{ role: 'user', content: text }];
  const results: LlmChatResult[] = [];
  for (let step = 0; step < 4; step++) {
    const result = await llm.chat({ system: 'You are the house.', messages, tools: [lights], ...options });
    results.push(result);
    messages.push({ role: 'assistant', content: result.contentBlocks });
    if (result.stopReason === 'pause_turn') continue;
    if (!result.toolCalls?.length) return { results, messages };
    messages.push({
      role: 'user',
      content: result.toolCalls.map((call) => ({ type: 'tool_result', tool_use_id: call.id, content: '{"ok":true}' })),
    });
  }
  throw new Error('the loop never finished');
}

describe('AnthropicLlmAdapter', () => {
  const thinking = { type: 'thinking', thinking: '', signature: 'sig-1' };
  const toolUse = { type: 'tool_use', id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } };

  it('runs a two-step tool loop through LlmRouter, echoing the turn exactly as it came', async () => {
    const firstTurn = [thinking, { type: 'text', text: 'Turning them off.' }, toolUse, { ...toolUse, id: 'tu_2' }];
    const { client, sent } = fakeAnthropic([
      reply('tool_use', firstTurn),
      reply('end_turn', [{ type: 'text', text: 'Both are off.' }]),
    ]);
    const adapter = new AnthropicLlmAdapter({ client });
    const llm = new LlmRouter({ adapters: { anthropic: adapter }, routing: { default: 'anthropic' } });

    const { results } = await toolLoop(llm, 'kitchen lights off', { tier: 'reasoning' });

    expect(results[0]).toMatchObject({
      stopReason: 'tool_use',
      text: 'Turning them off.',
      toolCalls: [
        { id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
        { id: 'tu_2', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
      ],
    });
    expect(results[1]).toMatchObject({ text: 'Both are off.', stopReason: 'end_turn' });

    expect(sent[1]!.body.messages).toEqual([
      { role: 'user', content: 'kitchen lights off' },
      { role: 'assistant', content: firstTurn },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tu_1', content: '{"ok":true}' },
          { type: 'tool_result', tool_use_id: 'tu_2', content: '{"ok":true}' },
        ],
      },
    ]);
  });

  it('round-trips thinking, redacted thinking and unknown block types verbatim, signature included', async () => {
    const turn = [
      { type: 'thinking', thinking: 'The kitchen is space 3.', signature: 'sig-A' },
      { type: 'redacted_thinking', data: 'opaque-bytes' },
      { type: 'fallback', from: { model: 'claude-opus-5' }, to: { model: 'claude-opus-4-8' } },
      { type: 'text', text: 'Off.', citations: null },
      toolUse,
    ];
    const { client, sent } = fakeAnthropic([
      reply('tool_use', turn),
      reply('end_turn', [{ type: 'text', text: 'Done.' }]),
    ]);

    const { results } = await toolLoop(new AnthropicLlmAdapter({ client }), 'kitchen lights off');

    // The neutral view still reads naturally...
    expect(results[0]!.contentBlocks[0]).toMatchObject({ type: 'thinking', text: 'The kitchen is space 3.', signature: 'sig-A' });
    // ...but the wire gets the API's own blocks back, untouched.
    const echoed = (sent[1]!.body.messages as LlmMessage[])[1];
    expect(echoed).toEqual({ role: 'assistant', content: turn });
  });

  it('translates neutral blocks it did not produce: thinking text to `thinking`, non-object tool input to {}', async () => {
    const { client, sent } = fakeAnthropic([reply('end_turn', [{ type: 'text', text: 'ok' }])]);
    await new AnthropicLlmAdapter({ client }).chat({
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', text: 'stored before raw existed', signature: 'sig-old' },
            // Another provider's call whose arguments were not JSON.
            { type: 'tool_use', id: 'call_1', name: 'x', input: '{oops' },
          ],
        },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: 'bad arguments', is_error: true }] },
      ],
    });
    expect((sent[0]!.body.messages as LlmMessage[]).slice(1)).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'stored before raw existed', signature: 'sig-old' },
          { type: 'tool_use', id: 'call_1', name: 'x', input: {} },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: 'bad arguments', is_error: true }] },
    ]);
  });

  it('maps refusal, pause_turn and a full context window to stop reasons callers can branch on', async () => {
    const { client } = fakeAnthropic([
      { id: 'm', model: 'claude-opus-5', stop_reason: 'refusal', content: [] },
      reply('pause_turn', []),
      reply('model_context_window_exceeded', [{ type: 'text', text: 'partial' }]),
    ]);
    const adapter = new AnthropicLlmAdapter({ client });
    expect(await adapter.chat({ userMessage: 'x' })).toMatchObject({
      stopReason: 'refusal',
      providerStopReason: 'refusal',
      text: '',
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(await adapter.chat({ userMessage: 'x' })).toMatchObject({ stopReason: 'pause_turn' });
    expect(await adapter.chat({ userMessage: 'x' })).toMatchObject({
      stopReason: 'max_tokens',
      providerStopReason: 'model_context_window_exceeded',
    });
  });

  it('continues a paused turn by echoing it and calling again', async () => {
    const paused = [{ type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'x' } }];
    const { client, sent } = fakeAnthropic([
      reply('pause_turn', paused),
      reply('end_turn', [{ type: 'text', text: 'Found it.' }]),
    ]);
    const { results } = await toolLoop(new AnthropicLlmAdapter({ client }), 'look it up');
    expect(results.at(-1)!.text).toBe('Found it.');
    expect((sent[1]!.body.messages as LlmMessage[]).at(-1)).toEqual({ role: 'assistant', content: paused });
  });

  it("hands the caller's abort signal to the SDK beside any headers, on both surfaces, through LlmRouter", async () => {
    const { client, sent } = fakeAnthropic([reply('end_turn', []), reply('end_turn', []), reply('end_turn', [])]);
    const llm = new LlmRouter({
      adapters: { anthropic: new AnthropicLlmAdapter({ client }) },
      routing: { default: 'anthropic' },
      middleware: [createPromptCachingMiddleware(), createRetryMiddleware()],
    });
    const { signal } = new AbortController();
    const extraHeaders = { 'x-trace': 't' };

    await llm.chat({ userMessage: 'x', signal });
    await llm.chat({ userMessage: 'x', signal, adapterOptions: { extraHeaders } satisfies AnthropicChatExtensions });
    await llm.chat({
      userMessage: 'x',
      model: 'claude-opus-5',
      signal,
      adapterOptions: { refusalFallbacks: true, extraHeaders } satisfies AnthropicChatExtensions,
    });

    expect(sent.map((s) => [s.surface, s.options])).toEqual([
      ['messages', { signal }],
      ['messages', { headers: extraHeaders, signal }],
      ['beta', { headers: extraHeaders, signal }],
    ]);
    for (const s of sent) expect(s.options?.signal).toBe(signal);
  });

  describe('effort', () => {
    const effortOf = async (model: string, ext: AnthropicChatExtensions, extra: Partial<LlmChatOptions> = {}) => {
      const { client, sent } = fakeAnthropic([reply('end_turn', [])]);
      await new AnthropicLlmAdapter({ client }).chat({ userMessage: 'x', model, adapterOptions: ext, ...extra });
      return sent[0]!.body;
    };

    it.each(['claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7', 'claude-sonnet-5', 'claude-fable-5-1', 'claude-sonnet-4-6'])(
      'goes in output_config with adaptive thinking on %s, never as a thinking budget',
      async (model) => {
        const body = await effortOf(model, { effort: 'high' });
        expect(body).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'high' }, max_tokens: 16000 });
        expect(JSON.stringify(body)).not.toContain('budget_tokens');
      },
    );

    it('accepts the 0.4 names', async () => {
      expect(await effortOf('claude-sonnet-5', { effort: 'minimal' })).toMatchObject({ output_config: { effort: 'low' } });
      expect(await effortOf('claude-sonnet-5', { effort: 'moderate' })).toMatchObject({ output_config: { effort: 'medium' } });
    });

    it('keeps an explicit thinking config, and merges with native structured output', async () => {
      const { client, sent } = fakeAnthropic([reply('end_turn', [])]);
      await new AnthropicLlmAdapter({
        client,
        nativeStructuredOutput: { enabled: true, betaHeader: 'structured-outputs-2025-11-13' },
      }).chat({
        userMessage: 'x',
        jsonSchema: { name: 's', schema: { type: 'object' } },
        adapterOptions: { effort: 'low', thinking: { type: 'adaptive', display: 'summarized' } } satisfies AnthropicChatExtensions,
      });
      expect(sent[0]!.body).toMatchObject({
        thinking: { type: 'adaptive', display: 'summarized' },
        output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object' } } },
      });
    });

    it('becomes a thinking budget on models before 4.6, below max_tokens', async () => {
      expect(await effortOf('claude-haiku-4-5', { effort: 'high' })).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 8192 },
        max_tokens: 8192 + 4096,
      });
      expect(await effortOf('claude-haiku-4-5', { effort: 'high' }, { maxTokens: 3000 })).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 2999 },
        max_tokens: 3000,
      });
      // Too little room for the 1024-token minimum: no thinking at all.
      const tiny = await effortOf('claude-haiku-4-5', { effort: 'low' }, { maxTokens: 1000 });
      expect(tiny).not.toHaveProperty('thinking');
      // Bedrock-style ids are recognised too.
      expect(await effortOf('us.anthropic.claude-sonnet-4-5-20250929-v1:0', { effort: 'low' })).toMatchObject({
        thinking: { type: 'enabled', budget_tokens: 1024 },
      });
      const legacy = await effortOf('claude-haiku-4-5', { effort: 'max' });
      expect(legacy).not.toHaveProperty('output_config');
    });

    it('sends nothing when no effort is asked for', async () => {
      const body = await effortOf('claude-opus-5', {});
      expect(body).not.toHaveProperty('thinking');
      expect(body).not.toHaveProperty('output_config');
    });
  });

  it('sends temperature only to models that take it, and never while thinking', async () => {
    const { client, sent } = fakeAnthropic([reply('end_turn', []), reply('end_turn', []), reply('end_turn', [])]);
    const adapter = new AnthropicLlmAdapter({ client });
    await adapter.chat({ userMessage: 'x', model: 'claude-sonnet-5', temperature: 0 });
    await adapter.chat({ userMessage: 'x', model: 'claude-haiku-4-5', temperature: 0 });
    await adapter.chat({
      userMessage: 'x',
      model: 'claude-haiku-4-5',
      temperature: 0,
      adapterOptions: { effort: 'low' } satisfies AnthropicChatExtensions,
    });
    expect(sent[0]!.body).not.toHaveProperty('temperature');
    expect(sent[1]!.body).toMatchObject({ temperature: 0 });
    expect(sent[2]!.body).not.toHaveProperty('temperature');
  });

  it('defaults to current models, and to room for thinking on those that think by default', async () => {
    const { client, sent } = fakeAnthropic([reply('end_turn', []), reply('end_turn', []), reply('end_turn', [])]);
    const adapter = new AnthropicLlmAdapter({ client });
    await adapter.chat({ userMessage: 'x', tier: 'fast' });
    await adapter.chat({ userMessage: 'x', tier: 'balanced' });
    await adapter.chat({ userMessage: 'x', tier: 'reasoning' });
    expect(sent.map((s) => [s.body.model, s.body.max_tokens])).toEqual([
      ['claude-haiku-4-5', 4096],
      ['claude-sonnet-5', 16000],
      ['claude-opus-5', 16000],
    ]);
  });

  describe('refusal fallbacks', () => {
    it('are off unless asked for', async () => {
      const { client, sent } = fakeAnthropic([reply('end_turn', [])]);
      await new AnthropicLlmAdapter({ client }).chat({ userMessage: 'x', model: 'claude-opus-5' });
      expect(sent[0]!.surface).toBe('messages');
      expect(sent[0]!.body).not.toHaveProperty('fallbacks');
    });

    it('go through the beta surface on the models that take them, and only those', async () => {
      const { client, sent } = fakeAnthropic([reply('end_turn', []), reply('end_turn', []), reply('end_turn', [])]);
      const adapter = new AnthropicLlmAdapter({ client, refusalFallbacks: true });
      await adapter.chat({ userMessage: 'x', model: 'claude-opus-5' });
      await adapter.chat({ userMessage: 'x', model: 'claude-fable-5-1' });
      await adapter.chat({ userMessage: 'x', model: 'claude-haiku-4-5' });
      expect(sent[0]).toMatchObject({
        surface: 'beta',
        body: { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' },
        options: undefined,
      });
      expect(sent[1]).toMatchObject({ surface: 'beta', body: { fallbacks: 'default' } });
      expect(sent[2]!.surface).toBe('messages');
      expect(sent[2]!.body).not.toHaveProperty('fallbacks');
      expect(sent[2]!.body).not.toHaveProperty('betas');
    });

    it('can be switched per call, and merge with caller betas', async () => {
      const { client, sent } = fakeAnthropic([reply('end_turn', []), reply('end_turn', [])]);
      const adapter = new AnthropicLlmAdapter({ client });
      await adapter.chat({
        userMessage: 'x',
        model: 'claude-opus-5',
        adapterOptions: {
          refusalFallbacks: true,
          extraHeaders: { 'anthropic-beta': 'other-2026-01-01', 'x-trace': 't' },
        } satisfies AnthropicChatExtensions,
      });
      await new AnthropicLlmAdapter({ client, refusalFallbacks: true }).chat({
        userMessage: 'x',
        model: 'claude-opus-5',
        adapterOptions: { refusalFallbacks: false } satisfies AnthropicChatExtensions,
      });
      expect(sent[0]).toMatchObject({
        surface: 'beta',
        body: { betas: ['other-2026-01-01', 'server-side-fallback-2026-07-01'], fallbacks: 'default' },
        options: { headers: { 'x-trace': 't' } },
      });
      expect(sent[1]!.body).not.toHaveProperty('fallbacks');
    });

    it('use a header on clients without the beta surface, and take a custom model list', async () => {
      const { client, sent } = fakeAnthropic([reply('end_turn', [])], { beta: false });
      await new AnthropicLlmAdapter({ client, refusalFallbacks: { models: ['claude-opus-5-5'] } }).chat({
        userMessage: 'x',
        model: 'claude-opus-5-5',
      });
      expect(sent[0]).toMatchObject({
        surface: 'messages',
        body: { fallbacks: 'default' },
        options: { headers: { 'anthropic-beta': 'server-side-fallback-2026-07-01' } },
      });
    });

    it('surface the model that served the answer', async () => {
      const { client } = fakeAnthropic([
        reply(
          'end_turn',
          [
            { type: 'fallback', from: { model: 'claude-opus-5' }, to: { model: 'claude-opus-4-8' } },
            { type: 'text', text: 'Here you go.' },
          ],
          'claude-opus-4-8',
        ),
      ]);
      const result = await new AnthropicLlmAdapter({ client, refusalFallbacks: true }).chat({
        userMessage: 'x',
        model: 'claude-opus-5',
      });
      expect(result).toMatchObject({ model: 'claude-opus-4-8', text: 'Here you go.', stopReason: 'end_turn' });
    });
  });
});

// ── streaming ────────────────────────────────────────────────────────────────

/** The SDK's stream, faked: `create` with `stream: true` resolves to an async iterable of these events, with a controller the adapter can abort. */
function fakeAnthropicStream(
  events: unknown[],
  { beta = true }: { beta?: boolean } = {},
): { client: AnthropicClient; sent: Sent[]; aborted: () => boolean; delivered: () => number } {
  const sent: Sent[] = [];
  let aborted = false;
  let delivered = 0;
  const api = (surface: Sent['surface']) => ({
    create: async (body: Record<string, unknown>, options?: AnthropicRequestOptions) => {
      sent.push({ surface, body: structuredClone(body), options });
      const controller = new AbortController();
      controller.signal.addEventListener('abort', () => {
        aborted = true;
      });
      const stream = {
        controller,
        async *[Symbol.asyncIterator]() {
          for (const event of events) {
            if (controller.signal.aborted) return;
            delivered++;
            yield structuredClone(event);
          }
        },
      };
      return stream as never;
    },
  });
  const client: AnthropicClient = { messages: api('messages'), ...(beta ? { beta: { messages: api('beta') } } : {}) };
  return { client, sent, aborted: () => aborted, delivered: () => delivered };
}

async function collect(stream: AsyncIterable<LlmStreamEvent>): Promise<LlmStreamEvent[]> {
  const out: LlmStreamEvent[] = [];
  for await (const event of stream) out.push(event);
  return out;
}

/** A thinking block, a sentence and a tool call, as the API streams them. */
const streamedTurn = [
  { type: 'message_start', message: { id: 'msg', model: 'claude-opus-5', usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 4, cache_creation_input_tokens: 0 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Lights.' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig-1' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Turning' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: ' them off.' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'tu_1', name: 'home_setSpaceLights', input: {} } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"spaceId":"kit' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: 'chen","on":false}' } },
  { type: 'content_block_stop', index: 2 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 5, input_tokens: null, cache_read_input_tokens: null } },
  { type: 'message_stop' },
];

describe('AnthropicLlmAdapter.chatStream', () => {
  it('yields text as it comes, a tool call when its block closes, then the result — thinking and signature assembled', async () => {
    const { client, sent } = fakeAnthropicStream(streamedTurn);
    const events = await collect(new AnthropicLlmAdapter({ client }).chatStream({ system: 'You are the house.', userMessage: 'kitchen lights off', tools: [lights] }));

    expect(events.map((e) => e.type)).toEqual(['text', 'text', 'tool_call', 'result']);
    expect(events[0]).toEqual({ type: 'text', text: 'Turning' });
    expect(events[2]).toEqual({ type: 'tool_call', toolCall: { id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } } });
    const { result } = events[3] as { result: LlmChatResult };
    expect(result).toMatchObject({
      text: 'Turning them off.',
      stopReason: 'tool_use',
      model: 'claude-opus-5',
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 4,
      toolCalls: [{ id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } }],
    });
    // Each block in the API's own form, ready to replay.
    expect(result.contentBlocks.map((b) => b.raw)).toEqual([
      { type: 'thinking', thinking: 'Lights.', signature: 'sig-1' },
      { type: 'text', text: 'Turning them off.' },
      { type: 'tool_use', id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
    ]);
    expect(sent[0]).toMatchObject({ surface: 'messages', body: { stream: true, model: 'claude-sonnet-5' } });
  });

  it('assembles the same result chat gives for the same turn', async () => {
    const turn = [
      { type: 'thinking', thinking: 'Lights.', signature: 'sig-1' },
      { type: 'text', text: 'Turning them off.' },
      { type: 'tool_use', id: 'tu_1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
    ];
    const whole = fakeAnthropic([{ id: 'msg', model: 'claude-opus-5', stop_reason: 'tool_use', content: turn, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 4, cache_creation_input_tokens: 0 } }]);
    const streamed = fakeAnthropicStream(streamedTurn);
    const viaChat = await new AnthropicLlmAdapter({ client: whole.client }).chat({ userMessage: 'x', tools: [lights] });
    const events = await collect(new AnthropicLlmAdapter({ client: streamed.client }).chatStream({ userMessage: 'x', tools: [lights] }));
    const { result } = events.at(-1) as { result: LlmChatResult };
    const { latencyMs: _a, ...a } = viaChat;
    const { latencyMs: _b, ...b } = result;
    expect(b).toEqual(a);
  });

  it('streams through the beta surface when a beta is needed, and plainly otherwise', async () => {
    const withBeta = fakeAnthropicStream(streamedTurn);
    await collect(new AnthropicLlmAdapter({ client: withBeta.client, refusalFallbacks: true }).chatStream({ userMessage: 'x', model: 'claude-opus-5' }));
    expect(withBeta.sent[0]).toMatchObject({ surface: 'beta', body: { stream: true, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } });

    const noBeta = fakeAnthropicStream(streamedTurn, { beta: false });
    await collect(new AnthropicLlmAdapter({ client: noBeta.client, refusalFallbacks: true }).chatStream({ userMessage: 'x', model: 'claude-opus-5' }));
    expect(noBeta.sent[0]).toMatchObject({ surface: 'messages', options: { headers: { 'anthropic-beta': 'server-side-fallback-2026-07-01' } } });
  });

  it("hands the caller's abort signal to the SDK, and aborts the stream when the reader stops early", async () => {
    const { client, sent, aborted, delivered } = fakeAnthropicStream(streamedTurn);
    const signal = new AbortController().signal;
    for await (const event of new AnthropicLlmAdapter({ client }).chatStream({ userMessage: 'x', signal })) {
      if (event.type === 'text') break;
    }
    expect(sent[0]!.options).toEqual({ signal });
    expect(aborted()).toBe(true);
    // Everything up to the first word, and nothing after it.
    expect(delivered()).toBe(7);
  });
});
