import { describe, expect, it } from 'vitest';
import { LlmAdapter } from './adapter-base.js';
import { LlmRouter } from './router.js';
import type { CapabilityTier, LlmAdapterCapabilities, LlmChatOptions, LlmChatResult, LlmStreamEvent } from './types.js';

/** An adapter that only knows `chat`: what every adapter written before 0.4.9 is. */
class ChatOnly extends LlmAdapter {
  readonly id = 'chat-only';
  readonly displayName = 'Chat only';
  readonly capabilities: LlmAdapterCapabilities = {
    supportsTools: true,
    supportsPromptCaching: false,
    supportsVision: false,
    supportsJsonMode: false,
    supportsStreaming: false,
    maxContextTokens: 8_000,
  };
  readonly calls: LlmChatOptions[] = [];

  resolveModel(_tier: CapabilityTier, explicit?: string): string {
    return explicit ?? 'm';
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    this.calls.push(options);
    return {
      text: 'The kitchen lights are off.',
      contentBlocks: [
        { type: 'text', text: 'The kitchen lights are off.' },
        { type: 'tool_use', id: 'c1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } },
      ],
      stopReason: 'tool_use',
      model: 'm',
      adapter: this.id,
      inputTokens: 1,
      outputTokens: 2,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      toolCalls: [{ id: 'c1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } }],
      latencyMs: 3,
    };
  }
}

async function collect(stream: AsyncIterable<LlmStreamEvent>): Promise<LlmStreamEvent[]> {
  const events: LlmStreamEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('chatStream on an adapter that only chats', () => {
  it('yields the words once, each tool call, then the very result chat gives', async () => {
    const adapter = new ChatOnly();
    const events = await collect(adapter.chatStream({ userMessage: 'kitchen lights off' }));
    expect(events.map((e) => e.type)).toEqual(['text', 'tool_call', 'result']);
    expect(events[0]).toEqual({ type: 'text', text: 'The kitchen lights are off.' });
    expect(events[1]).toEqual({ type: 'tool_call', toolCall: { id: 'c1', name: 'home_setSpaceLights', input: { spaceId: 'kitchen', on: false } } });
    const result = (events[2] as { result: LlmChatResult }).result;
    expect(result).toEqual(await adapter.chat({ userMessage: 'kitchen lights off' }));
  });

  it('is reached through the router, with the options as given, and without middleware', async () => {
    const adapter = new ChatOnly();
    let middlewareRan = false;
    const router = new LlmRouter({
      adapters: { 'chat-only': adapter },
      routing: { default: 'chat-only' },
      middleware: [
        {
          id: 'spy',
          apply: async (ctx, next) => {
            middlewareRan = true;
            return next(ctx.options);
          },
        },
      ],
    });
    const events = await collect(router.chatStream({ userMessage: 'hi', tier: 'fast' }));
    expect(events.at(-1)?.type).toBe('result');
    expect(adapter.calls[0]).toMatchObject({ userMessage: 'hi', tier: 'fast' });
    expect(middlewareRan).toBe(false);
    await router.chat({ userMessage: 'hi' });
    expect(middlewareRan).toBe(true);
  });
});
