import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { parseArgs } from '@the-lattice-way/service-cli-adapter';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { DAILY_TOKEN_BUDGET, budgetFor, resetBudgets, runAssistant } from './assistant.ts';
import { MAX_TASKS } from './capability.ts';
import { MAX_SUBSCRIPTIONS, createSubscriptions } from './subscriptions.ts';
import {
  ROLES,
  caller,
  createWorkspace,
  isRole,
  type Role,
  type Surface,
  type Workspace,
} from './workspace.ts';

const PORT = Number(process.env.PORT ?? 3002);
/** Set TRUST_PROXY=1 behind a reverse proxy, so per-IP limits use X-Forwarded-For. */
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
/** Where "The Lattice Way" in the header links to, e.g. the marketing site. Optional. */
const SITE_URL = /^https?:\/\//.test(process.env.SITE_URL ?? '') ? process.env.SITE_URL : undefined;
/** Oldest sandboxes are dropped beyond this many, to bound memory. */
const MAX_SANDBOXES = Number(process.env.MAX_SANDBOXES ?? 300);

// ---------------------------------------------------------------------------
// Sandboxes: one per visitor, all wiped at 00:00 UTC.

const sandboxes = new Map<string, Workspace>();
const mcpClients = new WeakMap<Workspace, Promise<Client>>();

const subscriptions = createSubscriptions((id) => sandboxes.get(id)?.store.list());
await subscriptions.start();

async function createSandbox(): Promise<Workspace> {
  while (sandboxes.size >= MAX_SANDBOXES) {
    let oldest: Workspace | undefined;
    for (const ws of sandboxes.values()) if (!oldest || ws.lastSeen < oldest.lastSeen) oldest = ws;
    if (!oldest) break;
    await dropSandbox(oldest);
  }
  const ws = await createWorkspace(`sb_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`);
  sandboxes.set(ws.id, ws);
  return ws;
}

async function dropSandbox(ws: Workspace) {
  sandboxes.delete(ws.id);
  await subscriptions.drop(ws.id);
  const client = mcpClients.get(ws);
  if (client) (await client).close().catch(() => {});
}

function nextResetAt(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

function scheduleDailyReset() {
  const delay = nextResetAt().getTime() - Date.now();
  setTimeout(async () => {
    for (const ws of [...sandboxes.values()]) await dropSandbox(ws);
    await subscriptions.dropAll();
    resetBudgets();
    console.log(`Daily reset done at ${new Date().toISOString()}`);
    scheduleDailyReset();
  }, delay + 1_000).unref();
}
scheduleDailyReset();

/** An MCP client connected to this sandbox's MCP server over an in-memory transport. */
function mcpClient(ws: Workspace): Promise<Client> {
  let client = mcpClients.get(ws);
  if (!client) {
    client = (async () => {
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await ws.mcp.getServer().connect(serverSide);
      const c = new Client({ name: 'playground-ui', version: '1.0.0' });
      await c.connect(clientSide);
      return c;
    })();
    mcpClients.set(ws, client);
  }
  return client;
}

// ---------------------------------------------------------------------------
// Abuse limits: a per-IP request budget and a cap on new sandboxes.

function fixedWindow(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, windowMs).unref();
  return (key: string) => {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    return entry.count <= limit;
  };
}

const requestsPerIp = fixedWindow(240, 60_000);
const sandboxesPerIp = fixedWindow(20, 60 * 60_000);

function clientIp(c: Context): string {
  if (TRUST_PROXY) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  return getConnInfo(c).remote.address ?? 'unknown';
}

function fail(c: Context, status: 400 | 404 | 410 | 422 | 429, code: string, message: string) {
  return c.json({ success: false, error: { code, message } }, status);
}

// ---------------------------------------------------------------------------
// App

type Env = { Variables: { ws: Workspace; role: Role } };
const app = new Hono<Env>();

app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      fontSrc: ['https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
    },
  }),
);

app.get('/healthz', (c) => c.json({ ok: true, sandboxes: sandboxes.size }));

app.use('/play/*', bodyLimit({ maxSize: 8 * 1024 }));
app.use('/api/*', bodyLimit({ maxSize: 8 * 1024 }));
app.use('/play/*', async (c, next) => {
  if (!requestsPerIp(clientIp(c)))
    return fail(c, 429, 'TOO_MANY_REQUESTS', 'Slow down a little and try again in a minute.');
  await next();
});
app.use('/api/*', async (c, next) => {
  if (!requestsPerIp(clientIp(c)))
    return fail(c, 429, 'TOO_MANY_REQUESTS', 'Slow down a little and try again in a minute.');
  await next();
});

app.get('/play/status', (c) =>
  c.json({
    nextResetAt: nextResetAt().toISOString(),
    siteUrl: SITE_URL,
    roles: ROLES,
    limits: {
      tasks: MAX_TASKS,
      subscriptions: MAX_SUBSCRIPTIONS,
      tokens: DAILY_TOKEN_BUDGET,
      createPerMinute: 10,
    },
  }),
);

app.post('/play/sandbox', async (c) => {
  if (!sandboxesPerIp(clientIp(c)))
    return fail(
      c,
      429,
      'TOO_MANY_SANDBOXES',
      'Too many new sandboxes from this address. Try again later.',
    );
  const ws = await createSandbox();
  return c.json({ id: ws.id, nextResetAt: nextResetAt().toISOString() });
});

/** Every other playground and API call names its sandbox and the role to act as. */
const withSandbox = (surface: Surface) => async (c: Context<Env>, next: () => Promise<void>) => {
  const ws = sandboxes.get(c.req.header('x-sandbox') ?? '');
  if (!ws)
    return fail(
      c,
      410,
      'SANDBOX_EXPIRED',
      'This sandbox no longer exists (the playground resets daily). Start a new one.',
    );
  ws.lastSeen = Date.now();
  const roleHeader = c.req.header('x-role');
  const role: Role = isRole(roleHeader) ? roleHeader : 'viewer';
  c.set('ws', ws);
  c.set('role', role);
  await caller.run({ role, surface }, next);
};

// HTTP surface: the Hono adapter's own routes, per sandbox.
app.all('/api/*', withSandbox('http'), (c) => c.var.ws.http.fetch(c.req.raw));

app.delete('/play/sandbox', withSandbox('http'), async (c) => {
  await dropSandbox(c.var.ws);
  return c.json({ success: true });
});

// CLI surface: run one command line through the CLI adapter and return what it printed.
app.post('/play/cli', withSandbox('cli'), async (c) => {
  const body = z
    .object({ line: z.string().min(1).max(300) })
    .safeParse(await c.req.json().catch(() => ({})));
  if (!body.success)
    return fail(c, 400, 'BAD_REQUEST', 'Send { line: string } of up to 300 characters.');
  const tokens = tokenize(body.data.line.replace(/^\s*lattice\s+/, ''));
  const { command, args, options } = parseArgs(tokens);
  const ws = c.var.ws;
  if (!command || command === 'help') return c.json({ output: ws.cli.getHelp(), exitCode: 0 });
  ws.cliOutput.length = 0;
  const result = await ws.cli.execute(command, args, options);
  return c.json({ output: ws.cliOutput.join('\n'), exitCode: result.exitCode });
});

// MCP surface: a real MCP client talks to the sandbox's MCP server in-process.
app.post('/play/mcp', withSandbox('mcp'), async (c) => {
  const body = z
    .discriminatedUnion('method', [
      z.object({ method: z.literal('tools/list') }),
      z.object({
        method: z.literal('tools/call'),
        name: z.string().max(100),
        arguments: z.record(z.unknown()).default({}),
      }),
    ])
    .safeParse(await c.req.json().catch(() => ({})));
  if (!body.success)
    return fail(
      c,
      400,
      'BAD_REQUEST',
      "Send { method: 'tools/list' } or { method: 'tools/call', name, arguments }.",
    );
  const client = await mcpClient(c.var.ws);
  const request =
    body.data.method === 'tools/list'
      ? { jsonrpc: '2.0', method: 'tools/list', params: {} }
      : {
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { name: body.data.name, arguments: body.data.arguments },
        };
  const result =
    body.data.method === 'tools/list'
      ? await client.listTools()
      : await client.callTool({ name: body.data.name, arguments: body.data.arguments });
  return c.json({ request, response: { jsonrpc: '2.0', result } });
});

// AI surface: the actions as tool definitions, in each provider's format.
app.get('/play/tools', withSandbox('ai'), (c) => {
  const format = c.req.query('format');
  const valid = format === 'openai' || format === 'anthropic' || format === 'generic';
  return c.json({ tools: c.var.ws.tools.toApiFormat(valid ? format : 'anthropic') });
});

app.post('/play/assistant', withSandbox('ai'), async (c) => {
  const body = z
    .object({ prompt: z.string().trim().min(1).max(200) })
    .safeParse(await c.req.json().catch(() => ({})));
  if (!body.success)
    return fail(c, 400, 'BAD_REQUEST', 'Send { prompt: string } of up to 200 characters.');
  return c.json(await runAssistant(c.var.ws, body.data.prompt));
});

app.get('/play/assistant/budget', withSandbox('ai'), (c) => c.json(budgetFor(c.var.ws.id)));

// Subscriptions
const subscriptionInput = z.object({
  condition: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('task-count-at-least'),
      count: z.number().int().min(1).max(MAX_TASKS),
    }),
    z.object({ type: z.literal('task-completed'), match: z.string().max(60).default('') }),
  ]),
  delivery: z.object({ mode: z.enum(['once', 'edge', 'level']) }),
  expiration: z.discriminatedUnion('type', [
    z.object({ type: z.literal('never') }),
    z.object({ type: z.literal('count'), value: z.number().int().min(1).max(20) }),
  ]),
});

app.get('/play/subscriptions', withSandbox('http'), async (c) =>
  c.json({
    subscriptions: await subscriptions.list(c.var.ws.id),
    notifications: subscriptions.feed(c.var.ws.id),
  }),
);

app.post('/play/subscriptions', withSandbox('http'), async (c) => {
  const body = subscriptionInput.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success)
    return fail(c, 400, 'BAD_REQUEST', body.error.issues[0]?.message ?? 'Invalid subscription.');
  try {
    return c.json({ subscription: await subscriptions.subscribe(c.var.ws.id, body.data) });
  } catch (err) {
    return fail(c, 422, 'LIMIT_REACHED', (err as Error).message);
  }
});

app.delete('/play/subscriptions/:id', withSandbox('http'), async (c) => {
  await subscriptions.unsubscribe(c.var.ws.id, c.req.param('id') ?? '');
  return c.json({ success: true });
});

// Audit log: every action call, whichever surface it came through.
app.get('/play/audit', withSandbox('http'), (c) => c.json({ entries: c.var.ws.audit.entries }));

// The playground UI. Small, unversioned files, so browsers revalidate them after each deploy.
app.use('/*', async (c, next) => {
  await next();
  if (c.res.ok && !c.res.headers.has('cache-control'))
    c.res.headers.set('cache-control', 'no-cache');
});
app.use('/*', serveStatic({ root: './public' }));

serve({ fetch: app.fetch, port: PORT }, () => {
  console.log(`Lattice playground on http://localhost:${PORT} (resets daily at 00:00 UTC)`);
});

/** Split a command line on spaces, keeping "quoted strings" together. */
function tokenize(line: string): string[] {
  const tokens: string[] = [];
  const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
  for (const m of line.matchAll(re))
    tokens.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : (m[2] ?? m[3] ?? ''));
  return tokens;
}
