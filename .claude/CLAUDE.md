# the-lattice-way — Claude Code project instructions

This repo is the standalone home of the Lattice capability framework. Every package under `packages/` is a published `@the-lattice-way/*` artifact — treat it as a public API surface.

## Before writing any code

1. Read [`docs/lattice-ai-implementation-guide.md`](../docs/lattice-ai-implementation-guide.md) first. It is the canonical reference for adding capabilities, actions, adapters, and middleware.
2. Check whether your change is an **update to an existing package** or genuinely new. Prefer reusing and extending existing patterns.
3. `packages/*` ship to consumers. Do not rely on workspace-internal assumptions (tooling paths, private types, etc.) that would leak into published artifacts.

## Dependency graph

```
lattice-subscriptions ─┐
                       ├──► lattice-core ──► everything else
lattice-llm ───────────┘
```

- `lattice-core` is the hub. LLM + subscriptions are its only sibling-level dependencies.
- All other packages depend on `lattice-core` (and in some cases `lattice-llm` or `lattice-subscriptions`).
- Single-app service adapters (`lattice-service-cli-adapter`, `-ai-adapter`, `-mcp-adapter`, `-hono-adapter`) depend on `lattice-core`.
- `lattice-service-composer` depends on `lattice-core` plus all four single-app service adapters — it composes multiple Lattice apps into one CLI/MCP/AI/HTTP surface, each app mounted under its own namespace.
- `lattice-testing` depends on all three foundation packages and exposes `StubLlmAdapter`, `createTestRegistry`, and in-memory handlers for use in consumer tests.

## Workspace layout

```
apps/
  test-harness/       smoke tests for workspace wiring
packages/
  lattice-*/          20 published packages
docs/                 framework documentation (promoted from lattice-core/docs)
```

## Tooling

- pnpm 9, Turborepo 2, TypeScript 5.7, Vitest 2, Node ≥ 22 (a dev dependency, openai 7, requires it).
- Build pipeline: `pnpm build` → turbo → each package's `build` script (mostly `tsup`).
- Every package must `pnpm build` cleanly before `pnpm test` is meaningful (the `test` task depends on upstream builds in `turbo.json`).

## Common commands

```bash
pnpm install
pnpm build
pnpm test
pnpm --filter=@the-lattice-way/core build
pnpm --filter=@the-lattice-way/test-harness test
```

## Publishing

Publishing is out of scope for this repo's normal workflow — all 20 packages are versioned in lockstep at `0.1.0` and publish to the public npm registry under the `@the-lattice-way` scope (`scripts/publish-lattice-packages.sh`; the first npm publish is `0.1.0`, made with `--no-bump`; earlier internal releases, up to `0.4.9` under the old `@noven-prime/lattice-*` names, went to GitHub Packages). Publishing changes should be a dedicated, reviewed task.
