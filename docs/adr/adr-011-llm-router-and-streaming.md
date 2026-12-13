# ADR-011 — LLM router, middleware, and deliberate streaming exceptions

`standing`

**Context.** Applications need provider-agnostic chat, tool use, retries, and caching. Streaming and certain provider features do not fit a simple request/response middleware model.

**Options.**

| Option | Tradeoff |
| --- | --- |
| Direct adapter calls from application code | Maximum control; every app reimplements retries, caching, and provider differences |
| Router + middleware in `lattice-llm` with provider adapters | Consistent behavior; streaming paths must document where they bypass middleware |

**Decision.** `lattice-llm` provides a router and middleware pipeline. Concrete adapters (`openai`, `anthropic`, `bedrock`) implement the provider. Streaming paths deliberately bypass middleware that assumes a single result.

**Consequences.** Most LLM usage gets consistent cross-cutting behavior. Streaming and certain advanced provider features require explicit exceptions that must be documented. The router becomes a dependency for any package that wants the shared pipeline.

**Revisit if.** Streaming becomes the dominant path and the middleware bypass creates more complexity than a streaming-native model.
