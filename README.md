# The Lattice Way

The Lattice capability framework — a headless, distributed-app toolkit built around a registry, typed actions, adapters, and a middleware pipeline.

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](./LICENSE)

This repository is a pnpm + Turborepo monorepo that hosts every `@the-lattice-way/*` package plus supporting apps.

## Start here

Most people start with these three packages:

- `@the-lattice-way/core` — headless core (registry, actions, middleware, scopes)
- `@the-lattice-way/service-hono-adapter` (or another surface adapter) — expose actions over HTTP
- `@the-lattice-way/testing` — `createTestRegistry`, `StubLlmAdapter`, in-memory handlers

Small examples:

- [`examples/http-tasks`](./examples/http-tasks) — one capability, two public actions, mounted on Hono
- [`examples/testing-tasks`](./examples/testing-tasks) — the same actions tested in-process with Vitest
- [`examples/cli-tasks`](./examples/cli-tasks) — CLI adapter
- [`examples/mcp-tasks`](./examples/mcp-tasks) — MCP server so AI clients can call the actions as tools
- [`examples/access-contrast`](./examples/access-contrast) — public action vs. default-deny
- [`examples/playground`](./examples/playground) — a browser tour of every surface (HTTP, CLI, MCP, AI tools, assistant, subscriptions) on one capability

See the [developer guide](./docs/lattice-developer-guide.md) and [AI implementation guide](./docs/lattice-ai-implementation-guide.md) for the full model. Architecture decisions are recorded in [`docs/adr/`](./docs/adr/).

## Documentation

The canonical docs live in [`docs/`](./docs/):

- [`lattice-framework.md`](./docs/lattice-framework.md) — framework overview
- [`lattice-architecture.md`](./docs/lattice-architecture.md) — architecture + design
- [`lattice-developer-guide.md`](./docs/lattice-developer-guide.md) — developer guide
- [`lattice-ai-implementation-guide.md`](./docs/lattice-ai-implementation-guide.md) — AI implementation patterns (read this first when adding code)
- [`lattice-spec.md`](./docs/lattice-spec.md) — formal spec
- [`lattice-middleware.md`](./docs/lattice-middleware.md) — middleware system
- [`lattice-primitives.md`](./docs/lattice-primitives.md) — framework primitives (locks, LLM, gates, connections, schedules, subscriptions, agent dispatcher, test registry) with examples
- [Architecture Decision Records](./docs/adr/)

## Packages

| Group | Packages |
| --- | --- |
| Core | `lattice-core`, `lattice-llm`, `lattice-subscriptions`, `lattice-testing` |
| Surfaces | `lattice-service-hono-adapter`, `lattice-service-cli-adapter`, `lattice-service-mcp-adapter`, `lattice-service-ai-adapter`, `lattice-service-composer`, `lattice-react`, `lattice-client` |
| Infrastructure | `lattice-persistence-*`, `lattice-locks-redis`, `lattice-llm-openai`, `lattice-llm-anthropic`, `lattice-llm-bedrock` |
| CLI | `lattice-cli` |

## Workspace layout

```
apps/             deployable apps
packages/         all @the-lattice-way/* packages
docs/             framework documentation (including adr/)
examples/         small runnable examples
```

## Installing the packages

The packages are published to the public npm registry under the `@the-lattice-way` scope. No token or `.npmrc` setup is needed:

```bash
npm install @the-lattice-way/core
```

`lattice-core` brings `lattice-llm` and `lattice-subscriptions` with it. `zod` is a peer dependency, which npm 7+ and pnpm install for you; `hono` and `@prisma/client` are optional peers you add only if you use them.

To run the examples, clone this repository and build it, as below.

## Prerequisites

- Node >= 22
- pnpm >= 9

## Common commands

```bash
pnpm install     # install all workspace deps
pnpm build       # turbo build — builds every package + app
pnpm test        # turbo test — runs Vitest across the workspace
pnpm dev         # turbo dev (persistent)
```

## License

Apache License 2.0. See [LICENSE](./LICENSE).
