import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createProgram } from './cli.js';

const CONFIG = `
import type { LatticeConfig, CapabilityManifest } from '@the-lattice-way/core';

export const capabilities: CapabilityManifest[] = [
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
  } as unknown as CapabilityManifest,
];

const config = {
  app: { id: 'shop', version: '1.0.0' },
  scopes: { hierarchy: ['tenant', 'user'], relationships: {} },
  surfaces: {},
  experiences: {},
  capabilities: {
    orders: { enabled: true, features: { export: { enabled: false } } },
    analytics: { enabled: false },
  },
} as unknown as LatticeConfig;

export default config;
`;

let dir: string;
let output: string[];

async function lattice(...args: string[]): Promise<{ out: string; code: number }> {
  output = [];
  process.exitCode = undefined;
  const program = createProgram().exitOverride();
  await program.parseAsync(
    [...args, '--config', join(dir, 'lattice.config.ts'), '--data-dir', join(dir, '.lattice')],
    { from: 'user' }
  );
  const code = Number(process.exitCode ?? 0);
  process.exitCode = undefined;
  return { out: output.join('\n'), code };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lattice-cli-'));
  await writeFile(join(dir, 'lattice.config.ts'), CONFIG);
  const capture = (...parts: unknown[]) => {
    output.push(parts.map(String).join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('lattice capability', () => {
  it('lists capabilities from lattice.config.ts without creating the store', async () => {
    const { out, code } = await lattice('capability', 'list', '-f', 'json');
    expect(code).toBe(0);
    const caps = JSON.parse(out);
    expect(caps.map((c: { id: string; enabled: boolean }) => [c.id, c.enabled])).toEqual([
      ['analytics', false],
      ['orders', true],
    ]);
    expect(existsSync(join(dir, '.lattice'))).toBe(false);
  });

  it('enables and disables capabilities and features, per scope', async () => {
    expect((await lattice('capability', 'enable', 'analytics', '-s', 'tenant:acme', '--actor', 'ops')).code).toBe(0);
    expect((await lattice('capability', 'disable', 'orders', '--feature', 'refunds')).code).toBe(0);

    const acme = JSON.parse((await lattice('capability', 'list', '-s', 'tenant:acme', '-f', 'json')).out);
    expect(acme.find((c: { id: string }) => c.id === 'analytics')).toMatchObject({
      enabled: true,
      source: 'tenant:acme',
    });

    const global = JSON.parse((await lattice('capability', 'info', 'orders', '-f', 'json')).out);
    expect(global.features).toEqual([
      expect.objectContaining({ id: 'export', enabled: false, source: 'defaults' }),
      expect.objectContaining({ id: 'refunds', enabled: false, source: 'global' }),
    ]);

    const enabledOnly = JSON.parse((await lattice('capability', 'list', '--enabled', '-f', 'json')).out);
    expect(enabledOnly.map((c: { id: string }) => c.id)).toEqual(['orders']);
  });

  it('fails with a clear message for unknown ids', async () => {
    const result = await lattice('capability', 'enable', 'nope');
    expect(result.code).toBe(1);
    expect(result.out).toContain('Unknown capability "nope"');

    const info = await lattice('capability', 'info', 'nope');
    expect(info.code).toBe(1);
  });
});

describe('lattice config', () => {
  it('extracts overrides and imports them into another scope', async () => {
    await lattice('capability', 'enable', 'analytics', '-s', 'tenant:acme');
    const file = join(dir, 'acme.json');
    expect((await lattice('config', 'extract', '-s', 'tenant:acme', '-o', file)).code).toBe(0);
    const snapshot = JSON.parse(await readFile(file, 'utf-8'));
    expect(snapshot).toMatchObject({
      kind: 'lattice-config',
      scope: 'tenant:acme',
      values: { 'capability:analytics.enabled': true },
    });

    const dry = await lattice('config', 'import', file, '-s', 'tenant:beta', '--dry-run');
    expect(dry.out).toContain('Dry run');
    expect(JSON.parse((await lattice('config', 'view', '-s', 'tenant:beta', '-f', 'json')).out)).toEqual([]);

    await lattice('config', 'import', file, '-s', 'tenant:beta');
    expect(JSON.parse((await lattice('config', 'view', '-s', 'tenant:beta', '-f', 'json')).out)).toEqual([
      { key: 'capability:analytics.enabled', value: true, source: 'tenant:beta' },
    ]);

    const diff = JSON.parse((await lattice('config', 'diff', 'global', 'tenant:beta', '-f', 'json')).out);
    expect(diff.differences).toEqual([
      { key: 'capability:analytics.enabled', kind: 'changed', from: false, to: true },
    ]);
  });

  it('shows merged values with their source and resets overrides', async () => {
    await lattice('capability', 'disable', 'orders');
    const merged = JSON.parse(
      (await lattice('config', 'view', '--merged', '-e', 'capability:orders.enabled', '-f', 'json')).out
    );
    expect(merged).toEqual([{ key: 'capability:orders.enabled', value: false, source: 'global' }]);

    const diff = JSON.parse((await lattice('config', 'diff', '-f', 'json')).out);
    expect(diff.differences).toEqual([
      { key: 'capability:orders.enabled', kind: 'changed', from: true, to: false },
    ]);

    expect((await lattice('config', 'reset')).code).toBe(1);
    await lattice('config', 'reset', '-e', 'capability:orders');
    expect(JSON.parse((await lattice('config', 'view', '-f', 'json')).out)).toEqual([]);
  });

  it('refuses to import defaults or invalid files', async () => {
    const file = join(dir, 'bad.json');
    await writeFile(file, JSON.stringify({ 'capability:orders.enabled': 'yes' }));
    expect((await lattice('config', 'import', file)).code).toBe(1);
    expect((await lattice('config', 'import', file, '--layer', 'defaults')).out).toContain('lattice.config.ts');
  });

  it('validates files and treats warnings as errors with --strict', async () => {
    const good = join(dir, 'good.json');
    await writeFile(good, JSON.stringify({ 'capability:orders.enabled': false, 'capability:ghost.enabled': true }));
    const lenient = await lattice('config', 'validate', good);
    expect(lenient.code).toBe(0);
    expect(lenient.out).toContain('Unknown capability "ghost"');
    expect((await lattice('config', 'validate', good, '--strict')).code).toBe(1);

    const bad = join(dir, 'bad.json');
    await writeFile(bad, JSON.stringify({ 'capability:orders.enabled': 'yes' }));
    expect((await lattice('config', 'validate', bad)).code).toBe(1);
  });
});
