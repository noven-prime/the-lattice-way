import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import {
  GateError,
  LatticeRuntime,
  createServiceExecutor,
  createServiceRegistry,
  type ApiServiceAction,
} from '@the-lattice-way/core';
import { createLatticeTools } from './tools.js';

function setup(gates: string[] | undefined) {
  const runtime = new LatticeRuntime({
    logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    config: {
      app: { id: 'ai-test', version: '1.0.0' },
      scopes: { hierarchy: ['user'], relationships: {} },
      surfaces: {},
      experiences: {},
      capabilities: {},
    },
  });
  const execute = vi.fn(async (params: { title: string }) => ({ title: params.title }));
  const createTask: ApiServiceAction = {
    id: 'tasks.createTask',
    name: 'Create task',
    description: 'Create a task',
    category: 'config' as ApiServiceAction['category'],
    paramsSchema: z.object({ title: z.string().min(1) }),
    resultSchema: z.any(),
    requiresAuth: false,
    gates,
    execute,
  };
  const registry = createServiceRegistry({ runtime });
  registry.registerAction(createTask);
  const executor = createServiceExecutor({ registry });
  const tools = createLatticeTools({
    registry,
    executor,
    runtime,
    getUserContext: async () => ({
      userId: 'u1',
      scope: 'user',
      attributes: { permissions: ['tasks:*'] },
    }),
  });
  return { runtime, tools, execute };
}

describe('createLatticeTools gates', () => {
  it('runs the action when its gates pass, with the caller as an agent', async () => {
    const { runtime, tools, execute } = setup(['open']);
    const evaluate = vi.fn(async () => {});
    runtime.gates.register({ id: 'open', evaluate });

    const result = await tools.execute('lattice_tasks_createTask', { title: 'a' });

    expect(result).toEqual({ success: true, data: { title: 'a' } });
    expect(execute).toHaveBeenCalledOnce();
    expect(evaluate).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: 'tasks.createTask',
        params: { title: 'a' },
        executionContext: expect.objectContaining({
          userId: 'u1',
          permissions: ['tasks:*'],
          isAgentInvocation: true,
        }),
      }),
    );
  });

  it('refuses the call without executing when a gate rejects it', async () => {
    const { runtime, tools, execute } = setup(['quota']);
    runtime.gates.register({
      id: 'quota',
      evaluate: async () => {
        throw new GateError('Quota reached', 'quota', 'QUOTA_REACHED');
      },
    });

    const result = await tools.execute('lattice_tasks_createTask', { title: 'a' });

    expect(result).toEqual({ success: false, error: 'Quota reached', code: 'GATE_REJECTED' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses the call when a gate id is not registered', async () => {
    const { tools, execute } = setup(['missing']);

    const result = await tools.execute('lattice_tasks_createTask', { title: 'a' });

    expect(result.success).toBe(false);
    expect(result.code).toBe('GATE_REJECTED');
    expect(result.error).toContain('missing');
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs actions that name no gates as before', async () => {
    const { tools, execute } = setup(undefined);

    const result = await tools.execute('lattice_tasks_createTask', { title: 'a' });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('passes the executor error code through on failure', async () => {
    const { tools, execute } = setup(undefined);

    const result = await tools.execute('lattice_tasks_createTask', { title: '' });

    expect(result.success).toBe(false);
    expect(result.code).toBe('PARAMS_VALIDATION_ERROR');
    expect(execute).not.toHaveBeenCalled();
  });
});
