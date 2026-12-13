# ADR-007 — Hierarchical scopes with cascading settings

`standing`

**Context.** Multi-tenant and multi-level applications need settings and access that inherit (for example org → team → user) without every capability reimplementing the logic.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Flat scopes with no inheritance | Simple; every capability reimplements cascade logic |
| Full hierarchical model with cascading settings and certain access checks | More machinery; consistent behavior across capabilities |

**Decision.** Scopes form an explicit hierarchy. Settings and certain access checks cascade according to that hierarchy. The runtime owns the resolution.

**Consequences.** Capabilities can rely on a shared cascade instead of inventing their own. The hierarchy becomes a core runtime invariant; changing it touches data handlers, access evaluation, and most capabilities.

**Revisit if.** Real deployments need inheritance rules more complex than simple cascade, or the fixed hierarchy proves too rigid for some applications.
