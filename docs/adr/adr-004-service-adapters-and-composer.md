# ADR-004 — Single-app service adapters plus a multi-app composer

`standing`

**Context.** A Lattice application needs to be exposed on multiple surfaces (CLI, AI tools, MCP server, HTTP). Some deployments run one app; others compose several apps under different namespaces on the same surface.

**Options.**

| Option | Tradeoff |
| --- | --- |
| One adapter per surface that only supports a single app | Simple; multi-app deployments must run multiple processes or invent their own routing |
| Adapters that natively understand multiple apps | More complex adapters; every surface pays the multi-app cost |
| Thin single-app adapters + a separate composer that federates them | Single-app path stays simple; multi-app is an explicit composition layer |

**Decision.** Provide focused single-app adapters (`createLatticeCli`, `createLatticeTools`, `createLatticeMcpServer`, `createLatticeRoutes`). Provide `lattice-service-composer` that mounts multiple Lattice apps (each with its own registry/runtime) under namespaces on those same surfaces.

**Consequences.** The common case (one app) has a small, obvious API. Multi-app deployments get consistent namespacing without forcing every adapter to know about federation. The cost is an extra package and the need to keep the single-app and suite APIs in sync.

**Revisit if.** The majority of real deployments become multi-app and the composer indirection becomes a burden, or a different composition model (e.g. a single shared registry) proves superior.
