# ADR-013 — Testing utilities as a published package

`standing`

**Context.** Consumers and internal packages need to test capabilities without spinning up real LLM providers, databases, or the full runtime. Internal-only helpers would force every consumer to reinvent the same stubs.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Internal test helpers only | No extra package; consumers must write their own stubs |
| Published `lattice-testing` package | Consumers get `createTestRegistry`, `StubLlmAdapter`, and in-memory handlers; another package to version |

**Decision.** Ship `@the-lattice-way/testing` with `createTestRegistry`, `StubLlmAdapter`, and in-memory defaults. It depends on the foundation packages and is versioned in lockstep.

**Consequences.** Tests for capabilities and adapters become straightforward. The testing surface is part of the public API and must remain stable. Consumers who do not test can ignore the package.

**Revisit if.** The testing utilities grow large enough to warrant splitting, or most consumers prefer their own test setup and the package sees little use.
