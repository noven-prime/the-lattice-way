import { serve } from "@hono/node-server";
import { AccessEngine, ActionRegistry } from "@the-lattice-way/core";
import { Hono } from "hono";
import { notesActions } from "./capability.ts";

// Fail closed: an action with no `access` policy is rejected.
const actions = new ActionRegistry({
  accessEngine: new AccessEngine({ scopeHierarchy: { hierarchy: ["user"], relationships: {} } }),
  defaultDeny: true,
});
actions.register("notes", notesActions);

const app = new Hono();

app.post("/api/notes/:action", async (c) => {
  const result = await actions.execute({
    actionId: `notes:${c.req.param("action")}`,
    params: await c.req.json(),
    user: { id: "anonymous", scope: "user", attributes: {} },
  });

  if (result.success) return c.json({ success: true, data: result.result });
  const status = result.error?.code === "ACCESS_DENIED" ? 403 : 404;
  return c.json({ success: false, error: result.error }, status);
});

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Access contrast example on http://localhost:${port}`);
  console.log("createPublicNote is allowed; createPrivateNote is rejected by default-deny.");
});
