import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  LatticeRuntime,
  createServiceExecutor,
  createServiceRegistry,
  type ApiServiceAction,
} from '@the-lattice-way/core';
import { actionToMcpTool, registerToolHandlers } from './tools.js';

const createTask: ApiServiceAction = {
  id: 'tasks.createTask',
  name: 'Create task',
  description: 'Create a task',
  category: 'config' as ApiServiceAction['category'],
  paramsSchema: z.object({
    title: z.string().min(1),
    done: z.boolean().optional(),
    estimate: z.number().default(1),
    labels: z.array(z.string()).optional(),
  }),
  resultSchema: z.any(),
  requiresAuth: false,
  execute: async (params) => params,
};

describe('actionToMcpTool', () => {
  it('keeps the real type of optional and defaulted fields', () => {
    const tool = actionToMcpTool(createTask, 'lattice_tasks_createTask');
    expect(tool.inputSchema).toEqual({
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1 },
        done: { type: 'boolean' },
        estimate: { type: 'number', default: 1 },
        labels: { type: 'array', items: { type: 'string' } },
      },
      required: ['title'],
    });
  });
});

describe('tools/list over MCP', () => {
  it('lists an optional boolean as a boolean', async () => {
    const runtime = new LatticeRuntime({
      logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      config: {
        app: { id: 'mcp-test', version: '1.0.0' },
        scopes: { hierarchy: ['user'], relationships: {} },
        surfaces: {},
        experiences: {},
        capabilities: {},
      },
    });
    const registry = createServiceRegistry({ runtime });
    registry.registerAction(createTask);
    const executor = createServiceExecutor({ registry });

    const server = new Server({ name: 'test', version: '1.0.0' }, { capabilities: { tools: {} } });
    registerToolHandlers(server, registry, executor, runtime);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'lattice_tasks_createTask');
    expect(tool?.inputSchema.properties?.done).toEqual({ type: 'boolean' });
    expect(tool?.inputSchema.required).toEqual(['title']);

    await client.close();
    await server.close();
  });
});
