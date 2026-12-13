import { describe, it, expect } from 'vitest';
import {
  matchesPermission,
  hasPermission,
  isPermitted,
  hasPermissionLevel,
} from './permissions.js';

describe('matchesPermission', () => {
  it('* grants everything', () => {
    expect(matchesPermission('*', 'billing:invoices')).toBe(true);
    expect(matchesPermission('*', 'anything')).toBe(true);
  });

  it('capability:* grants any action in that capability only', () => {
    expect(matchesPermission('billing:*', 'billing:invoices')).toBe(true);
    expect(matchesPermission('billing:*', 'users:list')).toBe(false);
  });

  it('matches an exact capability:action', () => {
    expect(matchesPermission('users:list', 'users:list')).toBe(true);
    expect(matchesPermission('users:list', 'users:delete')).toBe(false);
  });

  it('treats a granted permission without a level as full authority', () => {
    expect(matchesPermission('users:edit', 'users:edit:write')).toBe(true);
    expect(matchesPermission('users:edit', 'users:edit:full')).toBe(true);
  });

  it('compares levels via the ladder when required specifies a level', () => {
    expect(matchesPermission('users:edit:full', 'users:edit:read')).toBe(true);
    expect(matchesPermission('users:edit:write', 'users:edit:write')).toBe(true);
    expect(matchesPermission('users:edit:read', 'users:edit:write')).toBe(false);
  });

  it('a required permission without a level is satisfied by any granted level', () => {
    expect(matchesPermission('users:edit:read', 'users:edit')).toBe(true);
  });
});

describe('hasPermission', () => {
  it('ORs across the granted list', () => {
    expect(hasPermission(['a:read', 'b:write'], 'b:write')).toBe(true);
    expect(hasPermission(['a:read'], 'b:write')).toBe(false);
  });
});

describe('isPermitted (deny wins)', () => {
  it('denies a specific action even under a wildcard allow', () => {
    expect(isPermitted(['*'], ['users:delete'], 'users:delete')).toBe(false);
  });

  it('allows other actions under a wildcard allow with a narrow deny', () => {
    expect(isPermitted(['*'], ['users:delete'], 'users:list')).toBe(true);
  });

  it('allows when held and not denied', () => {
    expect(isPermitted(['users:*'], [], 'users:list')).toBe(true);
    expect(isPermitted(['users:*'], undefined, 'users:list')).toBe(true);
  });

  it('denies when not held at all', () => {
    expect(isPermitted(['users:list'], [], 'users:delete')).toBe(false);
  });
});

describe('hasPermissionLevel', () => {
  it('higher authority satisfies lower requirement', () => {
    expect(hasPermissionLevel('write', 'read')).toBe(true);
    expect(hasPermissionLevel('full', 'write')).toBe(true);
  });
  it('lower authority does not satisfy higher requirement', () => {
    expect(hasPermissionLevel('read', 'write')).toBe(false);
    expect(hasPermissionLevel('none', 'read')).toBe(false);
  });
});
