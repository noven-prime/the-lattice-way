# HTTP Tasks Example

Smallest complete path: two task actions served over HTTP with the Hono adapter.

## Run

From the repository root (the `start` script runs TypeScript directly, so it needs Node 22.6 or later):

```bash
pnpm install
pnpm build
pnpm --filter @the-lattice-way/example-http-tasks start
```

## Try it

```bash
# Create a task
curl -X POST http://localhost:3000/api/tasks/createTask \
  -H 'content-type: application/json' \
  -d '{"title":"Buy milk"}'

# List tasks
curl http://localhost:3000/api/tasks/listTasks
```

`src/capability.ts` defines the actions with Zod schemas, and `src/app.ts` wires them into the runtime, service registry and executor that every surface adapter takes. `createLatticeRoutes` turns each action id into a route: `tasks.createTask` becomes `POST /api/tasks/createTask`. Both actions set `requiresAuth: false`. Tasks live in memory and are lost when the server stops.
