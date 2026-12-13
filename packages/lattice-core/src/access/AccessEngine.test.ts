import { describe, it, expect, beforeEach } from 'vitest';
import { AccessEngine } from './AccessEngine.js';
import type { AccessContext, AccessRequirement, ScopeHierarchy } from './types.js';

const HIERARCHY: ScopeHierarchy = {
  hierarchy: ['system-admin', 'account-admin', 'tenant-admin', 'user', 'guest'],
  relationships: {},
};

function ctx(partial: Partial<AccessContext> = {}): AccessContext {
  return {
    userScope: 'user',
    permissions: [],
    attributes: { user: {}, tenant: {}, session: {}, custom: {} },
    ...partial,
  };
}

describe('AccessEngine.checkAccess', () => {
  let engine: AccessEngine;
  beforeEach(() => {
    engine = new AccessEngine({ scopeHierarchy: HIERARCHY });
  });

  it('grants via scope inheritance (higher scope satisfies lower)', () => {
    const r = engine.checkAccess(ctx({ userScope: 'tenant-admin' }), { scopes: ['user'] });
    expect(r.allowed).toBe(true);
    expect(r.grantedVia).toBe('inherited');
  });

  it('denies when scope is insufficient', () => {
    const r = engine.checkAccess(ctx({ userScope: 'guest' }), { scopes: ['tenant-admin'] });
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('scope_denied');
  });

  it('public short-circuits to allow regardless of scope', () => {
    const r = engine.checkAccess(ctx({ userScope: 'guest' }), { public: true });
    expect(r.allowed).toBe(true);
  });

  it('allows when no scopes are specified (no scope restriction)', () => {
    const r = engine.checkAccess(ctx({ userScope: 'guest' }), {});
    expect(r.allowed).toBe(true);
  });

  // The core gap this work closes:
  it('DENIES when a required permission is missing even though scope passes', () => {
    const r = engine.checkAccess(
      ctx({ userScope: 'system-admin', permissions: ['users:list'] }),
      { scopes: ['user'], permissions: ['users:delete'] }
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('permission_denied');
  });

  it('grants when scope passes and a required permission is held', () => {
    const r = engine.checkAccess(
      ctx({ userScope: 'user', permissions: ['users:delete'] }),
      { scopes: ['user'], permissions: ['users:delete'] }
    );
    expect(r.allowed).toBe(true);
  });

  it('deny list overrides a wildcard allow', () => {
    const r = engine.checkAccess(
      ctx({ permissions: ['*'], deniedPermissions: ['users:delete'] }),
      { permissions: ['users:delete'] }
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe('permission_denied');
  });

  describe('recursive ABAC conditions', () => {
    const ownerOrAdmin: AccessRequirement = {
      scopes: ['user'],
      conditions: {
        or: [
          { userAttr: 'role', eq: 'admin' },
          { userAttr: 'id', eq: '{{ownerId}}' },
        ],
      },
    };

    it('denies a non-owner non-admin', () => {
      const r = engine.checkAccess(
        ctx({
          attributes: {
            user: { role: 'member', id: 'u1' },
            tenant: {},
            session: {},
            custom: {},
            resource: { ownerId: 'u2' },
          },
        }),
        ownerOrAdmin
      );
      expect(r.allowed).toBe(false);
      expect(r.reason).toBe('condition_denied');
    });

    it('allows the resource owner via {{template}} resolution', () => {
      const r = engine.checkAccess(
        ctx({
          attributes: {
            user: { role: 'member', id: 'u2' },
            tenant: {},
            session: {},
            custom: {},
            resource: { ownerId: 'u2' },
          },
        }),
        ownerOrAdmin
      );
      expect(r.allowed).toBe(true);
    });

    it('allows an admin regardless of ownership', () => {
      const r = engine.checkAccess(
        ctx({
          attributes: {
            user: { role: 'admin', id: 'u1' },
            tenant: {},
            session: {},
            custom: {},
            resource: { ownerId: 'u2' },
          },
        }),
        ownerOrAdmin
      );
      expect(r.allowed).toBe(true);
    });

    it('NOT inverts a leaf condition', () => {
      const req: AccessRequirement = { conditions: { not: { userAttr: 'banned', eq: true } } };
      expect(
        engine.checkAccess(
          ctx({ attributes: { user: { banned: true }, tenant: {}, session: {}, custom: {} } }),
          req
        ).allowed
      ).toBe(false);
      expect(
        engine.checkAccess(
          ctx({ attributes: { user: { banned: false }, tenant: {}, session: {}, custom: {} } }),
          req
        ).allowed
      ).toBe(true);
    });
  });

  it('still supports the legacy flat condition array (AND)', () => {
    const req: AccessRequirement = {
      scopes: ['user'],
      conditions: [{ attribute: 'tenant.plan', operator: 'in', value: ['pro', 'enterprise'] }],
    };
    expect(
      engine.checkAccess(
        ctx({ attributes: { user: {}, tenant: { plan: 'pro' }, session: {}, custom: {} } }),
        req
      ).allowed
    ).toBe(true);
    expect(
      engine.checkAccess(
        ctx({ attributes: { user: {}, tenant: { plan: 'free' }, session: {}, custom: {} } }),
        req
      ).allowed
    ).toBe(false);
  });
});
