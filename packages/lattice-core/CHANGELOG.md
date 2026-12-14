# Changelog — @the-lattice-way/core

## 0.1.0

First release of The Lattice Way. All 20 `@the-lattice-way/*` packages are published to npm together at 0.1.0.

### Framework

- **Capabilities, features and actions** with hierarchical scopes, permissions and ABAC conditions, deny-aware roles, and default-deny access.
- **Events and requests** between capabilities, pages, and structured capability docs (`defineDocs`, `buildAiSystemPrompt`).
- **`ConfigAdmin`**: one layer for reading and writing configuration overrides by scope (global, tenant, user), with audit entries for every change. The CLI and the `capabilities.*` service actions use it.
- **Zod-first action authoring** with `defineAction` and `zodToParamsSchema`, plus `zodToJsonSchema` and `paramsSchemaToJsonSchema`, shared by the MCP and AI service adapters.
- `InMemoryPersistenceProvider` keeps an audit log and supports cursor paging in `listConfigs`.

### Framework primitives

- **Locks** (`registry.locks`, `this.locks`): pluggable distributed or in-process locks. `InMemoryLockHandler` (default), `PrismaLockHandler`, `RedisLockHandler` (via `@the-lattice-way/locks-redis`).
- **LLM router** (`registry.llm`, `this.llm`): provider-agnostic router with a middleware pipeline and streaming (`chatStream`), in `@the-lattice-way/llm`. Adapters: `@the-lattice-way/llm-anthropic`, `@the-lattice-way/llm-openai`, `@the-lattice-way/llm-bedrock`.
- **Gates** (`registry.gates` / `runtime.gates`): pre-action validation pipeline. Attach gate IDs to actions with `.gates([...])`; the Hono, MCP and CLI adapters evaluate gates before `execute`.
- **Connections** (`registry.connections`, `this.connections`): user-owned external credentials with AES-256-GCM encryption at rest, using the Web Crypto API.
- **Schedules** (`registry.schedules`): a `schedules` field on `LatticeCapabilityDefinition`, a `ScheduleRunner`, and `NodeCronScheduleDriver` and `NoopScheduleDriver`.
- **Subscriptions** (`registry.subscriptions`, `this.subscriptions`): external-condition pub/sub in `@the-lattice-way/subscriptions`, with `once`/`edge`/`level`/`interval`/`throttled` delivery modes.
- **Agent Dispatcher** (`AgentDispatcher`): a helper for LLM tool-use loops with bounded rounds and per-entity locking.
- **Test registry** in `@the-lattice-way/testing`: `createTestRegistry`, `StubLlmAdapter` and in-memory defaults.

### Service surfaces

- Single-app adapters for CLI, AI tools, MCP and HTTP (Hono), and `@the-lattice-way/service-composer` to mount several apps under their own namespaces in one surface.
- `@the-lattice-way/client` (`RemoteLatticeRuntime`) to drive a server-side runtime from the browser through the `@the-lattice-way/react` hooks.
- The Hono adapter returns the status code that matches an action's error (for example 400 for invalid parameters, 403 when a middleware denies the call, 404 when something isn't found).
- The MCP and AI adapters describe optional, defaulted and nullable parameters with their real types.

### Persistence

- Prisma models for the primitives: `lattice_lock`, `lattice_llm_call`, `lattice_connection`, `lattice_schedule_state`, `lattice_subscription`.
- `@the-lattice-way/persistence-local`, `-azure-sql` and `-azure-storage` each include lock, LLM audit, connection, schedule-state and subscription storage.

See the [docs](../../docs/) for guides and the full reference.
