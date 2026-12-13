# @the-lattice-way/service-composer

Compose **multiple Lattice applications into one surface** — CLI, MCP server, AI
tool suite, or HTTP API — each application mounted under its own **namespace**.

This is the multi-app analogue of the single-app service adapters
(`lattice-service-cli-adapter`, `-mcp-adapter`, `-ai-adapter`, `-hono-adapter`).
A single application is simply a suite of one — the single-app adapters are
untouched and remain the direct path.

```
single app   →  createLatticeCli({ registry, executor, runtime })
many apps    →  createLatticeCliSuite({ apps: [{ namespace, registry, executor, runtime }, ...] })
```

## The mounted-app descriptor

Each app brings its **own** registry + executor + runtime. The composer never
merges registries or assumes a shared backend; it federates the apps and keys
the result by namespace. (The namespace lives on the mount, never baked into an
action id.)

```ts
interface LatticeMountedApp {
  namespace: string;        // "books" → cli `books:…`, tool `books_…`, route `/…/books/…`
  registry: ServiceRegistry;
  executor: ServiceExecutor;
  runtime: LatticeRuntime;
  getUserContext?: () => Promise<ServiceUserContext>;
  filter?: (action: ApiServiceAction) => boolean;
}
```

## Four surfaces, one namespace scheme

| Surface | Factory | Naming |
| ------- | ------- | ------ |
| CLI     | `createLatticeCliSuite` | `books:config:get` |
| AI      | `createLatticeToolSuite` | `books_config_get` |
| MCP     | `createLatticeMcpSuite` | `books_config_get` (one server, one dispatcher) |
| HTTP    | `createLatticeRouteSuite` | `/api/lattice/books/config/get` |

```ts
import {
  createLatticeCliSuite,
  createLatticeToolSuite,
  createLatticeMcpSuite,
  createLatticeRouteSuite,
} from '@the-lattice-way/service-composer';

const apps = [
  { namespace: 'books',   registry: booksReg,   executor: booksExec,   runtime: booksRt },
  { namespace: 'catalog', registry: catalogReg, executor: catalogExec, runtime: catalogRt },
];

const cli   = createLatticeCliSuite({ apps });    // books:…, catalog:…
const tools = createLatticeToolSuite({ apps });   // one LLM tool list across both apps
const mcp   = createLatticeMcpSuite({ apps });    // one MCP server exposing both apps' tools
const http  = createLatticeRouteSuite({ apps });  // /api/lattice/books/…, /api/lattice/catalog/…
```

## How it composes

- **CLI / AI / HTTP** compose from per-app single-app adapter instances (each
  already accepts a `prefix`/`basePath`): one instance per app, then merged.
  Each instance keeps its own executor/runtime closure, so dispatch routes to
  the right backend implicitly.
- **MCP** can't compose from per-app server instances (one `Server` has
  singleton `tools/list`/`tools/call` handlers), so the suite owns one server
  and a single dispatcher that knows every app and routes each call to the
  owning app's executor + runtime + gates. Tool definitions are built through
  the MCP adapter's exported `actionToMcpTool` — one source of truth for the
  tool shape.

## Notes / v1 limitations

- **HTTP per-app auth.** Because HTTP auth is request-shaped, the route suite
  uses `HonoMountedApp`, which adds optional `extractUserContext`/`onError` per
  app (falling back to suite-level defaults).
- **MCP is tools-only.** Resources and prompts are per-runtime concerns and
  remain on the single-app `createLatticeMcpServer`.
