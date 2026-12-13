# Lattice 0.3 → 0.4 Migration Guide

> **Historical:** this guide covers internal releases made before the first public npm release, `0.1.0`. Those versions were never on npm under the `@the-lattice-way` names, so new users can skip it.

> **Scope:** Additive release. **No code changes are required to upgrade from 0.3.x to 0.4.x.** Every 0.3.x capability, action, adapter, and middleware continues to work unmodified. Nothing was removed, renamed, or changed in signature; every new primitive is opt-in.
>
> **Versions:** 0.3.x topped out at `0.3.3`. The 0.4 line is published in lockstep across all packages; the current published version is **`0.4.4`** (next publish `0.4.5`). The package count grew from **20 → 22** (two new packages, below).

---

## TL;DR — what you actually have to do

```sh
# Bump every @the-lattice-way/* dependency to ^0.4.4 and reinstall.
pnpm up '@the-lattice-way/*@^0.4.4'
pnpm install
```

That's it. There are **no breaking changes**. Read on only to adopt the new opt-in features, or if you encrypt connection credentials in a browser/edge runtime (see [Portability](#portability-edge--browser)).

---

## What's new

### Two new packages (20 → 22)

| Package                                 | What it is                                                                                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@the-lattice-way/client`           | `RemoteLatticeRuntime` — an HTTP runtime client. Implements the new `LatticeRuntimeLike` surface by proxying every call to a server-side `LatticeRuntime` over REST, so browser apps drive a remote runtime through the standard `lattice-react` hooks. |
| `@the-lattice-way/service-composer` | Composes multiple Lattice apps into a single CLI / AI / MCP / HTTP surface, each app mounted under its own namespace. Depends on `lattice-core` plus all four single-app service adapters.                                                              |

### New core APIs (all additive exports)

- **Zod-first action authoring** — `defineAction`, `zodToParamsSchema`, and the `ZodActionConfig` type (exported from `@the-lattice-way/core` and its `headless` entry). Define an action straight from a Zod schema instead of hand-writing a params schema. The existing `action()` / `defineActions()` builders are unchanged.
- **`LatticeRuntimeLike`** — a structural interface describing the subset of `LatticeRuntime` that the React bindings and remote clients depend on (`initialize`, `registerCapability`, `setSurface`, `setExperience`, `subscribe`, `executeAction`, `getAvailableActions`, `getAIToolsForCurrentMount`). The concrete `LatticeRuntime` satisfies it structurally — no change needed.
- **Access-control helpers** — `PERMISSION_LEVEL_HIERARCHY`, `hasPermissionLevel`, `matchesPermission`, `hasPermission`, `isPermitted`, plus the `PermissionLevel` type. Permission strings can now carry an optional `:level` (`capabilityId:action:level`).
- **Composable ABAC conditions** — `AccessCondition` (recursive `and` / `or` / `not` + leaves), `AccessConditionLeaf`, `AccessConditionOperators`. The legacy flat `AttributeCondition[]` form still works; the `AccessEngine` accepts either.
- **Deny-aware roles** — `LatticeRole` gains an optional `deny?: string[]` (deny always wins over allow, including `*`), enabling "grant everything except X" roles. New `PermissionGrants` type and `LatticeRoleManager.resolveGrants()` resolve allow/deny separately. The original `resolvePermissions()` is unchanged (allow-only, not deny-aware) — switch to `resolveGrants()` only if you adopt `deny`.

### LLM / Anthropic adapter enhancements (additive)

`@the-lattice-way/llm-anthropic` gains opt-in request extensions, passed via `adapterOptions` (typed as `AnthropicChatExtensions`):

- Extended **thinking** (`thinking`) and an `effort` shorthand (`minimal` | `moderate` | `high`).
- **Web search** (`webSearch`) and **documents** (`documents`, PDF + citations) with `AnthropicSearchResult` content.
- **Prompt-cache TTL** control (`cacheTtl`: `standard` | `extended`).
- **Native structured output** (`AnthropicNativeStructuredOutputConfig`) and per-call `AnthropicRequestOptions`.

All existing `this.llm.chat(...)` calls are unaffected — these only apply when you pass the new options.

### Adapter & React refinements (backward-compatible)

- **Hono adapter** now forwards the caller's resolved permission strings into `AccessContext.permissions` (previously always `[]`), reading them from `userContext.permissions` or `userContext.attributes.permissions` if your `extractUserContext` populates them. If you don't populate permissions, behavior is identical to 0.3 (empty list).
- **MCP adapter** now exports `actionToMcpTool` (previously internal) so the composer and custom servers build tool definitions through one canonical mapping.
- **`lattice-react`** — `LatticeProvider`'s `runtime` prop is widened from `LatticeRuntime` to `LatticeRuntimeLike`, so you can pass a `RemoteLatticeRuntime`. A full `LatticeRuntime` still satisfies it.

### Type-level relaxations (more permissive, not breaking)

- `ApiServiceAction<TParams, TResult>` default generics changed `unknown → any` so heterogeneous arrays of concretely-typed actions assign to the bare `ApiServiceAction[]` form.
- `ApiActionCategory` now also accepts arbitrary strings (`(string & {})`) for consumer-defined categories, while preserving autocomplete for built-ins.
- `lattice-core`, `lattice-llm`, and `lattice-subscriptions` are now marked `sideEffects: false` for better tree-shaking.

---

## Portability (edge / browser)

0.4 makes the framework runtime-agnostic so `lattice-core` (and the new `lattice-client`) can run in browsers and edge runtimes, not just Node:

- **`AesGcmCredentialEncryption` moved from `node:crypto` to the Web Crypto API** (`globalThis.crypto.subtle`).
  - **Wire format is unchanged** — `base64(iv | authTag | ciphertext)` — so ciphertext written by 0.3.x still decrypts. No data migration.
  - The constructor `key` type widened from `Buffer | string` to `Uint8Array | string`. A Node `Buffer` is a `Uint8Array`, so existing callers passing a `Buffer` still compile and work.
  - **Action needed only in one case:** if you call this in a **browser**, `crypto.subtle` requires a *secure context* (HTTPS or `localhost`). On **Node ≥ 20** (this repo's minimum) `globalThis.crypto` is available by default — no change required.
- Direct `process.env` reads in core are now guarded with `typeof process !== 'undefined'`, so capability code that calls `this.request(...)` no longer assumes a Node global.

---

## Nothing deprecated, nothing removed

- No exports were removed or renamed.
- No public signatures changed in a breaking way.
- All 0.3.x patterns (`action()`/`defineActions()`, `resolvePermissions()`, flat `AttributeCondition[]`, `node:crypto`-format ciphertext, full `LatticeRuntime`) continue to work.

If you upgrade and your build/tests pass without edits, that is the expected outcome — there is nothing further to migrate.
