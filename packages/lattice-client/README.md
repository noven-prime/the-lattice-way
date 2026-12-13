# @the-lattice-way/client

HTTP runtime client for the Lattice framework.

`lattice-react` is built around an **in-process** `LatticeRuntime`: `LatticeProvider`
takes a `runtime` and the hooks call `runtime.executeAction(...)` directly. That works
when the runtime can live in the same JS context as the UI — but most apps run the
real runtime (capabilities, data access, secrets) on a **server** and reach it from the
browser over REST.

`RemoteLatticeRuntime` fills that gap. It implements the `LatticeRuntimeLike` surface
from `@the-lattice-way/core` by proxying every call over HTTP, so the standard
`lattice-react` hooks work unchanged against a server-side runtime.

```
 BROWSER (SPA)                                  SERVER (plane API)
 lattice-react hooks                            real LatticeRuntime + capabilities
   │ useAction("accounts:list").execute()             ▲
   ▼                                                   │ invoke()
 LatticeProvider runtime={RemoteLatticeRuntime} ──HTTP─┤  GET  /api/v1/_actions        (catalog)
                                                       └  POST /api/v1/_actions/:cap/:action (dispatch)
```

## How it works

- **`initialize()`** fetches the access-filtered **action catalog** once (`GET catalogPath`)
  and caches it, so the synchronous getters (`getAvailableActions`,
  `getAIToolsForCurrentMount`) can serve it.
- **`executeAction()`** always hits the **live** server (`POST` by default), so dispatch
  is never stale and the server remains the authoritative access decision — it re-derives
  the user from the bearer token; the `user` context is never trusted over the wire.
- **Auth is injected** via `getToken` / `onUnauthorized`; this package knows nothing about
  any specific identity provider.
- Local `action_executed` / `error` runtime events are emitted so `useActionState` works.

## Usage

```ts
import { RemoteLatticeRuntime } from '@the-lattice-way/client';
import { LatticeProvider } from '@the-lattice-way/react';

const runtime = new RemoteLatticeRuntime({
  baseUrl: import.meta.env.VITE_API_URL ?? '',
  getToken: () => getCurrentSession()?.token ?? null,
  onUnauthorized: () => fireSessionExpired(),
  // catalogPath defaults to "/api/v1/_actions"
});

// <LatticeProvider runtime={runtime} userContext={…} surfaceId="api" experienceId="admin">

const result = await runtime.executeAction({
  actionId: 'accounts:list',
  params: { limit: 20 },
  user: { id: 'u1', scope: 'admin', attributes: {} },
});
```

### Server contract

The plane API must expose two endpoints (thin wrappers over its existing action
dispatch):

- `GET {catalogPath}` → `{ actions: RegisteredAction[], aiTools: AITool[] }`, filtered to
  the caller's scope (strip each action's `execute`).
- `POST {catalogPath}/:capability/:action` → dispatch the action with the request body as
  params, returning the unwrapped result on success and `{ error: { code, message } }` on
  failure (override `parseSuccess` / `parseError` for a different envelope).

## Configuration

| Option | Default | Purpose |
| --- | --- | --- |
| `baseUrl` | `""` | API origin (or empty for same-origin / dev proxy). |
| `getToken` | — (required) | Returns the current bearer token (sync or async). |
| `onUnauthorized` | — | Called on a `401` so the host can clear session / redirect. |
| `catalogPath` | `"/api/v1/_actions"` | Catalog GET path + default dispatch base. |
| `resolveActionRoute` | `POST {catalogPath}/{cap}/{action}` | Map an `actionId` to its HTTP route. |
| `parseSuccess` | identity | Extract the result from a 2xx body. |
| `parseError` | `{ error: { code, message } }` | Extract `{ code, message }` from a non-2xx body. |
| `fetchImpl` | global `fetch` | Custom fetch (e.g. for tests). |
