import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  LatticeRuntime,
  createServiceExecutor,
  createServiceRegistry,
  type ApiServiceAction,
} from '@the-lattice-way/core';
import { createLatticeRoutes } from './routes.js';

const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeApp(extraActions: ApiServiceAction[] = []) {
  const runtime = new LatticeRuntime({
    logger: quiet,
    config: {
      app: { id: 'hono-test', version: '1.0.0' },
      scopes: { hierarchy: ['user'], relationships: {} },
      surfaces: {},
      experiences: {},
      capabilities: {},
    },
  });
  const registry = createServiceRegistry({ runtime });
  const create: ApiServiceAction = {
    id: 'tasks.create',
    name: 'Create task',
    description: 'Create a task',
    category: 'config' as ApiServiceAction['category'],
    paramsSchema: z.object({ title: z.string().min(1) }),
    resultSchema: z.any(),
    requiresAuth: false,
    execute: async (params) => ({ title: (params as { title: string }).title }),
  };
  const fails: ApiServiceAction = {
    id: 'tasks.explode',
    name: 'Explode',
    description: 'Always throws',
    category: 'config' as ApiServiceAction['category'],
    paramsSchema: z.object({}),
    resultSchema: z.any(),
    requiresAuth: false,
    execute: async () => {
      throw new Error('boom');
    },
  };
  for (const action of [create, fails, ...extraActions]) registry.registerAction(action);
  const executor = createServiceExecutor({ registry });
  return createLatticeRoutes({ registry, executor, runtime, basePath: '/api' });
}

async function post(app: ReturnType<typeof makeApp>, path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('createLatticeRoutes status codes', () => {
  it('returns 200 for a successful action', async () => {
    const res = await post(makeApp(), '/api/tasks/create', { title: 'Write tests' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { title: 'Write tests' } });
  });

  it('returns 400 when params fail validation', async () => {
    const res = await post(makeApp(), '/api/tasks/create', {});
    expect(res.status).toBe(400);
    const body = (await res.json()) as { success: boolean; error: { code: string; message: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('PARAMS_VALIDATION_ERROR');
    expect(body.error.message).toContain('title');
  });

  it('returns 403 when access control denies the call', async () => {
    const runtime = new LatticeRuntime({
      logger: quiet,
      config: {
        app: { id: 'hono-test', version: '1.0.0' },
        scopes: { hierarchy: ['user', 'admin'], relationships: {} },
        surfaces: {},
        experiences: {},
        capabilities: {},
      },
    });
    const registry = createServiceRegistry({ runtime });
    registry.registerAction({
      id: 'tasks.purge',
      name: 'Purge',
      description: 'Admin only',
      category: 'config' as ApiServiceAction['category'],
      paramsSchema: z.object({}),
      resultSchema: z.any(),
      requiresAuth: false,
      execute: async () => ({ purged: true }),
    });
    const executor = createServiceExecutor({
      registry,
      middleware: [
        {
          id: 'deny-all',
          name: 'Deny all',
          priority: 1,
          before: async () => ({
            continue: false,
            error: Object.assign(new Error('Access denied'), { code: 'ACCESS_DENIED' }),
          }),
        },
      ],
    });
    const app = createLatticeRoutes({ registry, executor, runtime, basePath: '/api' });
    const res = await post(app, '/api/tasks/purge', {});
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ACCESS_DENIED');
  });

  it('still returns 500 when the action itself throws', async () => {
    const res = await post(makeApp(), '/api/tasks/explode', {});
    expect(res.status).toBe(500);
    const body = (await res.json()) as { success: boolean; error: { code: string; message: string } };
    expect(body.success).toBe(false);
  });
});
