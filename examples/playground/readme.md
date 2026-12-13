# Playground Example

A live, browser-based tour of the framework. One task capability runs on the real
packages and is served over every surface, with the same rules applied everywhere:

| Tab           | What it shows                                                                                                       | Packages                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Actions       | Typed actions with Zod validation, served as HTTP routes                                                            | `lattice-core`, `lattice-service-hono-adapter`               |
| Access        | Hierarchical scopes (`admin` > `editor` > `viewer`) enforced by the executor's access control middleware            | `lattice-core`                                               |
| Surfaces      | The same actions as CLI commands, MCP tools (a real MCP client over an in-memory transport) and AI tool definitions | `lattice-service-cli-adapter`, `-mcp-adapter`, `-ai-adapter` |
| Assistant     | A tool-use loop through the LLM router, with cache and budget middleware                                            | `lattice-llm`, `lattice-service-ai-adapter`                  |
| Subscriptions | The subscription bus with custom evaluators and `once` / `edge` / `level` delivery                                  | `lattice-subscriptions`                                      |
| Audit log     | Audit middleware recording every call, tagged with the surface it came from                                         | `lattice-core`                                               |

`createTask` also names a gate (`task-quota`, 25 tasks per sandbox) and has a rate limit
(10 a minute), so every surface refuses the same way.

## Run

From the repository root (Node 22.6 or later):

```bash
pnpm install
pnpm build
pnpm --filter @the-lattice-way/example-playground start
```

Then open <http://localhost:3002>.

## How it is put together

- `src/capability.ts` defines the four task actions, their scopes and the gate.
- `src/workspace.ts` builds one sandbox: a runtime, the service registry and executor (access
  control, rate limit and audit middleware), and the four surfaces on top.
- `src/assistant.ts` is the agent loop. `ScriptedModelAdapter` stands in for a real model so no
  API key is needed; register the Anthropic, OpenAI or Bedrock adapter on the router instead and
  nothing else changes.
- `src/subscriptions.ts` wires the subscription bus to the sandboxes' task lists.
- `src/index.ts` is the Hono server: sandboxes, abuse limits, the daily reset and the UI in `public/`.

## Safe to expose

- Each visitor gets a private sandbox (an id kept in their browser). Nothing is shared between
  visitors, and nothing is written to disk.
- Every sandbox is wiped at 00:00 UTC; beyond 300 sandboxes the least recently used are dropped.
- Per-IP limits on requests (240 a minute) and new sandboxes (20 an hour), an 8 KB body limit,
  and per-sandbox caps on tasks, subscriptions and assistant tokens.
- The role picker is a demo convenience: a real app derives the caller's scope from their session.

| Variable        | Default | Purpose                                                                     |
| --------------- | ------- | --------------------------------------------------------------------------- |
| `PORT`          | `3002`  | Port to listen on.                                                          |
| `SITE_URL`      | none    | Where the header's "The Lattice Way" link goes.                             |
| `TRUST_PROXY`   | `0`     | Set to `1` behind a reverse proxy, so per-IP limits read `X-Forwarded-For`. |
| `MAX_SANDBOXES` | `300`   | Sandboxes kept in memory before the oldest are dropped.                     |
