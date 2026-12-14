# Changelog — @the-lattice-way/core

## 0.1.0

Initial release. All 20 `@the-lattice-way/*` packages are published to npm together at this version.

### Core

- Headless capability framework: `LatticeRegistry`, `LatticeRuntime`, typed actions (`action()`, `defineActions()`, Zod-first `defineAction`), hierarchical scopes, default-deny access control with composable ABAC conditions and deny-aware roles, an event bus, pages, and a middleware pipeline.
- `ConfigAdmin`: one layer for reading and writing configuration overrides by scope (global, tenant, user), with audit entries for every change. The CLI, the admin UI hooks and the `capabilities.*` service actions use it.
- `zodToJsonSchema` and `paramsSchemaToJsonSchema`, shared by the MCP and AI service adapters.
- `InMemoryPersistenceProvider` with an audit log and cursor-based `listConfigs`.
- Built-in service actions, including `capabilities.list`, `capabilities.get`, `capabilities.setEnabled` and `audit.getLog` (filters by `category`, `action`, `entityType` and `entityId`; returns `cursor` and `hasMore`).
- Runs in Node, browsers and edge runtimes (connection credentials are encrypted with the Web Crypto API).

### Framework primitives

- **Locks** (`registry.locks`, `this.locks`) — pluggable distributed/in-process locks. `InMemoryLockHandler` (default), `PrismaLockHandler`, `RedisLockHandler` (via `@the-lattice-way/locks-redis`).
- **LLM router** (`registry.llm`, `this.llm`) — provider-agnostic router + middleware pipeline in `@the-lattice-way/llm`, with streaming via `chatStream`. Reference adapters: `@the-lattice-way/llm-anthropic`, `@the-lattice-way/llm-openai`, `@the-lattice-way/llm-bedrock`.
- **Gates** (`registry.gates` / `runtime.gates`) — pre-action validation pipeline. Attach gate IDs to actions via `.gates([...])`; Hono, MCP, and CLI adapters evaluate gates before `execute`.
- **Connections** (`registry.connections`, `this.connections`) — user-owned external credentials with AES-256-GCM encryption at rest.
- **Schedules** (`registry.schedules`) — `schedules` field on `LatticeCapabilityDefinition`. `ScheduleRunner` fan-out, with `NodeCronScheduleDriver` and `NoopScheduleDriver`.
- **Subscriptions** (`registry.subscriptions`, `this.subscriptions`) — external-condition pub/sub in `@the-lattice-way/subscriptions`. Polling engine with `once`/`edge`/`level`/`interval`/`throttled` delivery modes.
- **Agent Dispatcher** (`AgentDispatcher` class) — composable helper for LLM tool-use loops with bounded rounds and lock-based mutual exclusion per entity.
- **Test registry** — `@the-lattice-way/testing` with `createTestRegistry`, `StubLlmAdapter`, and in-memory defaults.

See [`docs/lattice-primitives.md`](../../docs/lattice-primitives.md) for examples.

### Surfaces

- Service adapters for one app per surface: `@the-lattice-way/service-hono-adapter` (HTTP, with status codes that match each action's error), `-cli-adapter`, `-mcp-adapter` and `-ai-adapter`.
- `@the-lattice-way/service-composer` composes multiple Lattice apps into one CLI / AI / MCP / HTTP surface, each mounted under its own namespace.
- `@the-lattice-way/react` hooks and providers, and `@the-lattice-way/client` (`RemoteLatticeRuntime`) for driving a server-side runtime from the browser.
- `@the-lattice-way/cli` for configuration management (`lattice config`, `lattice capability`) and registry primitives (`lattice registry`).

### Prisma models (in your app's Prisma schema)

- `lattice_lock`
- `lattice_llm_call`
- `lattice_connection`
- `lattice_schedule_state`
- `lattice_subscription`

`@the-lattice-way/persistence-local`, `-azure-sql` and `-azure-storage` each provide lock / LLM audit / connection / schedule-state / subscription storage variants.
