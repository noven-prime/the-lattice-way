import { describe, it, expect } from 'vitest';
import { LatticeRoleManager } from './LatticeRoleManager.js';
import { InMemoryRoleHandler } from './InMemoryRoleHandler.js';
import { isPermitted } from '../access/permissions.js';

describe('LatticeRoleManager.resolveGrants', () => {
  it('unions allow + deny across a user’s roles, and deny wins', async () => {
    const handler = new InMemoryRoleHandler();
    await handler.createRole({
      id: 'editor',
      name: 'Editor',
      permissions: ['posts:*'],
      scopeType: 'tenant',
    });
    await handler.createRole({
      id: 'restricted',
      name: 'Restricted',
      permissions: [],
      deny: ['posts:delete'],
      scopeType: 'tenant',
    });
    await handler.assignRole({
      userId: 'u1',
      roleId: 'editor',
      scopeId: 't1',
      scopeType: 'tenant',
      grantedBy: 'admin',
    });
    await handler.assignRole({
      userId: 'u1',
      roleId: 'restricted',
      scopeId: 't1',
      scopeType: 'tenant',
      grantedBy: 'admin',
    });

    const mgr = new LatticeRoleManager({ handler });
    const grants = await mgr.resolveGrants('u1', { type: 'tenant', id: 't1' });

    expect(grants.allow).toContain('posts:*');
    expect(grants.deny).toContain('posts:delete');

    // The whole point: the rich grant is actually enforceable.
    expect(isPermitted(grants.allow, grants.deny, 'posts:edit')).toBe(true);
    expect(isPermitted(grants.allow, grants.deny, 'posts:delete')).toBe(false);
  });

  it('resolvePermissions remains allow-only and collapses on *', async () => {
    const handler = new InMemoryRoleHandler();
    await handler.createRole({
      id: 'platform-admin',
      name: 'Platform Admin',
      permissions: ['*'],
      scopeType: 'root',
    });
    await handler.assignRole({
      userId: 'root1',
      roleId: 'platform-admin',
      scopeId: 'global',
      scopeType: 'root',
      grantedBy: 'system',
    });

    const mgr = new LatticeRoleManager({ handler });
    const perms = await mgr.resolvePermissions('root1', { type: 'root', id: 'global' });
    expect(perms).toEqual(['*']);
  });
});
