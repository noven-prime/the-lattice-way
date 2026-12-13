import OpenAI from 'openai';
import { describe, expectTypeOf, it } from 'vitest';
import { OpenAiLlmAdapter, type OpenAiClient } from './OpenAiLlmAdapter.js';

// Type-level only: `vitest run --typecheck` compiles this file and nothing
// here runs. Checked against the `openai` in devDependencies.
describe('the real openai client', () => {
  it('is an OpenAiClient, without a cast', () => {
    expectTypeOf<OpenAI>().toMatchTypeOf<OpenAiClient>();

    new OpenAiLlmAdapter({ client: new OpenAI(), model: 'gpt-5' });
    new OpenAiLlmAdapter({
      id: 'ollama',
      client: new OpenAI({ baseURL: 'http://localhost:11434/v1', apiKey: 'ollama' }),
      model: 'qwen3:8b',
    });
  });

  it('still rejects a client whose create returns something else', () => {
    const notAClient = { chat: { completions: { create: async () => 'text' } } };
    expectTypeOf(notAClient).not.toMatchTypeOf<OpenAiClient>();
    // @ts-expect-error: a create that doesn't resolve to a chat completion
    new OpenAiLlmAdapter({ client: notAClient });
  });
});
