import { describe, it, expect } from 'vitest';
import { ActionRegistry } from './ActionRegistry.js';
import type { ActionRegistryEvent } from './ActionRegistry.js';
import type { ActionDefinition } from './types.js';
import { AccessEngine } from '../access/AccessEngine.js';
import type { ScopeHierarchy } from '../access/types.js';

const HIERARCHY: ScopeHierarchy = {
  hierarchy: ['admin', 'user', 'guest'],
  relationships: {},
};

function makeRegistry(defaultDeny = false): ActionRegistry {
  const accessEngine = new AccessEngine({ scopeHierarchy: HIERARCHY });
  return new ActionRegistry({ accessEngine, defaultDeny, validateParams: false });
}

const echo: ActionDefinition<unknown, unknown> = {
  id: 'echo',
  name: 'Echo',
  description: 'echo',
  execute: async () => ({ ok: true }),
};

describe('ActionRegistry access enforcement', () => {
  it('is permissive by default: an action with no access policy runs', async () => {
    const reg = makeRegistry(false);
    reg.register('demo', [echo]);
    const res = await reg.execute({
      actionId: 'demo:echo',
      params: {},
      user: { id: 'u', scope: 'guest', attributes: {} },
    });
    expect(res.success).toBe(true);
  });

  it('default-deny: an action with no access policy is denied', async () => {
    const reg = makeRegistry(true);
    reg.register('demo', [echo]);
    const res = await reg.execute({
      actionId: 'demo:echo',
      params: {},
      user: { id: 'u', scope: 'admin', attributes: {} },
    });
    expect(res.success).toBe(false);
    expect(res.error?.code).toBe('ACCESS_DENIED');
  });

  it('default-deny: an explicitly public action still runs', async () => {
    const reg = makeRegistry(true);
    reg.register('demo', [{ ...echo, access: { public: true } }]);
    const res = await reg.execute({
      actionId: 'demo:echo',
      params: {},
      user: { id: 'u', scope: 'guest', attributes: {} },
    });
    expect(res.success).toBe(true);
  });

  it('enforces a required permission even when scope passes', async () => {
    const reg = makeRegistry(false);
    reg.register('users', [
      { ...echo, id: 'delete', access: { scopes: ['user'], permissions: ['users:delete'] } },
    ]);

    const denied = await reg.execute({
      actionId: 'users:delete',
      params: {},
      user: { id: 'u', scope: 'admin', attributes: {}, permissions: ['users:list'] },
    });
    expect(denied.success).toBe(false);
    expect(denied.error?.code).toBe('ACCESS_DENIED');

    const allowed = await reg.execute({
      actionId: 'users:delete',
      params: {},
      user: { id: 'u', scope: 'admin', attributes: {}, permissions: ['users:delete'] },
    });
    expect(allowed.success).toBe(true);
  });

  it('honors a per-caller deny over a wildcard allow', async () => {
    const reg = makeRegistry(false);
    reg.register('users', [{ ...echo, id: 'delete', access: { permissions: ['users:delete'] } }]);
    const res = await reg.execute({
      actionId: 'users:delete',
      params: {},
      user: {
        id: 'u',
        scope: 'admin',
        attributes: {},
        permissions: ['*'],
        deniedPermissions: ['users:delete'],
      },
    });
    expect(res.success).toBe(false);
  });

  it('emits an access_decision event with the reason and user id', async () => {
    const reg = makeRegistry(false);
    reg.register('users', [{ ...echo, id: 'delete', access: { permissions: ['users:delete'] } }]);
    const events: ActionRegistryEvent[] = [];
    reg.subscribe((e) => events.push(e));

    await reg.execute({
      actionId: 'users:delete',
      params: {},
      user: { id: 'u7', scope: 'admin', attributes: {}, permissions: [] },
    });

    const decision = events.find((e) => e.type === 'access_decision');
    expect(decision).toMatchObject({
      type: 'access_decision',
      allowed: false,
      reason: 'permission_denied',
      userId: 'u7',
    });
  });
});
