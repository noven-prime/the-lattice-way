# MCP Tasks Example

Serves the task actions as MCP tools over stdio, so AI clients can call them.

## Run

From the repository root (the `start` script runs TypeScript directly, so it needs Node 22.6 or later):

```bash
pnpm install
pnpm build
pnpm --filter @the-lattice-way/example-mcp-tasks start
```

The server exposes `lattice_tasks_createTask` and `lattice_tasks_listTasks`. To use it from an MCP client, configure the client to launch this command:

```bash
node --experimental-strip-types /path/to/the-lattice-way/examples/mcp-tasks/src/index.ts
```

Stdout carries the MCP protocol, so the example logs to stderr only.
