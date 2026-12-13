# ADR-002 — Lockstep versioning of all Lattice packages

`standing`

**Context.** The framework is split into many packages (core, LLM adapters, persistence, service adapters, React, testing, etc.). Independent versioning allows fine-grained updates but creates a compatibility matrix that is hard to test and document.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Independent SemVer per package | Maximum flexibility; compatibility matrix becomes unmanageable |
| Lockstep versioning (all packages share the same version) | Simple for consumers and CI; forces coordinated releases even for small changes in one package |

**Decision.** All `@the-lattice-way/*` packages are versioned in lockstep. A change that warrants a release bumps every package together.

**Consequences.** Consumers depend on a single version number. Release process is simpler. A breaking change in one package forces a coordinated bump for the entire set, and unchanged packages still receive a new version.

**Revisit if.** The package count grows substantially or external contributors need to ship isolated fixes without a full release.
