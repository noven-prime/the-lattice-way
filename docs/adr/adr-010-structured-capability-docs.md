# ADR-010 — Structured capability documentation as a first-class artifact

`standing`

**Context.** Human-facing docs, AI system prompts, and in-app help tend to drift when they live only as external markdown. Capabilities already carry actions, access rules, and events; documentation is a natural companion.

**Options.**

| Option | Tradeoff |
| --- | --- |
| External markdown only | Simple; drifts from code and is not available to the runtime or AI surfaces |
| Structured docs inside the capability (`defineDocs`) | Docs stay with the code, can be filtered by access, and injected into AI prompts; adds a framework concept |

**Decision.** Capabilities may carry structured documentation via `defineDocs` (summary, sections, actionDocs, tips). The runtime exposes filtered docs; AI prompt builders and React hooks consume them.

**Consequences.** Documentation becomes usable by agents and UI without a separate fetch. Authors must keep the structured docs in sync with the capability. External long-form guides remain useful for deep explanation.

**Revisit if.** The structured format proves too limited for real documentation needs, or maintaining both structured and external docs creates more drift than it prevents.
