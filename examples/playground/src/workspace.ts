import { AsyncLocalStorage } from 'node:async_hooks';
import {
  AccessControlMiddleware,
  AccessEngine,
  AuditMiddleware,
  GateError,
  LatticeRuntime,
  RateLimitMiddleware,
  createServiceExecutor,
  createServiceRegistry,
  type AuditLogEntry,
  type RateLimitResult,
  type RuntimeLogger,
  type ServiceUserContext,
} from '@the-lattice-way/core';
import { createLatticeRoutes } from '@the-lattice-way/service-hono-adapter';
import { createLatticeCli } from '@the-lattice-way/service-cli-adapter';
import { createLatticeMcpServer } from '@the-lattice-way/service-mcp-adapter';
import { createLatticeTools } from '@the-lattice-way/service-ai-adapter';
import { MAX_TASKS, TaskStore, createTaskActions } from './capability.ts';

export const ROLES = ['viewer', 'editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type Surface = 'http' | 'cli' | 'mcp' | 'ai';

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Who is calling, and through which surface. Set once per request, read by every layer below it. */
export const caller = new AsyncLocalStorage<{ role: Role; surface: Surface }>();

// admin > editor > viewer: a higher scope satisfies any action that needs a lower one.
const scopes = {
  hierarchy: ['admin', 'editor', 'viewer'],
  relationships: { admin: ['editor'], editor: ['viewer'] },
};

const quietLogger: RuntimeLogger = {
  debug: () => {},
  info: () => {},
  warn: (message, data) => console.warn(message, data ?? ''),
  error: (message, error) => console.error(message, error ?? ''),
};

export type AuditRecord = AuditLogEntry & { surface: Surface | 'unknown' };

/** Keeps the last 50 audit entries in memory, tagged with the surface that made the call. */
class PlaygroundAudit extends AuditMiddleware {
  readonly entries: AuditRecord[] = [];

  async writeAuditLog(entry: AuditLogEntry): Promise<void> {
    this.entries.unshift({ ...entry, surface: caller.getStore()?.surface ?? 'unknown' });
    this.entries.length = Math.min(this.entries.length, 50);
  }
}

/** A fixed-window counter in memory. A real deployment would back this with Redis. */
class PlaygroundRateLimit extends RateLimitMiddleware {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  async checkRateLimit(key: string, limit: number, window: number): Promise<RateLimitResult> {
    const now = Date.now();
    let entry = this.windows.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + window };
      this.windows.set(key, entry);
    }
    entry.count++;
    return {
      allowed: entry.count <= limit,
      current: entry.count,
      limit,
      resetIn: entry.resetAt - now,
      resetAt: new Date(entry.resetAt),
    };
  }
}

export type Workspace = Awaited<ReturnType<typeof createWorkspace>>;

/**
 * One visitor's sandbox: their own task store, runtime, service layer and the
 * four surfaces built on it. Nothing here is shared between visitors.
 */
export async function createWorkspace(id: string) {
  const store = new TaskStore();

  const runtime = new LatticeRuntime({
    logger: quietLogger,
    config: {
      app: { id: 'lattice-playground', version: '1.0.0' },
      scopes,
      surfaces: {},
      experiences: {},
      capabilities: {},
    },
  });
  await runtime.initialize();

  // A gate runs after access checks and before the action. This one caps each sandbox.
  runtime.gates.register({
    id: 'task-quota',
    evaluate: async () => {
      if (store.tasks.size >= MAX_TASKS) {
        throw new GateError(
          `This sandbox holds at most ${MAX_TASKS} tasks. Delete some (as admin) or wait for the daily reset.`,
          'task-quota',
          'QUOTA_REACHED',
          { max: MAX_TASKS },
        );
      }
    },
  });

  const registry = createServiceRegistry({ runtime });
  registry.registerActions(createTaskActions(store));

  const audit = new PlaygroundAudit({ logParams: true });
  const executor = createServiceExecutor({
    registry,
    middleware: [
      new AccessControlMiddleware(new AccessEngine({ scopeHierarchy: scopes })),
      // Ten new tasks a minute per sandbox, whichever surface they come from.
      new PlaygroundRateLimit({
        defaultLimit: 120,
        actionLimits: { 'tasks.createTask': { limit: 10, window: 60_000 } },
      }),
      audit,
    ],
  });

  const userContext = async (): Promise<ServiceUserContext> => ({
    userId: id,
    scope: caller.getStore()?.role ?? 'viewer',
    attributes: {},
  });

  // HTTP: each action becomes a route, e.g. tasks.createTask -> POST /api/tasks/createTask
  const http = createLatticeRoutes({
    registry,
    executor,
    runtime,
    basePath: '/api',
    extractUserContext: userContext,
  });

  // CLI: each action becomes a command, e.g. tasks:createTask --title "Buy milk"
  const cliOutput: string[] = [];
  const cli = createLatticeCli({
    registry,
    executor,
    runtime,
    getUserContext: userContext,
    output: (line) => cliOutput.push(line),
    errorOutput: (line) => cliOutput.push(line),
  });

  // MCP: each action becomes a tool, e.g. lattice_tasks_createTask. A client connects in-process.
  const mcp = createLatticeMcpServer({
    registry,
    executor,
    runtime,
    serverName: 'lattice-playground',
    getUserContext: userContext,
  });

  // AI: the same actions as LLM tool definitions, callable by name.
  const tools = createLatticeTools({ registry, executor, runtime, getUserContext: userContext });

  /**
   * Call an AI tool the way an agent loop would. The AI adapter does not run
   * action gates itself (the HTTP, CLI and MCP adapters do), so run them here.
   */
  async function executeTool(name: string, input: Record<string, unknown>) {
    const tool = tools.getTool(name);
    const action = tool ? registry.getAction(tool.actionId) : undefined;
    if (action?.gates?.length) {
      const ctx = await userContext();
      try {
        await runtime.gates.runGates(action.gates, {
          capabilityId: action.capabilityId ?? '',
          actionId: action.id,
          params: input,
          executionContext: {
            scope: { type: ctx.scope, id: ctx.userId },
            permissions: [],
            userId: ctx.userId,
          },
          registry: runtime,
        });
      } catch (err) {
        if (err instanceof GateError)
          return { success: false, error: `${err.code}: ${err.message}` };
        throw err;
      }
    }
    return tools.execute(name, input);
  }

  return {
    id,
    store,
    runtime,
    registry,
    executor,
    audit,
    http,
    cli,
    cliOutput,
    mcp,
    tools,
    executeTool,
    lastSeen: Date.now(),
  };
}
