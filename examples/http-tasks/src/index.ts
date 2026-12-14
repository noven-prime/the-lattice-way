import { serve } from "@hono/node-server";
import { createLatticeRoutes } from "@the-lattice-way/service-hono-adapter";
import { createApp } from "./app.ts";
import { createTaskActions } from "./capability.ts";

const { runtime, registry, executor } = createApp(createTaskActions());

// Each action becomes a route under basePath: tasks.createTask -> POST /api/tasks/createTask
const app = createLatticeRoutes({ registry, executor, runtime, basePath: "/api" });

const port = Number(process.env.PORT ?? 4100);
serve({ fetch: app.fetch, port }, () => {
  console.log(`HTTP tasks example listening on http://localhost:${port}`);
  console.log(
    `Try: curl -X POST http://localhost:${port}/api/tasks/createTask -H 'content-type: application/json' -d '{"title":"Buy milk"}'`
  );
  console.log(`Then: curl http://localhost:${port}/api/tasks/listTasks`);
});
