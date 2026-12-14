# Lattice Framework Primitives

Lattice ships eight framework primitives alongside the core registry, actions, and middleware. Each is opt-in: a capability that doesn't use one pays nothing for it. All of them are registered on the registry and, where it makes sense, reachable via `this.X` inside `LatticeService` subclasses:

| Primitive        | Registry slot            | Service getter       | Notes                                                                   |
| ---------------- | ------------------------ | -------------------- | ----------------------------------------------------------------------- |
| Locks            | `registry.locks`         | `this.locks`         | Always present; defaults to `InMemoryLockHandler`                       |
| LLM router       | `registry.llm`           | `this.llm`           | Throws if not configured; lives in `@the-lattice-way/llm`           |
| Gates            | `registry.gates`         | — (adapter-invoked)  | Always present                                                          |
| Connections      | `registry.connections`   | `this.connections`   | Throws if not configured                                                |
| Schedules        | `registry.schedules`     | —                    | Throws if not configured                                                |
| Subscriptions    | `registry.subscriptions` | `this.subscriptions` | Throws if not configured; lives in `@the-lattice-way/subscriptions` |
| Agent Dispatcher | — (composition helper)   | —                    | Use `new AgentDispatcher({ llm, locks }, config)`                       |
| Test registry    | —                        | —                    | Package `@the-lattice-way/testing`                                  |

---

## Using each primitive

### Locks

No configuration required — `registry.locks` is always available.

```ts
await registry.locks.withLock('my-key', async () => {
  // exclusive work
}, { ttlSec: 60 });
```

For multi-worker production, install `@the-lattice-way/locks-redis` and pass `config.locks.handler = new RedisLockHandler(...)`.

### LLM

Install the LLM package + adapter:

```sh
pnpm add @the-lattice-way/llm @the-lattice-way/llm-anthropic @anthropic-ai/sdk
```

```ts
import Anthropic from '@anthropic-ai/sdk';
import { LlmRouter, createRetryMiddleware, createAuditPostMiddleware, NoopLlmAuditHandler } from '@the-lattice-way/llm';
import { AnthropicLlmAdapter } from '@the-lattice-way/llm-anthropic';

const anthropic = new AnthropicLlmAdapter({ client: new Anthropic() });
const llm = new LlmRouter({
  adapters: { anthropic },
  routing: { default: 'anthropic' },
  middleware: [createRetryMiddleware(), createAuditPostMiddleware({ handler: new NoopLlmAuditHandler() })],
});

const registry = new LatticeRegistry({ llm });
```

Inside a capability:

```ts
const res = await this.llm.chat({ tier: 'fast', system: 'You are helpful.', userMessage: '...' });
```

### Gates

Define a `Gate` class, register it, attach gate IDs to actions:

```ts
import type { Gate, GateContext } from '@the-lattice-way/core';
import { GateError } from '@the-lattice-way/core';

const killSwitchGate: Gate = {
  id: 'kill-switch:not-engaged',
  async evaluate(ctx: GateContext) {
    if (await killSwitchEngaged()) {
      throw new GateError('Kill switch active', this.id, 'KILL_SWITCH_ACTIVE');
    }
  },
};

runtime.gates.register(killSwitchGate);

action('placeOrder')
  .gates(['kill-switch:not-engaged'])
  .execute(async (params, ctx) => { /* ... */ });
```

The Hono, MCP, and CLI adapters automatically run gates before `execute`. `GateError` propagates as HTTP 422 from the Hono adapter.

### Connections

```ts
import { AesGcmCredentialEncryption, InMemoryConnectionStorage } from '@the-lattice-way/core';

const registry = new LatticeRegistry({
  connections: {
    storage: new InMemoryConnectionStorage(), // or PrismaConnectionStorage
    encryption: new AesGcmCredentialEncryption({ key: process.env.CONN_KEY }),
  },
});

const conn = await this.connections.create({
  userId: 'u-1',
  type: 'broker',
  providerId: 'alpaca',
  credentials: { apiKey: '...', apiSecret: '...' },
  isDefault: true,
});
```

### Schedules

Declare on the capability manifest:

```ts
const definition: LatticeCapabilityDefinition = {
  // ...
  schedules: [
    { id: 'daily-scan', cron: '0 6 * * 1-5', handler: 'runDailyScan', scope: 'user' },
  ],
};
```

Wire the runner:

```ts
import cron from 'node-cron';
import { NodeCronScheduleDriver, InMemoryScheduleStateHandler } from '@the-lattice-way/core';

const registry = new LatticeRegistry({
  schedules: {
    driver: new NodeCronScheduleDriver({ cron }),
    stateHandler: new InMemoryScheduleStateHandler(),
  },
});
```

### Subscriptions

```ts
import { SubscriptionBus, InMemorySubscriptionStorage } from '@the-lattice-way/subscriptions';

const bus = new SubscriptionBus({
  storage: new InMemorySubscriptionStorage(),
  sources: [myStockPriceSource],
  evaluators: [myPriceThresholdEvaluator],
});

const registry = new LatticeRegistry({ subscriptions: bus });
await bus.start();

const sub = await this.subscriptions.subscribe({
  subscriberId: 'agent-42',
  capabilityId: 'alerts',
  target: 'AAPL',
  condition: { type: 'price-threshold', op: 'gte', value: 200 },
  delivery: { mode: 'edge' },
  expiration: { type: 'never' },
});
```

### Agent Dispatcher

```ts
import { AgentDispatcher } from '@the-lattice-way/core';

const dispatcher = new AgentDispatcher(
  { llm: registry.llm!, locks: registry.locks },
  {
    async getEntity(id) { /* ... */ },
    isEligible() { return true; },
    getLockKey(id) { return `agent:${id}`; },
    async buildContext() { return {}; },
    async selectTools() { return { tools: myTools }; },
    buildSystemPrompt() { return 'You are an analyst.'; },
    buildUserMessage() { return 'What should we do?'; },
    async executeTool() { return {}; },
    async journal() {},
    getLlmConfig() { return { tier: 'balanced', maxTokens: 4096 }; },
  }
);

const result = await dispatcher.dispatch('entity-1', { type: 'watch' });
```

### Test registry

```ts
import { createTestRegistry } from '@the-lattice-way/testing';

const { registry, llmAdapter } = await createTestRegistry();
llmAdapter.queueResponse({ text: 'scripted reply' });
```

---

## Scope enumeration

`registry.getScopeInstances(type)` and `registry.streamScopeInstances(type)` list every registered scope of a given type. The implementation is in-memory, which suits most applications; enumeration at very large scale (millions of users) would need a DB-backed provider.

---

## Recommended patterns

- Prefer `this.locks.withLock(...)` over hand-rolled mutual exclusion.
- Prefer declaring schedules on the manifest over ad-hoc `setInterval` loops.
- Prefer the gate pipeline for cross-cutting pre-action checks (risk limits, kill-switches, tier enforcement) over inlining into every action.
- Prefer `registry.connections` for user-owned credentials — no more ad-hoc encryption per capability.

---

## Browsers and edge runtimes

`lattice-core` (and `lattice-client`) run in browsers and edge runtimes as well as Node:

- `AesGcmCredentialEncryption` uses the Web Crypto API (`globalThis.crypto.subtle`). Its `key` is a `Uint8Array` or a string; a Node `Buffer` is a `Uint8Array`, so it works as is. Ciphertext is `base64(iv | authTag | ciphertext)`.
- In a browser, `crypto.subtle` needs a secure context (HTTPS or `localhost`). On Node ≥ 22, `globalThis.crypto` is available by default.
- Core code guards its `process.env` reads with `typeof process !== 'undefined'`, so capability code doesn't depend on a Node global.
