import { z } from "zod";
import type { ApiServiceAction } from "@the-lattice-way/core";

const taskSchema = z.object({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
  createdAt: z.string(),
});

type Task = z.infer<typeof taskSchema>;

/**
 * Build the two task actions over an in-memory store.
 * Each call returns a fresh store, so tests and processes don't share state.
 */
export function createTaskActions(): ApiServiceAction[] {
  const tasks = new Map<string, Task>();

  const createTask: ApiServiceAction = {
    id: "tasks.createTask",
    name: "Create task",
    description: "Create a task with a title.",
    category: "tasks",
    requiresAuth: false,
    paramsSchema: z.object({
      title: z.string().min(1),
      done: z.boolean().optional(),
    }),
    resultSchema: taskSchema,
    execute: async (params: { title: string; done?: boolean }) => {
      const task: Task = {
        id: crypto.randomUUID(),
        title: params.title,
        done: params.done ?? false,
        createdAt: new Date().toISOString(),
      };
      tasks.set(task.id, task);
      return task;
    },
  };

  const listTasks: ApiServiceAction = {
    id: "tasks.listTasks",
    name: "List tasks",
    description: "List every task created so far.",
    category: "tasks",
    requiresAuth: false,
    readOnly: true,
    paramsSchema: z.object({}),
    resultSchema: z.object({ tasks: z.array(taskSchema) }),
    execute: async () => ({ tasks: [...tasks.values()] }),
  };

  return [createTask, listTasks];
}
