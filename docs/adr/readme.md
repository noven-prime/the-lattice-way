# Architecture Decision Records

Architecture decision records for The Lattice Way. Numbers are permanent and never reused. Records are never deleted; a superseded or reversed decision stays, with a forward link.

## Status

| Status | Meaning |
| --- | --- |
| `standing` | Current |
| `reversed` | Changed by a later record, which is linked. The original stays |
| `superseded` | Overtaken by a change elsewhere, not by being wrong |
| `open` | Identified, not yet decided |

## Record shape

**Context** — the constraint or question that forced a choice.  
**Options** — what was considered, with the real tradeoff of each.  
**Decision** — what was chosen.  
**Consequences** — what it costs, enables, or forecloses.  
**Revisit if** — the condition that should reopen it.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [001](./adr-001-capability-as-unit-of-composition.md) | Capability as the unit of composition | standing |
| [002](./adr-002-lockstep-versioning.md) | Lockstep versioning of all Lattice packages | standing |
| [003](./adr-003-middleware-pipeline.md) | Middleware pipeline for cross-cutting concerns | standing |
| [004](./adr-004-service-adapters-and-composer.md) | Single-app service adapters plus a multi-app composer | standing |
| [005](./adr-005-default-deny-access.md) | Default-deny access control | standing |
| [006](./adr-006-headless-core.md) | Headless core with optional framework integrations | standing |
| [007](./adr-007-hierarchical-scopes.md) | Hierarchical scopes with cascading settings | standing |
| [008](./adr-008-pluggable-handlers.md) | Pluggable data and infrastructure handlers | standing |
| [009](./adr-009-actions-as-universal-interface.md) | Actions as the universal interface | standing |
| [010](./adr-010-structured-capability-docs.md) | Structured capability documentation as a first-class artifact | standing |
| [011](./adr-011-llm-router-and-streaming.md) | LLM router, middleware, and deliberate streaming exceptions | standing |
| [012](./adr-012-events-and-requests.md) | Events for broadcast, requests for targeted inter-capability calls | standing |
| [013](./adr-013-testing-package.md) | Testing utilities as a published package | standing |
| [014](./adr-014-connections-encryption.md) | Connections with encryption-at-rest as a framework primitive | standing |
