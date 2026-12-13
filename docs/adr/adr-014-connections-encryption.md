# ADR-014 — Connections with encryption-at-rest as a framework primitive

`standing`

**Context.** Capabilities often need user-owned credentials for external services (APIs, databases, SaaS). Treating credential storage as an application concern leads to inconsistent encryption and access patterns.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Leave credentials entirely to the application | Maximum flexibility; easy to get encryption and scoping wrong |
| Framework primitive for connections with encryption at rest | Consistent handling; the framework owns a sensitive surface |

**Decision.** Lattice provides a connections primitive. Credentials can be stored encrypted at rest. Access follows the same scope and capability rules as other data.

**Consequences.** Applications get a standard, audited path for external credentials. The framework must handle key management and encryption correctly. Applications that already have a secrets system may choose not to use the primitive.

**Revisit if.** Key management or compliance requirements exceed what the framework primitive can reasonably provide, or most deployments prefer an external secrets manager.
