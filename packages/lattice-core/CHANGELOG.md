# Changelog — @the-lattice-way/core

## 0.1.0

First public release on npm. Versions before this were internal releases under the old `@noven-prime/lattice-*` names (up to 0.4.9); the version numbers start over here.

### Changed

- All packages moved to the `@the-lattice-way` npm scope and dropped the `lattice-` prefix: `@noven-prime/lattice-core` is now `@the-lattice-way/core`, `@noven-prime/lattice-react` is now `@the-lattice-way/react`, and so on. Update imports and dependencies to the new names.

### Added

- `ConfigAdmin`: one layer for reading and writing configuration overrides by scope (global, tenant, user), with audit entries for every change. The CLI, the admin UI hooks and the `capabilities.*` service actions now use it.
- `zodToJsonSchema` and `paramsSchemaToJsonSchema`, shared by the MCP and AI service adapters.
- `InMemoryPersistenceProvider` now keeps an audit log and honours the `listConfigs` cursor.

### Fixed

- `capabilities.list` and `capabilities.get` report the real enabled state instead of always `true`, and `capabilities.setEnabled` is recorded in the audit log.
- `audit.getLog` reads the persistence audit log shape. It accepts `category`, `action`, `entityType` and `entityId` filters (`actionId` is kept as an alias) and returns `cursor` and `hasMore`.
- The Hono adapter returns the status code that matches an action's error (for example 400 for invalid parameters, 403 when a middleware denies the call, 404 when something isn't found) instead of 500 for every failure.
- The MCP and AI adapters describe optional, defaulted and nullable parameters with their real type, so an optional boolean is no longer shown as a string.

## 0.3.0

Additive release. No breaking changes. Existing 0.2.x capabilities continue to work unmodified.

### New framework primitives

- **Locks** (`registry.locks`, `this.locks`) — pluggable distributed/in-process locks. `InMemoryLockHandler` (default), `PrismaLockHandler`, `RedisLockHandler` (via `@the-lattice-way/locks-redis`).
- **LLM router** (`registry.llm`, `this.llm`) — provider-agnostic router + middleware pipeline in new package `@the-lattice-way/llm`. Reference adapters: `@the-lattice-way/llm-anthropic`, `@the-lattice-way/llm-openai`, `@the-lattice-way/llm-bedrock`.
- **Gates** (`registry.gates` / `runtime.gates`) — pre-action validation pipeline. Attach gate IDs to actions via `.gates([...])`; Hono, MCP, and CLI adapters evaluate gates before `execute`.
- **Connections** (`registry.connections`, `this.connections`) — user-owned external credentials with AES-256-GCM encryption at rest.
- **Schedules** (`registry.schedules`) — `schedules` field on `LatticeCapabilityDefinition`. `ScheduleRunner` fan-out, `NodeCronScheduleDriver` and `NoopScheduleDriver` shipped; BullMQ/Temporal drivers ship separately.
- **Subscriptions** (`registry.subscriptions`, `this.subscriptions`) — external-condition pub/sub in new package `@the-lattice-way/subscriptions`. Polling engine with `once`/`edge`/`level`/`interval`/`throttled` delivery modes.
- **Agent Dispatcher** (`AgentDispatcher` class) — composable helper for LLM tool-use loops with bounded rounds and lock-based mutual exclusion per entity.
- **Test registry** — new package `@the-lattice-way/testing` with `createTestRegistry`, `StubLlmAdapter`, in-memory defaults.

### New Prisma models (in your app's Prisma schema)

- `lattice_lock`
- `lattice_llm_call`
- `lattice_connection`
- `lattice_schedule_state`
- `lattice_subscription`

### New persistence-package handlers

`@the-lattice-way/persistence-local`, `-azure-sql`, `-azure-storage` each gain lock / LLM audit / connection / schedule-state / subscription storage variants.

### Internal refactors

- `LatticeService.subscriptions` (private `Unsubscribe[]`) renamed to `eventUnsubscribes` to free the `subscriptions` identifier for the new SubscriptionBus getter.
- `ScopeManager` gains `getInstancesByType` and `streamInstancesByType`.
- `LatticeRuntime` gains `gates: GateRegistry`.
- `ActionDefinition` gains optional `gates?: string[]`.
- `LatticeCapabilityDefinition` gains optional `schedules?: ScheduleDefinition[]`.

### Migration

See [`docs/lattice-migrate-0_2-to-0_3.md`](../../docs/lattice-migrate-0_2-to-0_3.md).
