import {
  BudgetExceededError,
  InMemoryLlmResponseCache,
  LlmAdapter,
  LlmRouter,
  createBudgetMiddleware,
  createCacheMiddleware,
  type BudgetScope,
  type CapabilityTier,
  type LlmAdapterCapabilities,
  type LlmChatOptions,
  type LlmChatResult,
  type LlmContentBlock,
  type LlmMessage,
  type LlmTool,
} from '@the-lattice-way/llm';
import type { Workspace } from './workspace.ts';

/**
 * A scripted stand-in for a real model, so the playground needs no API key.
 * It understands a few phrasings ("add …", "list", "complete …", "delete …")
 * and answers with the same tool calls a real model would make. Swap it for
 * the Anthropic, OpenAI or Bedrock adapter and nothing else changes.
 */
export class ScriptedModelAdapter extends LlmAdapter {
  readonly id = 'scripted';
  readonly displayName = 'Scripted demo model';
  readonly capabilities: LlmAdapterCapabilities = {
    supportsTools: true,
    supportsPromptCaching: false,
    supportsVision: false,
    supportsJsonMode: false,
    supportsStreaming: false,
    maxContextTokens: 8_000,
  };
  /** Counts real model calls, so the trace can show which turns the cache answered. */
  calls = 0;

  resolveModel(_tier: CapabilityTier, explicit?: string): string {
    return explicit ?? 'scripted-1';
  }

  async chat(options: LlmChatOptions): Promise<LlmChatResult> {
    this.calls++;
    const messages = options.messages ?? [];
    const tools = options.tools ?? [];
    const toolName = (suffix: string) =>
      tools.find((t) => t.name.endsWith(`_tasks_${suffix}`))?.name;
    const prompt = firstUserText(messages);
    const intent = parseIntent(prompt);
    const results = toolResults(messages);
    const last = results.at(-1);

    // Turn 1: pick the first tool.
    if (!last) {
      if (intent.kind === 'create')
        return toolUse(this.id, toolName('createTask'), { title: intent.title });
      if (intent.kind === 'list' || intent.kind === 'complete' || intent.kind === 'delete') {
        return toolUse(this.id, toolName('listTasks'), {});
      }
      return text(
        this.id,
        'I\'m a scripted demo model. Try "add buy milk", "list my tasks", "complete buy milk" or "delete buy milk".',
      );
    }

    if (last.isError) return text(this.id, `That didn't work: ${stringify(last.content)}`);
    const data = parse(last.content) as
      | { tasks?: Array<{ id: string; title: string; done: boolean }> }
      | undefined;

    // Turn 2 of complete/delete: find the task in the list, then act on it.
    if ((intent.kind === 'complete' || intent.kind === 'delete') && results.length === 1) {
      const match = data?.tasks?.find((t) =>
        t.title.toLowerCase().includes(intent.title.toLowerCase()),
      );
      if (!match) return text(this.id, `I couldn't find a task matching "${intent.title}".`);
      return toolUse(
        this.id,
        toolName(intent.kind === 'complete' ? 'completeTask' : 'deleteTask'),
        { id: match.id },
      );
    }

    // Last turn: summarise.
    if (intent.kind === 'unknown') return text(this.id, 'Done.');
    if (intent.kind === 'list') {
      const tasks = data?.tasks ?? [];
      if (!tasks.length) return text(this.id, 'You have no tasks yet.');
      return text(
        this.id,
        `You have ${tasks.length} task${tasks.length === 1 ? '' : 's'}:\n` +
          tasks.map((t) => `${t.done ? '✓' : '•'} ${t.title}`).join('\n'),
      );
    }
    if (intent.kind === 'create') return text(this.id, `Added "${intent.title}".`);
    if (intent.kind === 'complete') return text(this.id, `Marked "${intent.title}" as done.`);
    return text(this.id, `Deleted "${intent.title}".`);
  }
}

type Intent =
  | { kind: 'create' | 'complete' | 'delete'; title: string }
  | { kind: 'list' }
  | { kind: 'unknown' };

function parseIntent(prompt: string): Intent {
  const p = prompt.trim().replace(/[.!?]+$/, '');
  const unquote = (s: string) => s.replace(/^["'“]|["'”]$/g, '').trim();
  let m = p.match(/^(?:please\s+)?(?:add|create|new)\s+(?:a\s+)?(?:task\s*:?\s*)?(?:to\s+)?(.+)$/i);
  if (m) return { kind: 'create', title: unquote(m[1]) };
  m = p.match(
    /^(?:please\s+)?(?:complete|finish|check off|mark)\s+(?:the\s+)?(?:task\s+)?(.+?)(?:\s+as\s+(?:done|complete))?$/i,
  );
  if (m) return { kind: 'complete', title: unquote(m[1]) };
  m = p.match(/^(?:please\s+)?(?:delete|remove)\s+(?:the\s+)?(?:task\s+)?(.+)$/i);
  if (m) return { kind: 'delete', title: unquote(m[1]) };
  if (/\b(list|show|what|tasks)\b/i.test(p)) return { kind: 'list' };
  return { kind: 'unknown' };
}

function firstUserText(messages: LlmMessage[]): string {
  const first = messages.find((m) => m.role === 'user');
  if (!first) return '';
  if (typeof first.content === 'string') return first.content;
  return first.content.find((b) => b.type === 'text')?.text ?? '';
}

function toolResults(messages: LlmMessage[]) {
  return messages
    .flatMap((m) => (typeof m.content === 'string' ? [] : m.content))
    .filter((b) => b.type === 'tool_result')
    .map((b) => ({ content: b.content, isError: b.is_error === true }));
}

function parse(content: unknown): unknown {
  try {
    return typeof content === 'string' ? JSON.parse(content) : content;
  } catch {
    return undefined;
  }
}

function stringify(content: unknown): string {
  return typeof content === 'string' ? content : JSON.stringify(content);
}

function result(
  adapter: string,
  blocks: LlmContentBlock[],
  stopReason: LlmChatResult['stopReason'],
): LlmChatResult {
  const out = JSON.stringify(blocks);
  return {
    text: blocks
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join(''),
    contentBlocks: blocks,
    stopReason,
    model: 'scripted-1',
    adapter,
    inputTokens: 40,
    outputTokens: Math.ceil(out.length / 4),
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    toolCalls: blocks
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: b.id!, name: b.name!, input: b.input })),
    latencyMs: 1,
  };
}

function text(adapter: string, body: string): LlmChatResult {
  return result(adapter, [{ type: 'text', text: body }], 'end_turn');
}

function toolUse(adapter: string, name: string | undefined, input: unknown): LlmChatResult {
  if (!name) return text(adapter, "That tool isn't available to you.");
  return result(
    adapter,
    [{ type: 'tool_use', id: `call_${crypto.randomUUID().slice(0, 8)}`, name, input }],
    'tool_use',
  );
}

/** Each sandbox may spend this many (pretend) tokens a day; the budget middleware enforces it. */
export const DAILY_TOKEN_BUDGET = 6_000;

const spent = new Map<string, number>();
export function resetBudgets() {
  spent.clear();
}

const model = new ScriptedModelAdapter();

/**
 * One router for every sandbox. The cache middleware answers repeated turns
 * without calling the model; the budget middleware refuses a sandbox that has
 * used its daily tokens.
 */
const router = new LlmRouter({
  adapters: { scripted: model },
  routing: { default: 'scripted' },
  middleware: [
    createCacheMiddleware({ cache: new InMemoryLlmResponseCache(), ttlSec: 600 }),
    createBudgetMiddleware({
      handler: {
        check: async (scope: BudgetScope) =>
          (spent.get(scope.userId ?? '') ?? 0) < DAILY_TOKEN_BUDGET,
        record: async (scope: BudgetScope, tokens: number) => {
          const key = scope.userId ?? '';
          spent.set(key, (spent.get(key) ?? 0) + tokens);
        },
      },
    }),
  ],
});

export type TraceStep =
  | {
      kind: 'model';
      turn: number;
      cached: boolean;
      tokens: number;
      text?: string;
      toolCalls?: Array<{ name: string; input: unknown }>;
    }
  | { kind: 'tool'; name: string; input: unknown; success: boolean; output: unknown };

/** A standard tool loop: ask the model, run the tools it picks, feed the results back, repeat. */
export async function runAssistant(ws: Workspace, prompt: string) {
  const tools = ws.tools.toApiFormat('anthropic') as LlmTool[];
  const messages: LlmMessage[] = [{ role: 'user', content: prompt }];
  const trace: TraceStep[] = [];

  for (let turn = 1; turn <= 4; turn++) {
    const before = model.calls;
    let res: LlmChatResult;
    try {
      res = await router.chat({
        system: "You manage the user's task list with the tools provided.",
        messages,
        tools,
        userId: ws.id,
        scopeType: 'sandbox',
        scopeId: ws.id,
      });
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        return {
          reply: `This sandbox has used its ${DAILY_TOKEN_BUDGET.toLocaleString('en-US')} tokens for today. The budget middleware refused the call; it resets with the sandbox.`,
          trace,
          budget: budgetFor(ws.id),
        };
      }
      throw err;
    }

    const cached = model.calls === before;
    const calls = res.toolCalls ?? [];
    trace.push({
      kind: 'model',
      turn,
      cached,
      tokens: res.inputTokens + res.outputTokens,
      text: res.text || undefined,
      toolCalls: calls.length ? calls.map((c) => ({ name: c.name, input: c.input })) : undefined,
    });

    if (!calls.length) return { reply: res.text, trace, budget: budgetFor(ws.id) };

    messages.push({ role: 'assistant', content: res.contentBlocks });
    const results: LlmContentBlock[] = [];
    for (const call of calls) {
      const out = await ws.executeTool(call.name, (call.input ?? {}) as Record<string, unknown>);
      trace.push({
        kind: 'tool',
        name: call.name,
        input: call.input,
        success: out.success,
        output: out.success ? out.data : out.error,
      });
      results.push({
        type: 'tool_result',
        tool_use_id: call.id,
        content: JSON.stringify(out.success ? out.data : out.error),
        is_error: !out.success,
      });
    }
    messages.push({ role: 'user', content: results });
  }

  return { reply: 'Stopped after four turns.', trace, budget: budgetFor(ws.id) };
}

export function budgetFor(id: string) {
  return { used: spent.get(id) ?? 0, limit: DAILY_TOKEN_BUDGET };
}
