# Lattice 0.2 → 0.3 Migration Guide

> **Historical:** this guide covers internal releases made before the first public npm release, `0.1.0`. Those versions were never on npm under the `@the-lattice-way` names, so new users can skip it.

> **Scope:** Additive release. Existing 0.2.x capabilities continue to work unmodified. Every new primitive is opt-in.

---

## What's new

Eight new framework primitives, all registered on the registry and accessible via `this.X` inside `LatticeService` subclasses:

| Primitive        | Registry slot            | Service getter       | Notes                                                                   |
| ---------------- | ------------------------ | -------------------- | ----------------------------------------------------------------------- |
| Locks            | `registry.locks`         | `this.locks`         | Always present; defaults to `InMemoryLockHandler`                       |
| LLM router       | `registry.llm`           | `this.llm`           | Throws if not configured; lives in `@the-lattice-way/llm`           |
| Gates            | `registry.gates`         | — (adapter-invoked)  | Always present                                                          |
| Connections      | `registry.connections`   | `this.connections`   | Throws if not configured                                                |
| Schedules        | `registry.schedules`     | —                    | Throws if not configured                                                |
| Subscriptions    | `registry.subscriptions` | `this.subscriptions` | Throws if not configured; lives in `@the-lattice-way/subscriptions` |
| Agent Dispatcher | — (composition helper)   | —                    | Use `new AgentDispatcher({ llm, locks }, config)`                       |
| Test registry    | —                        | —                    | New package `@the-lattice-way/testing`                              |

---

## Adopting each primitive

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

`registry.getScopeInstances(type)` and `registry.streamScopeInstances(type)` list every registered scope of a given type. The v0.3.0 implementation is in-memory — applications with millions of users should register a custom `ScopeInstanceProvider` in a future release.

---

## Recommended patterns (non-breaking)

- Prefer `this.locks.withLock(...)` over hand-rolled mutual exclusion.
- Prefer declaring schedules on the manifest over ad-hoc `setInterval` loops.
- Prefer the gate pipeline for cross-cutting pre-action checks (risk limits, kill-switches, tier enforcement) over inlining into every action.
- Prefer `registry.connections` for user-owned credentials — no more ad-hoc encryption per capability.

---

## Nothing deprecated

0.2.x patterns still work. Future releases may deprecate specific patterns once applications have migrated.
