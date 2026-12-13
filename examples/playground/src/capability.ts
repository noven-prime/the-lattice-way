import { z } from 'zod';
import type { ApiServiceAction } from '@the-lattice-way/core';

export const taskSchema = z.object({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
  createdAt: z.string(),
});

export type Task = z.infer<typeof taskSchema>;

/** One visitor's tasks. Every surface (HTTP, CLI, MCP, AI tools) reads and writes this. */
export class TaskStore {
  readonly tasks = new Map<string, Task>();
  /** Bumped on every write, so subscriptions can tell what changed. */
  version = 0;

  list(): Task[] {
    return [...this.tasks.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

/** Visitors' tasks are capped by a gate rather than inside the action. */
export const MAX_TASKS = 25;

/**
 * The playground's one capability. Each action carries the scope it needs, and
 * createTask also names a gate, so every surface enforces the same rules.
 *
 *   viewer  -> listTasks
 *   editor  -> + createTask, completeTask
 *   admin   -> + deleteTask
 */
export function createTaskActions(store: TaskStore): ApiServiceAction[] {
  const createTask: ApiServiceAction = {
    id: 'tasks.createTask',
    name: 'Create task',
    description: 'Create a task with a title.',
    category: 'tasks',
    requiresAuth: true,
    requiredScope: 'editor',
    gates: ['task-quota'],
    paramsSchema: z.object({
      title: z
        .string()
        .trim()
        .min(1, 'Title is required')
        .max(120, 'Keep titles under 120 characters'),
    }),
    resultSchema: taskSchema,
    execute: async (params: { title: string }) => {
      const task: Task = {
        id: crypto.randomUUID().slice(0, 8),
        title: params.title,
        done: false,
        createdAt: new Date().toISOString(),
      };
      store.tasks.set(task.id, task);
      store.version++;
      return task;
    },
  };

  const listTasks: ApiServiceAction = {
    id: 'tasks.listTasks',
    name: 'List tasks',
    description: 'List every task, oldest first.',
    category: 'tasks',
    requiresAuth: true,
    requiredScope: 'viewer',
    readOnly: true,
    paramsSchema: z.object({}),
    resultSchema: z.object({ tasks: z.array(taskSchema) }),
    execute: async () => ({ tasks: store.list() }),
  };

  const completeTask: ApiServiceAction = {
    id: 'tasks.completeTask',
    name: 'Complete task',
    description: 'Mark a task as done, by its id.',
    category: 'tasks',
    requiresAuth: true,
    requiredScope: 'editor',
    paramsSchema: z.object({ id: z.string().min(1) }),
    resultSchema: taskSchema,
    execute: async (params: { id: string }) => {
      const task = store.tasks.get(params.id);
      if (!task)
        throw Object.assign(new Error(`No task with id "${params.id}"`), { code: 'NOT_FOUND' });
      task.done = true;
      store.version++;
      return task;
    },
  };

  const deleteTask: ApiServiceAction = {
    id: 'tasks.deleteTask',
    name: 'Delete task',
    description: 'Delete a task, by its id. Admins only.',
    category: 'tasks',
    requiresAuth: true,
    requiredScope: 'admin',
    paramsSchema: z.object({ id: z.string().min(1) }),
    resultSchema: z.object({ deleted: z.string() }),
    execute: async (params: { id: string }) => {
      if (!store.tasks.delete(params.id)) {
        throw Object.assign(new Error(`No task with id "${params.id}"`), { code: 'NOT_FOUND' });
      }
      store.version++;
      return { deleted: params.id };
    },
  };

  return [createTask, listTasks, completeTask, deleteTask];
}
