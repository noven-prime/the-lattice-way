import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type {
  ApiServiceAction,
  ServiceRegistry,
  ServiceExecutor,
  LatticeRuntime,
} from '@the-lattice-way/core';
import {
  createLatticeCliSuite,
  createLatticeToolSuite,
  createLatticeMcpSuite,
  createLatticeRouteSuite,
  assertValidNamespaces,
  type LatticeMountedApp,
} from './index.js';

/**
 * A lightweight mounted app whose executor echoes its namespace, so every
 * surface test can assert that a call routed to the *correct* app's backend.
 */
function makeApp(namespace: string): LatticeMountedApp {
  const mkAction = (id: string, readOnly: boolean): ApiServiceAction => ({
    id,
    name: id,
    description: `${id} on ${namespace}`,
    category: 'config' as ApiServiceAction['category'],
    paramsSchema: z.object({ x: z.string().optional() }),
    resultSchema: z.any(),
    readOnly,
    execute: async () => ({}),
  });

  const actions = [mkAction('config.get', true), mkAction('config.set', false)];

  const registry = {
    getAllActions: () => actions,
    getActionsByCategory: (category: string) => actions.filter((a) => a.category === category),
    getAction: (id: string) => actions.find((a) => a.id === id),
    hasAction: (id: string) => actions.some((a) => a.id === id),
  } as unknown as ServiceRegistry;

  const executor = {
    execute: async ({ actionId, params }: { actionId: string; params: unknown }) => {
      if (!actions.some((a) => a.id === actionId)) {
        return { success: false, error: { code: 'ACTION_NOT_FOUND', message: 'not found' } };
      }
      return { success: true, data: { ns: namespace, actionId, params } };
    },
  } as unknown as ServiceExecutor;

  const runtime = { gates: { runGates: async () => {} } } as unknown as LatticeRuntime;

  return { namespace, registry, executor, runtime };
}

const apps = () => [makeApp('alpha'), makeApp('beta')];

describe('namespace validation', () => {
  it('rejects duplicate namespaces', () => {
    expect(() => assertValidNamespaces([makeApp('alpha'), makeApp('alpha')])).toThrow(/Duplicate/);
  });

  it('rejects identifier-unsafe namespaces', () => {
    expect(() => assertValidNamespaces([makeApp('has.dot')])).toThrow(/Invalid/);
    expect(() => assertValidNamespaces([makeApp('has space')])).toThrow(/Invalid/);
    expect(() => assertValidNamespaces([makeApp('')])).toThrow(/Invalid/);
  });

  it('accepts a single app (suite of one)', () => {
    expect(() => assertValidNamespaces([makeApp('solo')])).not.toThrow();
  });
});

describe('CLI suite', () => {
  it('namespaces every app command and routes to the owning app', async () => {
    const cli = createLatticeCliSuite({ apps: apps() });

    const names = cli.listCommands().map((c) => c.name).sort();
    expect(names).toEqual([
      'alpha:config:get',
      'alpha:config:set',
      'beta:config:get',
      'beta:config:set',
    ]);

    const result = await cli.execute('beta:config:set', { x: 'hi' }, { quiet: true });
    expect(result.success).toBe(true);
    expect((result.data as { ns: string }).ns).toBe('beta');
  });

  it('reports unknown commands', async () => {
    const cli = createLatticeCliSuite({ apps: apps(), errorOutput: () => {} });
    const result = await cli.execute('ghost:config:get', {}, { quiet: true });
    expect(result.success).toBe(false);
    expect(result.exitCode).toBe(1);
  });

  it('works as a suite of one (single-app parity)', async () => {
    const cli = createLatticeCliSuite({ apps: [makeApp('solo')] });
    const result = await cli.execute('solo:config:get', { x: '1' }, { quiet: true });
    expect((result.data as { ns: string }).ns).toBe('solo');
  });
});

describe('AI tool suite', () => {
  it('prefixes tools by namespace and routes execution', async () => {
    const tools = createLatticeToolSuite({ apps: apps() });

    const names = tools.definitions.map((d) => d.name).sort();
    expect(names).toEqual([
      'alpha_config_get',
      'alpha_config_set',
      'beta_config_get',
      'beta_config_set',
    ]);

    const res = await tools.execute('beta_config_set', { x: 'hi' });
    expect(res.success).toBe(true);
    expect((res.data as { ns: string }).ns).toBe('beta');

    expect(await tools.execute('nope', {})).toMatchObject({ success: false });
  });

  it('emits anthropic-format tool schemas across all apps', () => {
    const tools = createLatticeToolSuite({ apps: apps() });
    const anthropic = tools.toApiFormat('anthropic') as Array<{ name: string; input_schema: unknown }>;
    expect(anthropic).toHaveLength(4);
    expect(anthropic[0]).toHaveProperty('input_schema');
  });
});

describe('MCP suite', () => {
  it('exposes namespaced tools and dispatches calls to the owning app', async () => {
    const suite = createLatticeMcpSuite({ apps: apps() });
    const server = suite.getServer();

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: {} });
    await client.connect(clientTransport);

    const { tools } = await client.listTools();
    const toolNames = tools.map((t) => t.name).sort();
    expect(toolNames).toContain('alpha_config_get');
    expect(toolNames).toContain('beta_config_set');

    const call = await client.callTool({ name: 'beta_config_set', arguments: { x: 'hi' } });
    const content = call.content as Array<{ type: string; text: string }>;
    const payload = JSON.parse(content[0].text) as { ns: string };
    expect(payload.ns).toBe('beta');

    const unknown = await client.callTool({ name: 'ghost_tool', arguments: {} });
    expect(unknown.isError).toBe(true);

    await client.close();
    await suite.stop();
  });
});

describe('HTTP route suite', () => {
  it('mounts each app under its namespace and lists namespaces', async () => {
    const app = createLatticeRouteSuite({ apps: apps() });

    const getRes = await app.request('/api/lattice/alpha/config/get?x=1');
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { success: boolean; data: { ns: string } };
    expect(getBody.success).toBe(true);
    expect(getBody.data.ns).toBe('alpha');

    const postRes = await app.request('/api/lattice/beta/config/set', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ x: 'hi' }),
    });
    const postBody = (await postRes.json()) as { data: { ns: string } };
    expect(postBody.data.ns).toBe('beta');

    const nsRes = await app.request('/api/lattice/namespaces');
    const nsBody = (await nsRes.json()) as { data: { total: number; namespaces: Array<{ namespace: string }> } };
    expect(nsBody.data.total).toBe(2);
    expect(nsBody.data.namespaces.map((n) => n.namespace).sort()).toEqual(['alpha', 'beta']);
  });
});
