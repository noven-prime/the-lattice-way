# ADR-006 — Headless core with optional framework integrations

`standing`

**Context.** The framework must be usable in Node services, CLIs, edge runtimes, and browser environments. Tying the core to React (or any UI library) would limit adoption.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Core includes React bindings | Convenient for the original use case; unusable or heavy in non-React environments |
| Fully headless core + separate integration packages | Broader usability; consumers must assemble the pieces they need |

**Decision.** `lattice-core` is headless (no React dependency). React bindings, admin UI components, and other framework-specific pieces live in separate packages that depend on the core.

**Consequences.** The core can be used anywhere JavaScript runs. UI and framework integrations can evolve independently. The cost is a larger package surface and the need for clear “start here” guidance for common stacks.

**Revisit if.** The split creates enough confusion or versioning friction that a meta-package or different packaging strategy becomes preferable.
