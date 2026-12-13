# ADR-001 — Capability as the unit of composition

`standing`

**Context.** Applications need a way to package related logic, data access, events, access rules, and optional UI so pieces can be developed, tested, enabled or disabled, and composed independently. Pure function modules or traditional service layers scatter these concerns.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Traditional layered services + shared models | Familiar; cross-cutting concerns leak across layers |
| Feature-module folders without a framework | Good locality; no shared contracts for access, events, or AI exposure |
| Explicit Capability manifest + service | Adds a framework concept; gives a single place for definition, access, events, docs, and AI metadata |

**Decision.** A Capability is the primary unit. It is declared via a manifest (actions, features, events, access, docs, AI config) and implemented by a service that receives a typed context. Capabilities are registered with a central runtime.

**Consequences.** Enables consistent access control, automatic AI tool generation, eventing, and scoped data access. Increases the conceptual surface for new contributors. Requires discipline so capabilities stay cohesive.

**Revisit if.** A large number of capabilities need deep cross-capability orchestration that the current event and request mechanisms cannot express cleanly.
