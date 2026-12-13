# ADR-012 — Events for broadcast, requests for targeted inter-capability calls

`standing`

**Context.** Capabilities must communicate without tight coupling, but some interactions need a response rather than a fire-and-forget notification.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Only events | Simple; no built-in way to get a result from another capability |
| Only request/response | Clear returns; loses the ability to notify many listeners |
| Both: `emit` for events, `request` for targeted calls | Covers both patterns; two mechanisms to learn |

**Decision.** Capabilities use `emit` for fire-and-forget events and `request` for request/response across capabilities. Both are scoped and access-controlled.

**Consequences.** Loose coupling for notifications and a clear path for calls that need a result. The composer and multi-surface adapters can rely on a consistent inter-capability model. Developers must choose the right primitive.

**Revisit if.** Real usage shows that one mechanism is rarely needed, or a different communication style (for example shared state or a bus) proves clearer.
