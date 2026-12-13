import Anthropic from '@anthropic-ai/sdk';
import { describe, expectTypeOf, it } from 'vitest';
import { AnthropicLlmAdapter, type AnthropicClient } from './AnthropicLlmAdapter.js';

// Type-level only: `vitest run --typecheck` compiles this file and nothing
// here runs. Checked against the `@anthropic-ai/sdk` in devDependencies.
describe('the real @anthropic-ai/sdk client', () => {
  it('is an AnthropicClient, beta surface included, without a cast', () => {
    expectTypeOf<Anthropic>().toMatchTypeOf<AnthropicClient>();
    expectTypeOf<Anthropic['beta']>().toMatchTypeOf<NonNullable<AnthropicClient['beta']>>();

    new AnthropicLlmAdapter({ client: new Anthropic() });
    new AnthropicLlmAdapter({ client: new Anthropic({ maxRetries: 0 }), refusalFallbacks: true });
  });

  it('still rejects a client whose create returns something else', () => {
    const notAClient = { messages: { create: async () => 'text' } };
    expectTypeOf(notAClient).not.toMatchTypeOf<AnthropicClient>();
    // @ts-expect-error: a create that doesn't resolve to a message
    new AnthropicLlmAdapter({ client: notAClient });
  });
});
