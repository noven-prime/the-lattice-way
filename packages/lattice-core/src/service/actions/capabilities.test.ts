import { describe, it, expect } from 'vitest';
import { LatticeRuntime } from '../../runtime/LatticeRuntime.js';
import { createServiceRegistry } from '../ServiceRegistry.js';
import { createServiceExecutor } from '../ServiceExecutor.js';
import { capabilitiesActions } from './capabilities.js';
import { auditActions } from './audit.js';
import type { CapabilityManifest } from '../../mount/types.js';
import type { ServiceContext } from '../types.js';

const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

async function setup() {
  const runtime = new LatticeRuntime({
    logger: quiet,
    config: {
      app: { id: 'svc', version: '1.0.0' },
      scopes: { hierarchy: ['user', 'admin'], relationships: {} },
      surfaces: {},
      experiences: {},
      capabilities: { orders: { enabled: true }, reports: { enabled: false } },
    },
  });
  await runtime.initialize();
  for (const id of ['orders', 'reports']) {
    runtime.registerCapability({
      id,
      name: id,
      description: id,
      version: '1.0.0',
      surfaces: { allowed: '*' },
      experiences: { allowed: '*' },
      actions: [],
    } as CapabilityManifest);
  }
  const registry = createServiceRegistry({ runtime });
  for (const action of [...capabilitiesActions, ...auditActions]) registry.registerAction(action);
  const executor = createServiceExecutor({ registry });

  const run = async (actionId: string, params: unknown, tenantId?: string) => {
    const context: ServiceContext = {
      userContext: { userId: 'admin-1', scope: 'admin', attributes: {}, ...(tenantId ? { tenantId } : {}) },
      requestId: 'r',
      runtime,
      data: new Map(),
      startTime: Date.now(),
    };
    const result = await executor.execute({ actionId, params, context });
    if (!result.success) throw new Error(`${result.error?.code}: ${result.error?.message}`);
    return result.data as any;
  };
  return { run };
}

describe('capability service actions', () => {
  it('report the stored enabled state instead of always true', async () => {
    const { run } = await setup();

    let list = await run('capabilities.list', {});
    expect(list.capabilities.map((c: any) => [c.id, c.enabled])).toEqual([
      ['orders', true],
      ['reports', false],
    ]);

    await run('capabilities.setEnabled', { capabilityId: 'orders', enabled: false });
    await run('capabilities.setEnabled', { capabilityId: 'reports', enabled: true, tenantId: 'acme' });

    expect((await run('capabilities.get', { capabilityId: 'orders' })).enabled).toBe(false);
    expect((await run('capabilities.get', { capabilityId: 'reports' })).enabled).toBe(false);
    expect((await run('capabilities.get', { capabilityId: 'reports' }, 'acme')).enabled).toBe(true);

    list = await run('capabilities.list', { enabledOnly: true }, 'acme');
    expect(list.capabilities.map((c: any) => c.id)).toEqual(['reports']);
    expect(list.total).toBe(1);
  });

  it('audit.getLog returns the changes made through setEnabled', async () => {
    const { run } = await setup();
    await run('capabilities.setEnabled', { capabilityId: 'orders', enabled: false });

    const log = await run('audit.getLog', { category: 'capability' });
    expect(log.hasMore).toBe(false);
    expect(log.total).toBe(1);
    expect(log.entries[0]).toMatchObject({
      userId: 'admin-1',
      category: 'capability',
      action: 'set',
      entityId: 'orders.enabled',
      newValue: false,
    });
    expect(typeof log.entries[0].timestamp).toBe('string');
  });
});
