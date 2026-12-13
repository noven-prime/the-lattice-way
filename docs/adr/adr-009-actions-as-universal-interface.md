# ADR-009 — Actions as the universal interface

`standing`

**Context.** Business operations need to be callable from UI, HTTP, CLI, MCP, and LLMs with the same access rules and validation.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Separate implementations per surface | Maximum surface-specific optimization; high duplication and drift |
| Actions as the single definition; surfaces are adapters | One source of truth; adapters must map the action model onto each surface |

**Decision.** Every meaningful operation is an Action. The framework projects eligible actions as AI tools; other surfaces (HTTP, CLI, MCP) are adapters over the same actions. Access, validation, and middleware apply uniformly.

**Consequences.** Consistent behavior and access control across surfaces. Automatic AI tool generation becomes a natural consequence rather than extra work. Surface-specific optimizations that do not fit the action model require explicit exceptions or additional primitives.

**Revisit if.** A major surface (for example real-time streaming or a radically different interaction model) cannot be expressed cleanly as actions without excessive exceptions.
