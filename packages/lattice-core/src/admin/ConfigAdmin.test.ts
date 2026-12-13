import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryPersistenceProvider } from '../persistence/types.js';
import type { LatticeConfig } from '../config/types.js';
import type { CapabilityManifest } from '../mount/types.js';
import {
  ConfigAdmin,
  ConfigAdminError,
  parseScope,
  formatScope,
  parseCapabilityEntityId,
  diffConfigValues,
} from './ConfigAdmin.js';

const config: LatticeConfig = {
  app: { id: 'shop', version: '1.0.0' },
  scopes: { hierarchy: ['root', 'tenant', 'user'], relationships: {} },
  surfaces: { web: { id: 'web', name: 'Web' } },
  experiences: {},
  capabilities: {
    orders: {
      enabled: true,
      features: { export: { enabled: false } },
      settings: { pageSize: 25 },
    },
    analytics: { enabled: false },
  },
} as unknown as LatticeConfig;

const manifests = [
  {
    id: 'orders',
    name: 'Order Management',
    description: 'Manage orders',
    version: '1.2.0',
    surfaces: { allowed: '*' },
    experiences: { allowed: '*' },
    actions: [{ id: 'list', name: 'List orders', execute: async () => [] }],
    features: [
      { id: 'export', name: 'Export orders', description: 'CSV export' },
      { id: 'refunds', name: 'Refunds', description: 'Issue refunds' },
    ],
  },
] as unknown as CapabilityManifest[];

let persistence: InMemoryPersistenceProvider;
let admin: ConfigAdmin;

beforeEach(async () => {
  persistence = new InMemoryPersistenceProvider();
  await persistence.initialize();
  admin = new ConfigAdmin({ config, persistence, manifests });
});

describe('scopes and keys', () => {
  it('parses and formats scopes', () => {
    expect(parseScope(undefined)).toEqual({ global: true });
    expect(parseScope('global')).toEqual({ global: true });
    expect(parseScope('tenant:acme')).toEqual({ global: false, tenantId: 'acme' });
    expect(parseScope('user:bob')).toEqual({ global: false, userId: 'bob' });
    expect(parseScope('tenant:acme/user:bob')).toEqual({ global: false, tenantId: 'acme', userId: 'bob' });
    expect(formatScope(parseScope('tenant:acme/user:bob'))).toBe('tenant:acme/user:bob');
    expect(() => parseScope('team:x')).toThrow(ConfigAdminError);
    expect(() => parseScope('tenant:')).toThrow(ConfigAdminError);
  });

  it('reads capability ids that contain dots and slashes', () => {
    expect(parseCapabilityEntityId('@myorg/orders.v2.enabled')).toEqual({
      capabilityId: '@myorg/orders.v2',
      part: { kind: 'enabled' },
    });
    expect(parseCapabilityEntityId('orders.features.export.enabled')).toEqual({
      capabilityId: 'orders',
      part: { kind: 'feature', featureId: 'export' },
    });
    expect(parseCapabilityEntityId('orders.nothing')).toBeNull();
  });
});

describe('reading', () => {
  it('lists capabilities with defaults from the config file and manifests', async () => {
    const caps = await admin.listCapabilities();
    expect(caps.map((c) => [c.id, c.enabled, c.source])).toEqual([
      ['analytics', false, 'defaults'],
      ['orders', true, 'defaults'],
    ]);
    const orders = caps.find((c) => c.id === 'orders')!;
    expect(orders.name).toBe('Order Management');
    expect(orders.version).toBe('1.2.0');
    expect(orders.features).toEqual([
      { id: 'export', name: 'Export orders', description: 'CSV export', enabled: false, source: 'defaults' },
      { id: 'refunds', name: 'Refunds', description: 'Issue refunds', enabled: true, source: 'defaults' },
    ]);
    expect(orders.settings).toEqual({ pageSize: 25 });
    expect(orders.actions).toEqual([{ id: 'list', name: 'List orders', aiEnabled: false }]);
    expect(orders.declaredIn).toEqual(['config', 'manifest']);
  });

  it('applies user, then tenant, then global overrides', async () => {
    await admin.setCapabilityEnabled('analytics', true, { actor: 'ops' });
    await admin.setCapabilityEnabled('analytics', false, { scope: parseScope('tenant:acme'), actor: 'ops' });
    await admin.setCapabilityEnabled('analytics', true, { scope: parseScope('user:bob'), actor: 'ops' });

    expect((await admin.getCapability('analytics'))!.source).toBe('global');
    expect(await admin.isCapabilityEnabled('analytics')).toBe(true);
    expect(await admin.isCapabilityEnabled('analytics', parseScope('tenant:acme'))).toBe(false);
    expect(await admin.isCapabilityEnabled('analytics', parseScope('tenant:other'))).toBe(true);

    const bobInAcme = await admin.getCapability('analytics', parseScope('tenant:acme/user:bob'));
    expect(bobInAcme).toMatchObject({ enabled: true, source: 'user:bob' });
  });

  it('shows overrides at one scope or the merged view', async () => {
    await admin.setFeatureEnabled('orders', 'export', true, { scope: parseScope('tenant:acme') });

    expect(await admin.view({ scope: parseScope('tenant:acme') })).toEqual([
      { key: 'capability:orders.features.export.enabled', value: true, source: 'tenant:acme' },
    ]);
    expect(await admin.view({ scope: parseScope('global') })).toEqual([]);

    const merged = await admin.view({ scope: parseScope('tenant:acme'), merged: true, entity: 'capability:orders' });
    expect(merged).toEqual([
      { key: 'capability:orders.enabled', value: true, source: 'defaults' },
      { key: 'capability:orders.features.export.enabled', value: true, source: 'tenant:acme' },
      { key: 'capability:orders.features.refunds.enabled', value: true, source: 'defaults' },
      { key: 'capability:orders.settings.pageSize', value: 25, source: 'defaults' },
    ]);
  });

  it('rejects unknown capabilities and features', async () => {
    await expect(admin.setCapabilityEnabled('nope', true)).rejects.toMatchObject({ code: 'CAPABILITY_NOT_FOUND' });
    await expect(admin.setFeatureEnabled('orders', 'nope', true)).rejects.toMatchObject({ code: 'FEATURE_NOT_FOUND' });
    expect(await admin.getCapability('nope')).toBeNull();
  });
});

describe('writing and the audit log', () => {
  it('records every change with the previous value', async () => {
    await admin.setCapabilityEnabled('orders', false, { actor: 'alice', reason: 'maintenance' });
    await admin.setCapabilityEnabled('orders', true, { actor: 'alice' });
    await admin.clearValue('capability:orders.enabled', { actor: 'bob' });

    const log = await admin.getAuditLog();
    expect(log.supported).toBe(true);
    expect(log.entries.map((e) => [e.action, e.userId, e.previousValue, e.newValue])).toEqual([
      ['delete', 'bob', true, undefined],
      ['set', 'alice', false, true],
      ['set', 'alice', undefined, false],
    ]);
    expect(log.entries[2]).toMatchObject({
      category: 'capability',
      entityType: 'capability',
      entityId: 'orders.enabled',
      metadata: { scope: 'global', reason: 'maintenance' },
    });
    expect((await admin.getCapability('orders'))!.source).toBe('defaults');
  });

  it('clears overrides by prefix', async () => {
    await admin.setCapabilityEnabled('orders', false);
    await admin.setFeatureEnabled('orders', 'refunds', false);
    await admin.setCapabilityEnabled('analytics', true);
    expect(await admin.clearPrefix('capability:orders')).toEqual([
      'capability:orders.enabled',
      'capability:orders.features.refunds.enabled',
    ]);
    expect(Object.keys(await admin.getOverrides())).toEqual(['capability:analytics.enabled']);
  });

  it('reports that the audit log is unavailable when the provider has none', async () => {
    const bare = new InMemoryPersistenceProvider();
    await bare.initialize();
    const noAudit = new ConfigAdmin({
      config,
      persistence: Object.assign(Object.create(bare), { getAuditLog: undefined, createAuditLog: undefined }),
    });
    expect(await noAudit.getAuditLog()).toEqual({ entries: [], total: 0, supported: false });
  });
});

describe('export, import, diff and validate', () => {
  it('round-trips overrides between scopes', async () => {
    await admin.setCapabilityEnabled('analytics', true, { scope: parseScope('tenant:acme') });
    await admin.setValue('capability:orders.settings.pageSize', 50, { scope: parseScope('tenant:acme') });

    const snapshot = await admin.exportLayer('overrides', parseScope('tenant:acme'));
    expect(snapshot).toMatchObject({
      kind: 'lattice-config',
      version: 1,
      layer: 'overrides',
      scope: 'tenant:acme',
      values: { 'capability:analytics.enabled': true, 'capability:orders.settings.pageSize': 50 },
    });

    const dry = await admin.importValues(snapshot, { scope: parseScope('tenant:beta'), dryRun: true });
    expect(dry.set).toHaveLength(2);
    expect(await admin.getOverrides(parseScope('tenant:beta'))).toEqual({});

    const applied = await admin.importValues(snapshot, { scope: parseScope('tenant:beta') });
    expect(applied).toMatchObject({ scope: 'tenant:beta', dryRun: false, unchanged: 0 });
    expect(await admin.getOverrides(parseScope('tenant:beta'))).toEqual(snapshot.values);

    const again = await admin.importValues(snapshot, { scope: parseScope('tenant:beta') });
    expect(again).toMatchObject({ set: [], removed: [], unchanged: 2 });
  });

  it('removes keys the file does not list with the replace strategy', async () => {
    await admin.setCapabilityEnabled('orders', false);
    await admin.setCapabilityEnabled('analytics', true);
    const result = await admin.importValues({ 'capability:analytics.enabled': true }, { strategy: 'replace' });
    expect(result.removed).toEqual([{ key: 'capability:orders.enabled', from: false }]);
    expect(await admin.getOverrides()).toEqual({ 'capability:analytics.enabled': true });
  });

  it('refuses to import invalid files or a LatticeConfig', async () => {
    await expect(admin.importValues({ 'capability:orders.enabled': 'yes' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(admin.importValues(config)).rejects.toThrow(/lattice.config.ts/);
  });

  it('diffs defaults against a scope and scopes against each other', async () => {
    await admin.setCapabilityEnabled('analytics', true, { scope: parseScope('tenant:acme') });
    expect(await admin.diffDefaults(parseScope('tenant:acme'))).toEqual([
      { key: 'capability:analytics.enabled', kind: 'changed', from: false, to: true },
    ]);
    expect(await admin.diffScopes(parseScope('global'), parseScope('tenant:acme'))).toEqual([
      { key: 'capability:analytics.enabled', kind: 'changed', from: false, to: true },
    ]);
    expect(diffConfigValues({ a: 1, b: 2 }, { b: 3, c: 4 })).toEqual([
      { key: 'a', kind: 'removed', from: 1 },
      { key: 'b', kind: 'changed', from: 2, to: 3 },
      { key: 'c', kind: 'added', to: 4 },
    ]);
  });

  it('validates snapshots, key maps and LatticeConfig objects', () => {
    expect(admin.validate({ 'capability:orders.enabled': true })).toMatchObject({ valid: true, kind: 'values' });

    const bad = admin.validate({
      kind: 'lattice-config',
      version: 1,
      scope: 'tenant:acme',
      values: {
        'capability:orders.enabled': 'yes',
        'capability:orders.features.missing.enabled': true,
        'capability:ghost.enabled': true,
        'nonsense': 1,
        'capability:orders.wrong': 1,
      },
    });
    expect(bad.kind).toBe('snapshot');
    expect(bad.valid).toBe(false);
    expect(bad.errors.map((e) => e.path)).toEqual([
      '$.values["capability:orders.enabled"]',
      '$.values["nonsense"]',
      '$.values["capability:orders.wrong"]',
    ]);
    expect(bad.warnings.map((w) => w.message)).toEqual([
      'Capability "orders" has no feature "missing"',
      'Unknown capability "ghost"',
    ]);

    expect(admin.validate(config)).toMatchObject({ valid: true, kind: 'lattice-config' });
    expect(
      admin.validate({ app: { id: 'x' }, capabilities: { a: { enabled: 'no', surfaces: ['tv'] } } })
    ).toMatchObject({
      valid: false,
      errors: [{ path: '$.capabilities["a"].enabled' }],
      warnings: [{ message: 'Unknown surface "tv"' }],
    });
    expect(admin.validate([])).toMatchObject({ valid: false });
  });
});
