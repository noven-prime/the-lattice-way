import { describe, it, expect } from "vitest";
import type { ServiceContext } from "@the-lattice-way/core";
import { createApp } from "./app.ts";
import { createTaskActions } from "./capability.ts";

function call(app: ReturnType<typeof createApp>, actionId: string, params: unknown) {
  const context: ServiceContext = {
    userContext: { userId: "test-user", scope: "user", attributes: {} },
    requestId: crypto.randomUUID(),
    runtime: app.runtime,
    data: new Map(),
    startTime: Date.now(),
  };
  return app.executor.execute({ actionId, params, context });
}

describe("tasks capability", () => {
  it("creates and lists a task", async () => {
    const app = createApp(createTaskActions());

    const created = await call(app, "tasks.createTask", { title: "Write tests" });
    expect(created.success).toBe(true);
    expect(created.data).toMatchObject({ title: "Write tests", done: false });

    const listed = await call(app, "tasks.listTasks", {});
    expect(listed.success).toBe(true);
    expect((listed.data as { tasks: unknown[] }).tasks).toHaveLength(1);
  });

  it("rejects a task without a title", async () => {
    const app = createApp(createTaskActions());

    const result = await call(app, "tasks.createTask", {});
    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("PARAMS_VALIDATION_ERROR");
  });
});
