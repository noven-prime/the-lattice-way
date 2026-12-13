# Lattice Framework Architecture

Unified architectural reference for the Lattice headless capability framework.

> **Current release: v0.1.0** (all 20 published packages are versioned in lockstep). The v0.3.0 additions — eight framework primitives (Locks, LLM router, Gates, Connections, Schedules, Subscriptions, Agent Dispatcher, Test Registry) — expand the registry and service surface. See [lattice-spec.md](./lattice-spec.md#v030-additions-read-first) and [lattice-migrate-0_2-to-0_3.md](./lattice-migrate-0_2-to-0_3.md). The architecture below describes the v0.2.x foundation that still holds; later primitives are layered orthogonally on top.

> **Related Documentation**
>
> | Document                                                                   | Purpose                                  |
>
> | [lattice-framework.md](./lattice-framework.md)                             | Quick-reference introduction             |
>
> | [lattice-developer-guide.md](./lattice-developer-guide.md)                 | Practical implementation guide           |
>
> | [lattice-middleware.md](./lattice-middleware.md)                           | Persistence providers and API middleware |
>
> | [lattice-migrate-0_2-to-0_3.md](./lattice-migrate-0_2-to-0_3.md)           | v0.3.0 migration and primitives          |
>

---

## What is Lattice?

Lattice is a **headless capability framework** for distributed applications. It provides a structured pattern for building self-contained, reusable business capabilities that can be composed into applications and delivered to any surface — web UI, REST API, CLI, or AI tools — from a single codebase.

The framework implements the **viewer/action pattern**: business logic is defined once as typed, access-controlled _actions_, and _viewers_ (React components, HTTP endpoints, CLI commands, AI tools) invoke those actions through a unified interface. This means the same action definition can simultaneously power a button in a React app, a REST endpoint, and an AI tool — with consistent access control across all surfaces.

### Core Principles

| Principle                | Description                                                              |
| ------------------------ | ------------------------------------------------------------------------ |
| **Self-contained**       | Capabilities own their logic, UI, data, and events                       |
| **Registry-mediated**    | All access goes through the runtime for RBAC, scope, and feature control |
| **Scope-aware**          | Settings, features, and data cascade through hierarchical scopes         |
| **Graceful degradation** | Optional dependencies don't break functionality                          |
| **Dual output**          | Same codebase produces UI and headless packages                          |

> **Key insight:** Every action is potentially an AI tool, a REST endpoint, and a UI control — simultaneously.

---

## Architecture at a Glance

### Layered Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         CONSUMERS                               │
│  React UI    REST API    CLI    AI / MCP    Admin Dashboard     │
└──────┬──────────┬─────────┬────────┬──────────────┬────────────┘
       │          │         │        │              │
┌──────┴──────────┴─────────┴────────┴──────────────┴────────────┐
│                     SERVICE ADAPTERS                            │
│  lattice-react  hono-adapter  cli-adapter  ai-adapter  mcp-*   │
└──────────────────────────┬─────────────────────────────────────┘
                           │
┌──────────────────────────┴─────────────────────────────────────┐
│                      CORE RUNTIME (lattice-core)               │
│                                                                 │
│  LatticeRuntime ─── ActionRegistry ─── AccessEngine            │
│       │                                     │                   │
│  ConfigResolver ─── MountResolver ─── ScopeEngine              │
│       │                                     │                   │
│  EventBus ──── PageRegistry ──── ServiceRegistry               │
│       │              │                │                         │
│  MiddlewareChain     PageResolver     ServiceExecutor           │
│                                                                 │
│  v0.3.x primitives (additive, opt-in):                         │
│  GateRegistry │ LockManager │ ConnectionManager │              │
│  ScheduleRunner │ AgentDispatcher                              │
└──────────┬──────────────────────────┬──────────────┬───────────┘
           │                          │              │
  ┌────────┴────────┐       ┌─────────┴────────┐    │
  │ lattice-llm     │       │ lattice-         │    │
  │ (LlmRouter +    │       │ subscriptions    │    │
  │  middleware)    │       │ (SubscriptionBus)│    │
  │ + -anthropic /  │       │                  │    │
  │   -openai /     │       │                  │    │
  │   -bedrock      │       │                  │    │
  └─────────────────┘       └──────────────────┘    │
                                                     │
┌───────────────────────────────────────────────────┴───────────┐
│                    PERSISTENCE PROVIDERS                        │
│  persistence-local    persistence-azure-sql    persistence-     │
│  (dev/test)           (Prisma ORM)             azure-storage    │
│  + locks-redis (LockHandler backend)                           │
└────────────────────────────────────────────────────────────────┘
```

### Request Flow

```
User / AI Agent
      │
      ▼
┌──────────┐     ┌──────────────┐     ┌─────────────────┐
│ Adapter  │────>│ Service      │────>│ Middleware Chain │
│ (Hono /  │     │ Executor     │     │ Auth → Audit →  │
│  React / │     │              │     │ Validate → Rate │
│  AI)     │     │              │     │ Limit → Access  │
└──────────┘     └──────────────┘     └────────┬────────┘
                                               │
                                               ▼
                                      ┌─────────────────┐
                                      │ Action.execute() │
                                      │ (business logic) │
                                      └───────┬─┬───────┘
                                              │ │
                              ┌───────────────┘ └────────────────┐
                              ▼                                  ▼
                     ┌────────────────┐               ┌──────────────────┐
                     │ EventBus       │               │ Persistence      │
                     │ (emit events)  │               │ Provider         │
                     └────────────────┘               └──────────────────┘
```

---

## Package Ecosystem

Lattice is distributed as 20 packages organized into 7 layers, all currently at **v0.1.0**. `lattice-core` is the hub; `lattice-llm` and `lattice-subscriptions` are sibling-level foundation packages. Every other package depends on `lattice-core` (and in some cases `lattice-llm` or `lattice-subscriptions`).

### Package Catalog

| Category             | Package                           | npm Name                                         | Purpose                                                                                                        |
| -------------------- | --------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| **Foundation**       | lattice-core                      | `@the-lattice-way/core`                      | Core runtime, actions, config, events, access control, persistence interface, middleware, service layer, pages |
|                      | lattice-llm                       | `@the-lattice-way/llm`                       | Provider-agnostic LLM router, middleware pipeline, audit handlers                                              |
|                      | lattice-subscriptions             | `@the-lattice-way/subscriptions`             | External-condition pub/sub bus, storage, evaluator                                                             |
| **LLM Adapters**     | lattice-llm-anthropic             | `@the-lattice-way/llm-anthropic`             | Anthropic Claude adapter                                                                                       |
|                      | lattice-llm-openai                | `@the-lattice-way/llm-openai`                | OpenAI adapter                                                                                                 |
|                      | lattice-llm-bedrock               | `@the-lattice-way/llm-bedrock`               | AWS Bedrock adapter                                                                                            |
| **React**            | lattice-react                     | `@the-lattice-way/react`                     | LatticeProvider, useAction, useActionState, useAvailableActions, useAiTools hooks                              |
| **Persistence**      | lattice-persistence-local         | `@the-lattice-way/persistence-local`         | File-based storage for dev/test                                                                                |
|                      | lattice-persistence-azure-sql     | `@the-lattice-way/persistence-azure-sql`     | Azure SQL via Prisma ORM                                                                                       |
|                      | lattice-persistence-azure-storage | `@the-lattice-way/persistence-azure-storage` | Azure Blob + Table Storage                                                                                     |
| **Infrastructure**   | lattice-locks-redis               | `@the-lattice-way/locks-redis`               | Redis-backed lock handler for `LockManager`                                                                    |
|                      | lattice-mcp-client                | `@the-lattice-way/mcp-client`                | MCP client for consuming remote MCP servers                                                                    |
| **Service Adapters** | lattice-service-hono-adapter      | `@the-lattice-way/service-hono-adapter`      | REST API routes via Hono                                                                                       |
|                      | lattice-service-cli-adapter       | `@the-lattice-way/service-cli-adapter`       | CLI command generation                                                                                         |
|                      | lattice-service-ai-adapter        | `@the-lattice-way/service-ai-adapter`        | AI/MCP tool generation                                                                                         |
|                      | lattice-service-mcp-adapter       | `@the-lattice-way/service-mcp-adapter`       | MCP server adapter exposing actions as MCP tools                                                               |
|                      | lattice-service-composer          | `@the-lattice-way/service-composer`          | Composes multiple Lattice apps into one CLI / AI / MCP / HTTP surface, each under its own namespace            |
| **CLI Tool**         | lattice-cli                       | `@the-lattice-way/cli`                       | Standalone CLI binary (commander)                                                                              |
| **Testing**          | lattice-testing                   | `@the-lattice-way/testing`                   | `createTestRegistry`, `StubLlmAdapter`, in-memory handlers                                                     |

### Dependency Graph

```
   ┌───────────────────────┐     ┌───────────────────────┐
   │ lattice-subscriptions │     │ lattice-llm           │
   └───────────┬───────────┘     └───────────┬───────────┘
               │                             │
               └──────────────┬──────────────┘
                              ▼
                    ┌──────────────────┐
                    │  lattice-core    │  ← hub
                    └─────────┬────────┘
                              │ (every package below depends on core)
       ┌──────────────┬───────┼──────────────┬─────────────┐
       ▼              ▼       ▼              ▼             ▼
  ┌─────────┐   ┌──────────┐ ┌────────────────┐ ┌──────────┐ ┌──────────┐
  │ react   │   │ client   │ │ persistence-*  │ │ service- │ │ cli      │
  │         │   │          │ │                │ │ adapters │ │          │
  │         │   │          │ │                │ │ (hono/   │ │          │
  │         │   │          │ │                │ │ cli/ai/  │ │          │
  │         │   │          │ │                │ │ mcp)     │ │          │
  └─────────┘   └──────────┘ └────────────────┘ └──────────┘ └──────────┘

  ┌─────────────────┐   ┌──────────────┐   ┌───────────────┐   ┌────────────┐
  │ llm-anthropic   │   │ locks-redis  │   │ mcp-client    │   │ testing    │
  │ llm-openai      │   │              │   │               │   │ (depends   │
  │ llm-bedrock     │   │              │   │               │   │  on core + │
  │ (depend on llm) │   │              │   │               │   │  llm + subs│
  └─────────────────┘   └──────────────┘   └───────────────┘   └────────────┘

  ┌──────────────────────────────────────────────────────────────────────┐
  │ service-composer  (depends on core + the four service adapters)        │
  │   federates many apps into one CLI / AI / MCP / HTTP surface           │
  └──────────────────────────────────────────────────────────────────────┘
```

- `lattice-core` is the hub. `lattice-llm` and `lattice-subscriptions` are siblings (re-exported from core for convenience).
- `lattice-testing` depends on all three foundation packages and exposes `createTestRegistry()` + `StubLlmAdapter`.
- No circular dependencies exist.

---

## Core Concepts

### Viewer/Action Pattern

Actions are the atomic unit of business logic. Each action defines its parameters, result schema, access requirements, and AI configuration. Viewers (React, API, CLI, AI) invoke actions through the runtime without knowing implementation details.

```typescript
const userActions = defineActions({
  listUsers: action()
    .params({ tenantId: { type: 'string' } })
    .result({ users: { type: 'array', items: { type: 'object' } } })
    .access({ scope: 'tenant', conditions: { userAttr: { role: 'admin' } } })
    .ai({ enabled: true, readOnly: true, description: 'List all users in a tenant' })
    .execute(async (params, context) => {
      return { users: await db.users.findMany({ where: { tenantId: params.tenantId } }) };
    }),
});
```

The same action is consumed as:
- **React:** `const { execute, result } = useAction('listUsers')`
- **REST API:** `GET /api/lattice/users` (via Hono adapter)
- **AI tool:** Automatically exposed as MCP tool with schema

> Deep dive: [lattice-developer-guide.md](./lattice-developer-guide.md)

---

### Capability Model

Capabilities are self-contained vertical slices that own their logic, UI, data, and events. They compose into applications via the runtime registry.

```
Business Domain
  └── Application
        └── Functional Area (e.g., "Dashboard", "Settings")
              └── Capability (cross-cutting, reusable)
                    └── Feature (atomic, RBAC-controlled)
```

Each capability is defined via a manifest:

```typescript
const userManagementManifest: CapabilityManifest = {
  id: 'user-management',
  name: 'User Management',
  version: '1.0.0',
  features: [
    { id: 'list-users', name: 'List Users' },
    { id: 'manage-roles', name: 'Manage Roles' },
  ],
  actions: userManagementActions,
  events: {
    emits: [{ name: 'user:created' }, { name: 'user:deleted' }],
  },
};
```

Capabilities follow a standard directory structure:

```
capability-name/
├── types.ts            ← TypeScript type definitions
├── service.ts          ← Business logic service class
├── manifest.ts         ← Capability manifest + actions (canonical)
├── ui/
│   ├── components/     ← React components
│   └── hooks.ts        ← React hooks
└── index.ts            ← Public exports
```

> **Note:** The `core/` subdirectory pattern is deprecated. `types.ts` and `service.ts` now live at the capability root alongside `manifest.ts`.

> Deep dive: [lattice-developer-guide.md](./lattice-developer-guide.md)

---

### Surfaces, Experiences & Mount Points

**Surfaces** define _where_ the application runs. **Experiences** define _who_ is using it. A **mount point** is the intersection — determining which capabilities and actions are available.

| Concept     | Definition           | Examples                                                 |
| ----------- | -------------------- | -------------------------------------------------------- |
| Surface     | Runtime platform     | `web`, `api`, `cli`, `mobile`                            |
| Experience  | User context         | `system-admin`, `account-admin`, `tenant-user`, `viewer` |
| Mount Point | Surface + Experience | `web:admin`, `api:tenant-user`                           |

The `MountResolver` evaluates which capabilities are available at each mount point based on configuration and access control. It provides convenience methods: `isCapabilityMounted()`, `getFeatureOverrides()`, `isAiEnabled()`, and `getAvailableCapabilities()`.

> Deep dive: [lattice-target-framework.md](./lattice-target-framework.md)

---

### Access Control

Two-layer access control enforced at the action level:

**Layer 1 — Scope Hierarchy:** Hierarchical permission inheritance.

```
root > account > tenant > user
```

A user with `account` scope can access `tenant` and `user` scoped resources within that account.

**Layer 2 — ABAC Conditions:** Fine-grained attribute checks evaluated after scope passes.

```typescript
access: {
  scope: 'tenant',
  conditions: {
    and: [
      { userAttr: { role: 'admin' } },
      { tenantAttr: { plan: { operator: 'in', value: ['pro', 'enterprise'] } } },
    ],
  },
}
```

Both layers must pass. The `AccessEngine` runs scope check first (via `ScopeEngine`), then evaluates ABAC conditions.

> Deep dive: [lattice-developer-guide.md](./lattice-developer-guide.md)

---

### Configuration Hierarchy

Three layers of configuration, resolved by `ConfigResolver`:

```
Layer 1: File Defaults (lattice.config.ts)
  │  Checked into source control, deployed with application.
  │  Defines scopes, surfaces, experiences, capability bindings.
  ▼
Layer 2: Persisted Admin Config (PersistenceProvider)
  │  Runtime overrides via Admin UI or API.
  │  Scoped: global, tenant, user.
  ▼
Layer 3: Runtime Evaluation
     Scope hierarchy evaluation, ABAC condition checking,
     feature flag evaluation, mount resolution.
```

Later layers override earlier ones. Scoped config (tenant-level) overrides global config for that tenant.

> Deep dive: [lattice-target-framework.md](./lattice-target-framework.md)

---

### AI / MCP Integration

Every action can optionally become an AI tool. The `ActionAIConfig` controls behavior:

```typescript
ai: {
  enabled: true,           // Expose as AI tool
  readOnly: true,          // Safe for autonomous use
  requiresConfirmation: false,  // No user approval needed
  description: 'Lists all users in the tenant',
  hints: ['Use when the user asks about team members'],
}
```

- `lattice-service-ai-adapter` generates LLM tool definitions from the action registry (`toApiFormat` emits openai / anthropic / generic shapes)
- `lattice-service-mcp-adapter` serves those actions as a standalone MCP server (`tools/list` + `tools/call`)
- `useAiTools()` hook provides tools in React contexts
- System-level AI config controls global enable/disable and MCP server settings

> Deep dive: [lattice-ai-implementation-guide.md](./lattice-ai-implementation-guide.md)

---

### Event System

The `EventBus` provides inter-capability communication via publish/subscribe.

- **Naming convention:** `noun:verb` (e.g., `user:created`, `deployment:completed`)
- **Visibility:** `public` (cross-capability) or `private` (internal)
- **Emit:** `context.emit('user:created', { userId: '...' })`
- **Subscribe:** `eventBus.on('user:created', handler)`
- **Request/Response:** `eventBus.request('user:resolve', { userId: '...' })`

Events are declared in the capability manifest and carry identifier payloads (not full objects).

> Deep dive: [lattice-spec.md](./lattice-spec.md)

---

### Persistence

The `PersistenceProvider` interface defines a pluggable storage contract. All providers implement the same interface — application code works with any provider without changes.

| Provider      | Package                             | Use Case                  |
| ------------- | ----------------------------------- | ------------------------- |
| In-memory     | `lattice-core` (built-in)           | Unit tests                |
| Local file    | `lattice-persistence-local`         | Development               |
| Azure SQL     | `lattice-persistence-azure-sql`     | Production (Prisma ORM)   |
| Azure Storage | `lattice-persistence-azure-storage` | Serverless / cloud-native |

Key operations: `getConfig`, `setConfig`, `deleteConfig`, `listConfigs`, `subscribe` (change notifications), `getAuditLog` (all changes tracked).

> Deep dive: [lattice-middleware.md](./lattice-middleware.md)

---

### Pages

Pages are first-class constructs for composing capabilities into views. The `PageRegistry` stores page definitions; the `PageResolver` handles resolution.

```typescript
import { definePage, composition, capability } from '@the-lattice-way/core';

const dashboardPage = definePage({
  id: '@myorg/app/dashboard',
  name: 'Dashboard',
  version: '1.0.0',
  route: '/dashboard',
  composition: composition()
    .capability('@myorg/analytics', { viewer: 'overview', region: 'main', priority: 1 })
    .capability('@myorg/deployments', { viewer: 'recent', region: 'main', priority: 2 })
    .build(),
  variants: {
    admin: {
      description: 'Admin-specific layout',
      composition: {
        capabilities: [
          capability('@myorg/analytics').viewer('admin').region('main').build(),
        ],
      },
    },
  },
});
```

Pages support variants for A/B testing and progressive rollout via `PageRolloutRule`.

> Deep dive: [lattice-developer-guide.md](./lattice-developer-guide.md)

---

## Service Layer & Middleware

### Execution Pipeline

```
ServiceRegistry          Stores all ApiServiceAction definitions
       │
       ▼
ServiceExecutor          Validates params, orchestrates execution
       │
       ▼
MiddlewareChain          Cross-cutting concerns (ordered pipeline)
       │
       ▼
Action Handler           Business logic execution
```

### Built-in Middleware

| Middleware                 | Purpose                                            |
| -------------------------- | -------------------------------------------------- |
| `AuthMiddleware`           | Authentication (token validation, user extraction) |
| `AccessControlMiddleware`  | Authorization (scope + ABAC evaluation)            |
| `ValidationMiddleware`     | Request parameter validation against schemas       |
| `RateLimitMiddleware`      | Per-user / per-action rate limiting                |
| `AuditMiddleware`          | Audit log recording for all operations             |
| `CacheMiddleware`          | Response caching with TTL                          |
| `RequestLoggingMiddleware` | Structured request/response logging                |

### Service Adapter Integration

Each adapter translates between its surface protocol and the `ServiceExecutor`. Every single-app adapter factory takes a config object `{ registry, executor, runtime }` (plus optional per-surface options such as `getUserContext`, `filter`, `prefix`, `basePath`) describing **one** application's action registry:

| Adapter                        | Entry Point                                               | What It Creates                                                              |
| ------------------------------ | --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `lattice-service-cli-adapter`  | `createLatticeCli({ registry, executor, runtime })`       | CLI commands with argument parsing and formatters (`config:get` naming)      |
| `lattice-service-ai-adapter`   | `createLatticeTools({ registry, executor, runtime })`     | LLM tool definitions (tool name `<prefix>_<action>`; `toApiFormat('openai' \ | 'anthropic' \ | 'generic')`) |
| `lattice-service-mcp-adapter`  | `createLatticeMcpServer({ registry, executor, runtime })` | An MCP server exposing actions via `tools/list` + `tools/call`               |
| `lattice-service-hono-adapter` | `createLatticeRoutes({ registry, executor, runtime })`    | HTTP routes for all registered service actions under a `basePath`            |

### Composing Multiple Apps — Service Composer

The single-app adapters above expose **one** application per surface. To expose **several** Lattice applications through a single CLI, AI tool suite, MCP server, or HTTP API — each mounted under its own namespace — use `lattice-service-composer`. A single app is simply a suite of one; the single-app adapters are unchanged and remain the direct path.

Each suite factory takes `apps: LatticeMountedApp[]`, where:

```typescript
interface LatticeMountedApp {
  namespace: string;            // unique, identifier-safe mount name, e.g. "books"
  registry: ServiceRegistry;    // this app's action catalog
  executor: ServiceExecutor;    // this app's middleware chain + execution
  runtime: LatticeRuntime;      // this app's runtime (gates, config, persistence)
  getUserContext?: () => Promise<ServiceUserContext>;  // per-app, falls back to suite default
  filter?: (action: ApiServiceAction) => boolean;      // per-app action filter
}
```

Every app brings its **own** registry/executor/runtime — the composer never merges registries or assumes a shared backend; it federates the apps and keys the result by `namespace`.

| Factory                   | Surface | Namespacing                   |
| ------------------------- | ------- | ----------------------------- |
| `createLatticeCliSuite`   | CLI     | `namespace:command`           |
| `createLatticeToolSuite`  | AI      | tool name `namespace_action`  |
| `createLatticeMcpSuite`   | MCP     | tool name `namespace_action`  |
| `createLatticeRouteSuite` | HTTP    | `/<basePath>/<namespace>/...` |

The CLI, AI, and HTTP suites compose from per-app single-app adapter instances. The MCP suite uses **one** `Server` with a single dispatcher that routes each `tools/call` to the owning app, reusing the MCP adapter's exported `actionToMcpTool`. `lattice-service-composer` depends on `lattice-core` plus the four service adapters.

```typescript
import { createLatticeCliSuite } from '@the-lattice-way/service-composer';

const cli = createLatticeCliSuite({
  apps: [
    { namespace: 'books',   registry: booksReg,   executor: booksExec,   runtime: booksRt },
    { namespace: 'catalog', registry: catalogReg, executor: catalogExec, runtime: catalogRt },
  ],
});
// books:config:get, catalog:manifests:list, ...
```

### Built-in Service Action Categories

The `ServiceRegistry` ships with built-in actions organized by category:

| Category       | Actions                    | Purpose                  |
| -------------- | -------------------------- | ------------------------ |
| `config`       | get, set, delete, list     | Configuration CRUD       |
| `capabilities` | list, get, setEnabled      | Capability management    |
| `aiTools`      | list, setEnabled, getStats | AI tool management       |
| `surfaces`     | list, get                  | Surface introspection    |
| `experiences`  | list, get                  | Experience introspection |
| `variants`     | getActive, setActive       | A/B test variant control |
| `audit`        | getLog                     | Audit log queries        |
| `health`       | check, getStatus           | Runtime health checks    |

---

## Getting Started

Five steps from zero to a working Lattice application:

**1. Define configuration**

```typescript
import { defineLatticeConfig } from '@the-lattice-way/core';

const config = defineLatticeConfig({
  app: { name: 'my-app', version: '1.0.0' },
  scopes: { hierarchy: ['root', 'account', 'tenant', 'user'] },
  surfaces: [{ id: 'web', name: 'Web Application' }],
  experiences: [{ id: 'admin', name: 'Admin', defaultScope: 'account', defaultPermissions: ['admin:read', 'admin:write'] }],
});
```

**2. Define actions**

```typescript
import { defineActions, action } from '@the-lattice-way/core';

const myActions = defineActions({
  greet: action()
    .params({ name: { type: 'string' } })
    .result({ message: { type: 'string' } })
    .execute(async (params) => ({ message: `Hello, ${params.name}!` })),
});
```

**3. Create capability manifest**

```typescript
const myManifest: CapabilityManifest = {
  id: 'greeting',
  name: 'Greeting',
  version: '1.0.0',
  features: [{ id: 'greet', name: 'Greet Users' }],
  actions: myActions,
};
```

**4. Initialize runtime**

```typescript
import { LatticeRuntime, InMemoryPersistenceProvider } from '@the-lattice-way/core';

const runtime = new LatticeRuntime({
  config,
  persistence: new InMemoryPersistenceProvider(),
});
runtime.registerCapability(myManifest);
```

**5. Consume from any surface**

```tsx
// React
import { LatticeProvider, useAction } from '@the-lattice-way/react';

function App() {
  return (
    <LatticeProvider runtime={runtime} userContext={{ userId: '1', scope: 'user' }}>
      <GreetButton />
    </LatticeProvider>
  );
}

function GreetButton() {
  const { execute, result } = useAction('greet');
  return <button onClick={() => execute({ name: 'World' })}>{result?.message ?? 'Click me'}</button>;
}
```

```typescript
// REST API (Hono)
import { createLatticeRoutes } from '@the-lattice-way/service-hono-adapter';
app.route('/api/lattice', createLatticeRoutes({ registry, executor, runtime }));

// AI Tools
import { createLatticeTools } from '@the-lattice-way/service-ai-adapter';
const tools = createLatticeTools({ registry, executor, runtime });
```

> Full walkthrough: [lattice-developer-guide.md](./lattice-developer-guide.md)

---

## Document Index

| Document                               | Purpose                           | Audience                   | When to Use                                 |
| -------------------------------------- | --------------------------------- | -------------------------- | ------------------------------------------- |
| **lattice-architecture.md** (this)     | Unified architecture overview     | All developers             | First read; understanding the full picture  |
| **lattice-framework.md**               | Quick-reference card              | Experienced developers     | Quick refresher on key concepts             |
| **lattice-spec.md**                    | Formal v0.2.0 specification       | Framework implementors     | Type definitions, exhaustive API reference  |
| **lattice-developer-guide.md**         | Practical implementation guide    | App developers             | Building capabilities, integrating Lattice  |
| **lattice-ai-implementation-guide.md** | AI assistant reference            | AI assistants / developers | Templates, checklists, decision guides      |
| **lattice-middleware.md**              | Persistence & middleware          | Backend developers         | Storage providers, middleware configuration |
| **lattice-target-framework.md**        | Complete target architecture (v3) | Architects                 | Full vision, advanced features, roadmap     |

---

## Glossary

| Term                      | Definition                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------- |
| **Action**                | Atomic business operation with typed params, result, access rules, and AI config        |
| **ActionContext**         | Runtime context passed to action execution (user, scope, emit, services)                |
| **Capability**            | Self-contained vertical slice owning logic, UI, data, and events                        |
| **CapabilityManifest**    | Declaration of a capability's features, actions, events, and docs                       |
| **CapabilityDocs**        | User-facing documentation attached to a manifest (summary, sections, action docs, tips) |
| **ConfigResolver**        | Merges file defaults, persisted config, and runtime evaluation                          |
| **EventBus**              | Publish/subscribe system for inter-capability communication                             |
| **Experience**            | Who is using the app (e.g., admin, tenant-user, viewer)                                 |
| **Feature**               | Atomic RBAC boundary within a capability                                                |
| **LatticeRuntime**        | Central orchestrator — manages capabilities, actions, config, events                    |
| **MountPoint**            | Intersection of Surface + Experience; determines available capabilities                 |
| **MountResolver**         | Resolves which capabilities are available at a given mount point                        |
| **Page**                  | First-class view composition with capability placements and variants                    |
| **PersistenceProvider**   | Pluggable storage interface for configuration and audit data                            |
| **Scope**                 | Hierarchical access level (root > account > tenant > user)                              |
| **ScopeEngine**           | Evaluates scope hierarchy for access decisions                                          |
| **ServiceExecutor**       | Validates and executes service actions through the middleware chain                     |
| **ServiceRegistry**       | Stores all API service action definitions                                               |
| **Surface**               | Where the app runs (e.g., web, api, cli, mobile)                                        |
| **Viewer/Action Pattern** | Architecture separating business logic (actions) from presentation (viewers)            |