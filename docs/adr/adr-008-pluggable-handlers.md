# ADR-008 — Pluggable data and infrastructure handlers

`standing`

**Context.** Persistence, locking, and external connections must work across environments (local dev, Azure, Redis, in-memory tests) without baking one vendor into the core.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Single built-in persistence implementation | Simple for one environment; blocks others |
| Core defines handler interfaces; concrete implementations live in separate packages | Core stays free of heavy dependencies; consumers must choose and wire a handler |

**Decision.** Core defines handler interfaces (`data`, `locks`, `connections`, etc.). Concrete implementations live in separate packages (`lattice-persistence-*`, `lattice-locks-redis`, and others).

**Consequences.** Supports the “run anywhere” claim and keeps `lattice-core` free of infrastructure dependencies. Requires clear interface documentation so third parties can supply additional handlers.

**Revisit if.** The set of required handlers stabilizes around one or two implementations and the indirection is no longer justified, or a different extension model proves clearer.
