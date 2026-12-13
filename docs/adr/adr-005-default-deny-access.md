# ADR-005 — Default-deny access control

`standing`

**Context.** Actions are the primary way to mutate state and are automatically exposed as AI tools. Leaving access open by default is convenient during development but dangerous once capabilities are composed or invoked by agents.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Default allow (opt-in restrictions) | Faster to prototype; easy to ship an action that should have been restricted |
| Default deny (opt-in public or explicit policy) | Safer by default; requires every intentionally open action to be marked |

**Decision.** Registries can be constructed with default-deny semantics. An action with no `access` policy is rejected. Intentionally open actions must set `access: { public: true }`. Decisions emit audit events.

**Consequences.** Safer default for production and AI-driven invocation. Developers must be explicit about openness. Documentation and the AI implementation guide emphasize the pattern so it does not become a source of friction.

**Revisit if.** The default-deny stance creates enough friction that teams systematically disable it, or a more nuanced default (e.g. deny for writes, allow for reads) proves clearer.
