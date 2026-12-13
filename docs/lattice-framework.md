# Lattice Framework

> **Maintainer:** Noven Prime LLC · **License:** Apache-2.0

## What is Lattice?

A capability framework for distributed applications. Capabilities are self-contained vertical slices with logic, UI, data, and events — composed into applications via a central registry.

## Architecture

```
Definition (static metadata) → Service (logic/state) → Registry (orchestrator) → Consumers
```

**Hierarchy:** Business Domain → Application → Functional Area → Capability → Feature

## Key Concepts

| Concept     | Description                                                            |
| ----------- | ---------------------------------------------------------------------- |
| Capability  | Self-contained unit: definition + service + data + events + UI         |
| Feature     | Atomic unit within capability, RBAC boundary                           |
| Registry    | Central orchestrator for scope, settings, events, RBAC, data, AI tools |
| Scope       | Hierarchical context (org → team → user) with cascading settings       |
| Handler Map | Type-safe binding of string references to service methods              |

## Package Structure

```
@the-lattice-way/core/           # Framework (UI + headless exports)
@your-app/capabilities/         # App-specific capabilities
```

Each capability exports:
- `@capability/name` — Full (UI + core)
- `@capability/name/headless` — Core only

## Core Patterns

**Definition:** Pure data, serializable, declares schema/features/events/tools/docs  
**Service:** Extends `LatticeService`, implements handlers, owns state  
**Handler Map:** `{ 'methodName': this.methodName.bind(this) }` for type safety  
**Data:** Via `this.data.create()`, `this.data.findMany()`, etc. Auto-scoped.  
**Events:** `this.emit()` for broadcast, `this.request(target, request, payload, options?)` for request/response  
**React:** Self-contained components with `fallback` prop, use `useLatticeController()`

## Built-in Handlers

- **PrismaDataHandler** — Scoped queries, auto-adds scope fields to models
- **PrismaCapabilityStateHandler** — Persists capability/feature enabled states
- **PrismaSettingsHandler** — Persists settings with scope hierarchy
- **InMemoryCapabilityStateHandler** — In-memory state for testing

## Additional Packages

> All 20 packages are versioned in lockstep. **Current version: 0.1.0** (the first public npm release).

`@the-lattice-way/core` is the hub; everything else depends on it. Its only
sibling-level dependencies are `lattice-llm` and `lattice-subscriptions`.

| Package                                      | Description                                                          |
| -------------------------------------------- | ------------------------------------------------------------------- |
| `@the-lattice-way/core`                  | Headless capability framework (the hub; zero React deps)            |
| `@the-lattice-way/llm`                   | Provider-agnostic LLM router + middleware pipeline                  |
| `@the-lattice-way/llm-anthropic`         | Anthropic Claude adapter                                            |
| `@the-lattice-way/llm-openai`            | OpenAI adapter                                                      |
| `@the-lattice-way/llm-bedrock`           | AWS Bedrock adapter                                                 |
| `@the-lattice-way/subscriptions`         | External-condition pub/sub                                          |
| `@the-lattice-way/react`                 | React integration                                                   |
| `@the-lattice-way/client`                | HTTP runtime client (browser → server-side `LatticeRuntime`)        |
| `@the-lattice-way/locks-redis`           | Redis-backed lock handler                                           |
| `@the-lattice-way/persistence-local`     | Local file-based persistence                                        |
| `@the-lattice-way/persistence-azure-storage` | Azure Blob/Table persistence                                    |
| `@the-lattice-way/persistence-azure-sql` | Azure SQL persistence (Prisma)                                      |
| `@the-lattice-way/service-cli-adapter`   | CLI adapter (`createLatticeCli`)                                    |
| `@the-lattice-way/service-ai-adapter`    | AI tool-definition adapter (`createLatticeTools`)                   |
| `@the-lattice-way/service-mcp-adapter`   | MCP server adapter (`createLatticeMcpServer`)                       |
| `@the-lattice-way/service-hono-adapter`  | Hono HTTP adapter (`createLatticeRoutes`)                           |
| `@the-lattice-way/service-composer`      | Composes multiple Lattice apps into one surface (see below)         |
| `@the-lattice-way/mcp-client`            | MCP client for consuming external MCP servers                       |
| `@the-lattice-way/cli`                   | Standalone CLI tool for config management                           |
| `@the-lattice-way/testing`               | Test utilities incl. `StubLlmAdapter`, `createTestRegistry`         |

## Service Adapters & Composition

A single Lattice app is exposed on a surface via the single-app adapters:

| Surface | Single-app adapter                                  |
| ------- | --------------------------------------------------- |
| CLI     | `createLatticeCli` (`lattice-service-cli-adapter`)  |
| AI      | `createLatticeTools` (`lattice-service-ai-adapter`) |
| MCP     | `createLatticeMcpServer` (`lattice-service-mcp-adapter`) |
| HTTP    | `createLatticeRoutes` (`lattice-service-hono-adapter`)  |

`@the-lattice-way/service-composer` is the multi-app analogue: it joins
several Lattice applications into one surface, each mounted under its own
namespace. It depends on `lattice-core` plus all four single-app adapters.
A single app is simply a suite of one — the single-app adapters are untouched.

| Surface | Suite factory             | Namespacing            |
| ------- | ------------------------- | ---------------------- |
| CLI     | `createLatticeCliSuite`   | `namespace:command`    |
| AI      | `createLatticeToolSuite`  | `namespace_action`     |
| MCP     | `createLatticeMcpSuite`   | `namespace_action`     |
| HTTP    | `createLatticeRouteSuite` | `/<basePath>/<namespace>/...` |

Each factory takes `apps: LatticeMountedApp[]`, where a `LatticeMountedApp` is
`{ namespace, registry, executor, runtime, getUserContext?, filter? }`. Every
app brings its own registry, executor, and runtime — the composer federates
them and keys results by namespace without merging registries.

## v0.3.0 Primitives

Eight new primitives, all additive and opt-in:

| Primitive        | Registry slot                      | Service getter       | Purpose                                                           |
| ---------------- | ---------------------------------- | -------------------- | ----------------------------------------------------------------- |
| Locks            | `registry.locks`                   | `this.locks`         | Mutual exclusion; `withLock(key, fn, { ttlSec })`                 |
| LLM              | `registry.llm`                     | `this.llm`           | Provider-agnostic chat with middleware pipeline                   |
| Gates            | `registry.gates` / `runtime.gates` | —                    | Pre-action validation; attached via `.gates([...])`               |
| Connections      | `registry.connections`             | `this.connections`   | User-owned external credentials with encryption at rest           |
| Schedules        | `registry.schedules`               | —                    | `schedules` on capability manifest; runner fans out across scopes |
| Subscriptions    | `registry.subscriptions`           | `this.subscriptions` | External-condition pub/sub with polling + delivery modes          |
| Agent Dispatcher | — (helper class)                   | —                    | LLM tool-use loop over `registry.llm` + `registry.locks`          |
| Test Registry    | —                                  | —                    | `createTestRegistry()` + `StubLlmAdapter`                         |

See [lattice-migrate-0_2-to-0_3.md](./lattice-migrate-0_2-to-0_3.md) for adoption examples and [CHANGELOG.md](https://github.com/noven-prime/the-lattice-way/blob/main/packages/lattice-core/CHANGELOG.md) for the release notes.

## Pages

Pages are first-class constructs for orchestrating capability compositions:

```typescript
import { definePage } from '@the-lattice-way/core';

export const dashboardPage = definePage({
  id: 'dashboard',
  name: 'Dashboard',
  route: '/dashboard',
  capabilities: [
    { capabilityId: '@myorg/analytics', region: 'main', required: true },
    { capabilityId: '@myorg/notifications', region: 'sidebar' },
  ],
  variants: [
    { id: 'beta', rollout: { percentage: 10 } },
  ],
});
```

## Capability Documentation (v0.2.1)

Capabilities can carry structured user-facing docs via the `docs` field on `CapabilityManifest`. Authored with `defineDocs()`, accessed via `runtime.getCapabilityDocs()`, and auto-enriched into AI system prompts with `buildAiSystemPrompt()`. React hooks: `useCapabilityDocs()`, `useActionDoc()`, `useContextualTips()`.

## Full Specification

See [lattice-spec.md](./lattice-spec.md) for complete type definitions, examples, and implementation details.
