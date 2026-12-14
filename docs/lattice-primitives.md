# Lattice Framework Primitives

Lattice ships eight framework primitives alongside capabilities, actions and scopes. Each one is opt-in: register it on the registry and reach it through `this.X` inside `LatticeService` subclasses. This guide shows how to set each one up. For the type definitions see [lattice-spec.md](./lattice-spec.md); for how they fit into the runtime see [lattice-architecture.md](./lattice-architecture.md).

---

## Overview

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

## Setting up each primitive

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

`registry.getScopeInstances(type)` and `registry.streamScopeInstances(type)` list every registered scope of a given type. Enumeration is held in memory.

---

## Recommended patterns

- Prefer `this.locks.withLock(...)` over hand-rolled mutual exclusion.
- Prefer declaring schedules on the manifest over ad-hoc `setInterval` loops.
- Prefer the gate pipeline for cross-cutting pre-action checks (risk limits, kill-switches, tier enforcement) over inlining into every action.
- Prefer `registry.connections` for user-owned credentials instead of encrypting credentials separately in each capability.

---

## Runtime and access APIs

### Remote runtime and multi-app composition

| Package                             | What it is                                                                                                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@the-lattice-way/client`           | `RemoteLatticeRuntime`, an HTTP runtime client. Implements the `LatticeRuntimeLike` surface by proxying every call to a server-side `LatticeRuntime` over REST, so browser apps drive a remote runtime through the standard `lattice-react` hooks. |
| `@the-lattice-way/service-composer` | Composes multiple Lattice apps into a single CLI / AI / MCP / HTTP surface, each app mounted under its own namespace. Depends on `lattice-core` plus all four single-app service adapters.                                                       |

### Core APIs

- **Zod-first action authoring**: `defineAction`, `zodToParamsSchema`, and the `ZodActionConfig` type (exported from `@the-lattice-way/core` and its `headless` entry). Define an action straight from a Zod schema instead of hand-writing a params schema. The `action()` / `defineActions()` builders work alongside it.
- **`LatticeRuntimeLike`**: a structural interface describing the subset of `LatticeRuntime` that the React bindings and remote clients depend on (`initialize`, `registerCapability`, `setSurface`, `setExperience`, `subscribe`, `executeAction`, `getAvailableActions`, `getAIToolsForCurrentMount`). `LatticeRuntime` satisfies it structurally.
- **Access-control helpers**: `PERMISSION_LEVEL_HIERARCHY`, `hasPermissionLevel`, `matchesPermission`, `hasPermission`, `isPermitted`, plus the `PermissionLevel` type. Permission strings can carry an optional `:level` (`capabilityId:action:level`).
- **Composable ABAC conditions**: `AccessCondition` (recursive `and` / `or` / `not` + leaves), `AccessConditionLeaf`, `AccessConditionOperators`. A flat `AttributeCondition[]` array, evaluated as AND, is also accepted; the `AccessEngine` takes either form.
- **Deny-aware roles**: `LatticeRole` has an optional `deny?: string[]` (deny always wins over allow, including `*`), for "grant everything except X" roles. `PermissionGrants` and `LatticeRoleManager.resolveGrants()` resolve allow and deny separately. `resolvePermissions()` returns the allow list only and ignores `deny`, so use `resolveGrants()` when a role has `deny` entries.

### Anthropic adapter options

`@the-lattice-way/llm-anthropic` takes opt-in request extensions through `adapterOptions` (typed as `AnthropicChatExtensions`):

- Extended **thinking** (`thinking`) and an `effort` shorthand (`minimal` | `moderate` | `high`).
- **Web search** (`webSearch`) and **documents** (`documents`, PDF + citations) with `AnthropicSearchResult` content.
- **Prompt-cache TTL** control (`cacheTtl`: `standard` | `extended`).
- **Native structured output** (`AnthropicNativeStructuredOutputConfig`) and per-call `AnthropicRequestOptions`.

Plain `this.llm.chat(...)` calls need none of these.

### Adapter and React details

- The **Hono adapter** forwards the caller's resolved permission strings into `AccessContext.permissions`, reading them from `userContext.permissions` or `userContext.attributes.permissions` if your `extractUserContext` populates them. If you don't populate permissions, the list is empty.
- The **MCP adapter** exports `actionToMcpTool`, so the composer and custom servers build tool definitions through one mapping.
- **`lattice-react`**: `LatticeProvider`'s `runtime` prop takes a `LatticeRuntimeLike`, so you can pass a `RemoteLatticeRuntime` or a full `LatticeRuntime`.
- `ApiServiceAction<TParams, TResult>` defaults its generics to `any`, so heterogeneous arrays of concretely typed actions assign to the bare `ApiServiceAction[]` form.
- `ApiActionCategory` accepts arbitrary strings (`(string & {})`) for consumer-defined categories, while keeping autocomplete for the built-ins.
- `lattice-core`, `lattice-llm`, and `lattice-subscriptions` are marked `sideEffects: false` for tree-shaking.

---

## Portability (edge / browser)

`lattice-core` and `lattice-client` run in browsers and edge runtimes as well as Node:

- `AesGcmCredentialEncryption` uses the Web Crypto API (`globalThis.crypto.subtle`). The stored format is `base64(iv | authTag | ciphertext)`. The constructor `key` accepts `Uint8Array | string`; a Node `Buffer` is a `Uint8Array`.
- In a **browser**, `crypto.subtle` requires a *secure context* (HTTPS or `localhost`). On **Node ≥ 22** (this repo's minimum) `globalThis.crypto` is available by default.
- Core guards its `process.env` reads with `typeof process !== 'undefined'`, so capability code that calls `this.request(...)` doesn't assume a Node global.
