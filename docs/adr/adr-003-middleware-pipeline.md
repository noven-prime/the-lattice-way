# ADR-003 — Middleware pipeline for cross-cutting concerns

`standing`

**Context.** Actions need consistent behavior for validation, access checks, logging, retries, caching, and LLM-related concerns without each action reimplementing them.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Explicit calls inside every action | Simple and visible; high duplication and easy to forget |
| Decorator or aspect-oriented approach | Less invasive; harder to reason about order and debugging |
| Explicit middleware pipeline owned by the runtime | Clear composition and ordering; adds framework machinery |

**Decision.** Cross-cutting behavior is expressed as middleware that wraps action execution. The pipeline is owned by the runtime so order and short-circuiting are predictable. Streaming LLM paths deliberately bypass some middleware that assumes a single request/result shape.

**Consequences.** Actions stay focused on business logic. New cross-cutting needs can be added without touching every capability. The middleware contract and ordering become part of the public mental model; certain features (e.g. streaming) must document where they diverge.

**Revisit if.** Middleware ordering becomes a frequent source of bugs or the set of concerns grows large enough that a different composition model is clearer.
