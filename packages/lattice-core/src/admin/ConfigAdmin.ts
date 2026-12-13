/**
 * ConfigAdmin
 *
 * One place for the administrative view of a Lattice app's configuration:
 * which capabilities and features are switched on, at which scope, and why.
 * The `lattice` CLI and the admin UI hooks both sit on top of this class, so
 * they read and write configuration the same way.
 *
 * ## Layers
 *
 * Values come from up to four layers. The first layer that has a value wins:
 *
 * 1. user overrides (when the scope names a user)
 * 2. tenant overrides (when the scope names a tenant)
 * 3. global overrides
 * 4. defaults from `lattice.config.ts` (and capability manifests)
 *
 * Overrides live in the app's {@link PersistenceProvider}. Defaults are never
 * written: they change only when the config file changes.
 *
 * ## Keys
 *
 * Every value has a key of the form `<entityType>:<entityId>`, matching how it
 * is stored. Capability keys use the same entity ids as the built-in
 * `capabilities.setEnabled` service action:
 *
 * - `capability:<capabilityId>.enabled`
 * - `capability:<capabilityId>.features.<featureId>.enabled`
 * - `capability:<capabilityId>.surfaces.<surfaceId>.enabled`
 * - `capability:<capabilityId>.settings.<name>`
 */

import type { LatticeConfig, ConfigScope, ConfigEntityType } from '../config/types.js';
import type { CapabilityManifest } from '../mount/types.js';
import type {
  PersistenceProvider,
  ConfigEntry,
  AuditLogEntry,
  GetAuditLogParams,
  AuditLogResult,
} from '../persistence/types.js';

// ============================================================================
// Types
// ============================================================================

/** Where an effective value came from. */
export type ConfigValueSource = 'defaults' | 'global' | `tenant:${string}` | `user:${string}`;

/** One key and its value, with the layer it came from. */
export interface ConfigViewEntry {
  key: string;
  value: unknown;
  source: ConfigValueSource;
}

/** A feature of a capability and whether it is on at the requested scope. */
export interface CapabilityFeatureAdminState {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  source: ConfigValueSource;
}

/** A capability and its effective state at the requested scope. */
export interface CapabilityAdminState {
  id: string;
  name: string;
  description?: string;
  version?: string;
  enabled: boolean;
  source: ConfigValueSource;
  aiEnabled: boolean;
  /** Whether the capability is declared in the config file, a manifest, or both. */
  declaredIn: Array<'config' | 'manifest'>;
  features: CapabilityFeatureAdminState[];
  settings: Record<string, unknown>;
  actions: Array<{ id: string; name: string; aiEnabled: boolean }>;
}

/** A file produced by {@link ConfigAdmin.exportLayer} and read by {@link ConfigAdmin.importValues}. */
export interface ConfigSnapshot {
  kind: 'lattice-config';
  version: 1;
  layer: 'defaults' | 'overrides' | 'merged';
  /** `global`, `tenant:<id>` or `user:<id>`. */
  scope: string;
  exportedAt: string;
  values: Record<string, unknown>;
}

/** One line of a diff between two sets of values. */
export interface ConfigDiffEntry {
  key: string;
  kind: 'added' | 'removed' | 'changed';
  from?: unknown;
  to?: unknown;
}

/** What an import did, or would do on a dry run. */
export interface ConfigImportResult {
  scope: string;
  dryRun: boolean;
  set: Array<{ key: string; from?: unknown; to: unknown }>;
  removed: Array<{ key: string; from: unknown }>;
  unchanged: number;
}

/** A problem found by {@link ConfigAdmin.validate}. */
export interface ConfigValidationIssue {
  path: string;
  message: string;
}

export interface ConfigValidationResult {
  valid: boolean;
  /** What the input looked like: an exported snapshot, a flat key map, or a full LatticeConfig. */
  kind: 'snapshot' | 'values' | 'lattice-config';
  errors: ConfigValidationIssue[];
  warnings: ConfigValidationIssue[];
}

/** Who made a change and why, recorded in the audit log. */
export interface ConfigWriteOptions {
  scope?: ConfigScope;
  /** User id recorded as the author of the change. Defaults to `system`. */
  actor?: string;
  reason?: string;
}

export interface ConfigImportOptions extends ConfigWriteOptions {
  /**
   * `merge` (the default) sets the incoming keys and keeps other overrides.
   * `replace` also removes overrides at the scope that the file does not list.
   */
  strategy?: 'merge' | 'replace';
  dryRun?: boolean;
}

export interface ConfigAdminOptions {
  /** The app's LatticeConfig (from `lattice.config.ts`). */
  config: LatticeConfig;
  /** Where overrides and the audit log are kept. */
  persistence: PersistenceProvider;
  /** Capability manifests, for names, features and actions. Optional. */
  manifests?: CapabilityManifest[];
}

/** Thrown for unknown capabilities, features and malformed keys. */
export class ConfigAdminError extends Error {
  constructor(
    message: string,
    readonly code: 'CAPABILITY_NOT_FOUND' | 'FEATURE_NOT_FOUND' | 'INVALID_KEY' | 'INVALID_SCOPE' | 'VALIDATION_ERROR'
  ) {
    super(message);
    this.name = 'ConfigAdminError';
  }
}

// ============================================================================
// Scope helpers
// ============================================================================

const ENTITY_TYPES: ConfigEntityType[] = [
  'surface',
  'experience',
  'capability',
  'feature',
  'scope',
  'ai-tool',
  'config',
  'variant',
  'page',
];

/**
 * Reduce a scope to the single layer it addresses. A user scope may keep a
 * tenant id, which is used only to find the tenant layer when resolving.
 */
export function normalizeScope(scope?: ConfigScope): ConfigScope {
  if (scope?.userId) {
    return scope.tenantId
      ? { global: false, tenantId: scope.tenantId, userId: scope.userId }
      : { global: false, userId: scope.userId };
  }
  if (scope?.tenantId) return { global: false, tenantId: scope.tenantId };
  return { global: true };
}

/** The scope a value is stored under: one layer only. */
function storageScope(scope?: ConfigScope): ConfigScope {
  const normalized = normalizeScope(scope);
  if (normalized.userId) return { global: false, userId: normalized.userId };
  return normalized;
}

/**
 * Parse `global`, `tenant:<id>` or `user:<id>`. A user inside a tenant can be
 * written `tenant:<id>/user:<id>`, so tenant overrides apply beneath theirs.
 */
export function parseScope(input?: string): ConfigScope {
  if (!input || input === 'global') return { global: true };
  const scope: ConfigScope = { global: false };
  for (const part of input.split('/')) {
    const index = part.indexOf(':');
    const level = index === -1 ? part : part.slice(0, index);
    const id = index === -1 ? '' : part.slice(index + 1);
    if (!id) {
      throw new ConfigAdminError(
        `Invalid scope "${input}". Use global, tenant:<id>, user:<id> or tenant:<id>/user:<id>.`,
        'INVALID_SCOPE'
      );
    }
    if (level === 'tenant' || level === 'account') scope.tenantId = id;
    else if (level === 'user') scope.userId = id;
    else {
      throw new ConfigAdminError(
        `Invalid scope "${input}". Use global, tenant:<id>, user:<id> or tenant:<id>/user:<id>.`,
        'INVALID_SCOPE'
      );
    }
  }
  return normalizeScope(scope);
}

/** The inverse of {@link parseScope}. */
export function formatScope(scope?: ConfigScope): string {
  const normalized = normalizeScope(scope);
  if (normalized.userId) {
    return normalized.tenantId
      ? `tenant:${normalized.tenantId}/user:${normalized.userId}`
      : `user:${normalized.userId}`;
  }
  if (normalized.tenantId) return `tenant:${normalized.tenantId}`;
  return 'global';
}

// ============================================================================
// Key helpers
// ============================================================================

/** Split `<entityType>:<entityId>` into its parts. */
export function parseConfigKey(key: string): { entityType: ConfigEntityType; entityId: string } {
  const index = key.indexOf(':');
  const entityType = (index === -1 ? '' : key.slice(0, index)) as ConfigEntityType;
  const entityId = index === -1 ? '' : key.slice(index + 1);
  if (!ENTITY_TYPES.includes(entityType) || !entityId) {
    throw new ConfigAdminError(
      `Invalid key "${key}". Keys look like capability:<id>.enabled or config:<name>.`,
      'INVALID_KEY'
    );
  }
  return { entityType, entityId };
}

export function formatConfigKey(entityType: ConfigEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

type CapabilityKeyPart =
  | { kind: 'enabled' }
  | { kind: 'feature'; featureId: string }
  | { kind: 'surface'; surfaceId: string }
  | { kind: 'setting'; name: string };

/** Interpret the entity id of a `capability:` key. */
export function parseCapabilityEntityId(
  entityId: string
): { capabilityId: string; part: CapabilityKeyPart } | null {
  const match = /^(.+?)\.(enabled|features\.([^.]+)\.enabled|surfaces\.([^.]+)\.enabled|settings\.(.+))$/.exec(
    entityId
  );
  if (!match) return null;
  const [, capabilityId, , featureId, surfaceId, setting] = match;
  if (featureId) return { capabilityId, part: { kind: 'feature', featureId } };
  if (surfaceId) return { capabilityId, part: { kind: 'surface', surfaceId } };
  if (setting) return { capabilityId, part: { kind: 'setting', name: setting } };
  return { capabilityId, part: { kind: 'enabled' } };
}

function sourceFor(scope: ConfigScope): ConfigValueSource {
  if (scope.userId) return `user:${scope.userId}`;
  if (scope.tenantId) return `tenant:${scope.tenantId}`;
  return 'global';
}

function auditCategory(entityType: ConfigEntityType): AuditLogEntry['category'] {
  switch (entityType) {
    case 'capability':
    case 'feature':
      return 'capability';
    case 'ai-tool':
      return 'ai-tool';
    case 'surface':
      return 'surface';
    case 'experience':
      return 'experience';
    case 'variant':
      return 'variant';
    default:
      return 'config';
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Compare two key → value maps. Keys are reported in sorted order. */
export function diffConfigValues(
  from: Record<string, unknown>,
  to: Record<string, unknown>
): ConfigDiffEntry[] {
  const keys = Array.from(new Set([...Object.keys(from), ...Object.keys(to)])).sort();
  const entries: ConfigDiffEntry[] = [];
  for (const key of keys) {
    const inFrom = Object.prototype.hasOwnProperty.call(from, key);
    const inTo = Object.prototype.hasOwnProperty.call(to, key);
    if (inFrom && !inTo) entries.push({ key, kind: 'removed', from: from[key] });
    else if (!inFrom && inTo) entries.push({ key, kind: 'added', to: to[key] });
    else if (!sameValue(from[key], to[key])) entries.push({ key, kind: 'changed', from: from[key], to: to[key] });
  }
  return entries;
}

// ============================================================================
// ConfigAdmin
// ============================================================================

interface Layers {
  defaults: Map<string, unknown>;
  /** Override layers, most specific first. */
  overrides: Array<{ scope: ConfigScope; values: Map<string, unknown> }>;
}

export class ConfigAdmin {
  private readonly config: LatticeConfig;
  private readonly persistence: PersistenceProvider;
  private readonly manifests: Map<string, CapabilityManifest>;

  constructor(options: ConfigAdminOptions) {
    this.config = options.config;
    this.persistence = options.persistence;
    this.manifests = new Map((options.manifests ?? []).map((m) => [m.id, m]));
  }

  // --------------------------------------------------------------------------
  // Reading
  // --------------------------------------------------------------------------

  /** Ids of every capability named in the config file or a manifest. */
  getCapabilityIds(): string[] {
    return Array.from(
      new Set([...Object.keys(this.config.capabilities ?? {}), ...this.manifests.keys()])
    ).sort();
  }

  hasCapability(capabilityId: string): boolean {
    return capabilityId in (this.config.capabilities ?? {}) || this.manifests.has(capabilityId);
  }

  /** Defaults from the config file and manifests, as a flat key → value map. */
  getDefaults(): Record<string, unknown> {
    return Object.fromEntries(this.buildDefaults());
  }

  /** Overrides stored at exactly this scope (no inheritance). */
  async getOverrides(scope?: ConfigScope): Promise<Record<string, unknown>> {
    const target = storageScope(scope);
    const entries = await this.loadEntries();
    const values: Record<string, unknown> = {};
    for (const entry of entries) {
      if (this.inLayer(entry.scope, target)) {
        values[formatConfigKey(entry.entityType, entry.entityId)] = entry.value;
      }
    }
    return values;
  }

  /** Effective values at a scope: defaults with every applicable override applied. */
  async getEffective(scope?: ConfigScope): Promise<Record<string, unknown>> {
    const view = await this.view({ scope, merged: true });
    return Object.fromEntries(view.map((entry) => [entry.key, entry.value]));
  }

  /**
   * List values with their source. With `merged`, every key from every
   * applicable layer is shown with its winning value; without it, only the
   * overrides stored at the scope are shown. `entity` filters by key prefix
   * (for example `capability:orders`).
   */
  async view(options: { scope?: ConfigScope; merged?: boolean; entity?: string } = {}): Promise<
    ConfigViewEntry[]
  > {
    const scope = normalizeScope(options.scope);
    let entries: ConfigViewEntry[];

    if (options.merged) {
      const layers = await this.loadLayers(scope);
      const keys = new Set<string>(layers.defaults.keys());
      for (const layer of layers.overrides) for (const key of layer.values.keys()) keys.add(key);
      entries = Array.from(keys).map((key) => {
        const resolved = this.resolve(key, layers);
        return { key, value: resolved.value, source: resolved.source };
      });
    } else {
      const overrides = await this.getOverrides(scope);
      const source = sourceFor(storageScope(scope));
      entries = Object.entries(overrides).map(([key, value]) => ({ key, value, source }));
    }

    const prefix = options.entity;
    return entries
      .filter((entry) => !prefix || entry.key === prefix || entry.key.startsWith(prefix))
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  /** Every known capability with its effective state at a scope. */
  async listCapabilities(scope?: ConfigScope): Promise<CapabilityAdminState[]> {
    const layers = await this.loadLayers(normalizeScope(scope));
    return this.getCapabilityIds().map((id) => this.describeCapability(id, layers));
  }

  /** One capability with its effective state, or null if it is unknown. */
  async getCapability(capabilityId: string, scope?: ConfigScope): Promise<CapabilityAdminState | null> {
    if (!this.hasCapability(capabilityId)) return null;
    const layers = await this.loadLayers(normalizeScope(scope));
    return this.describeCapability(capabilityId, layers);
  }

  /** Whether a capability is on at a scope. Unknown capabilities count as on. */
  async isCapabilityEnabled(capabilityId: string, scope?: ConfigScope): Promise<boolean> {
    const layers = await this.loadLayers(normalizeScope(scope));
    return this.resolve(`capability:${capabilityId}.enabled`, layers).value !== false;
  }

  /**
   * The audit log, newest first. Returns an empty result when the
   * persistence provider does not keep one.
   */
  async getAuditLog(params: GetAuditLogParams = {}): Promise<AuditLogResult & { supported: boolean }> {
    if (!this.persistence.getAuditLog) {
      return { entries: [], total: 0, supported: false };
    }
    const result = await this.persistence.getAuditLog(params);
    return { ...result, supported: true };
  }

  // --------------------------------------------------------------------------
  // Writing
  // --------------------------------------------------------------------------

  async setCapabilityEnabled(
    capabilityId: string,
    enabled: boolean,
    options: ConfigWriteOptions = {}
  ): Promise<{ previous?: unknown }> {
    this.assertCapability(capabilityId);
    return this.setValue(`capability:${capabilityId}.enabled`, enabled, options);
  }

  async setFeatureEnabled(
    capabilityId: string,
    featureId: string,
    enabled: boolean,
    options: ConfigWriteOptions = {}
  ): Promise<{ previous?: unknown }> {
    this.assertCapability(capabilityId);
    if (!this.getFeatureIds(capabilityId).includes(featureId)) {
      throw new ConfigAdminError(
        `Capability "${capabilityId}" has no feature "${featureId}"`,
        'FEATURE_NOT_FOUND'
      );
    }
    return this.setValue(`capability:${capabilityId}.features.${featureId}.enabled`, enabled, options);
  }

  /** Store an override for a key at a scope (global unless given) and record it in the audit log. */
  async setValue(key: string, value: unknown, options: ConfigWriteOptions = {}): Promise<{ previous?: unknown }> {
    const { entityType, entityId } = parseConfigKey(key);
    const scope = storageScope(options.scope);
    const previous = await this.getStoredValue(entityType, entityId, scope);

    await this.persistence.setConfig({
      entityType,
      entityId,
      value,
      scope,
      metadata: { modifiedBy: options.actor ?? 'system', ...(options.reason ? { reason: options.reason } : {}) },
    });
    await this.audit('set', entityType, entityId, scope, previous, value, options);
    return { previous };
  }

  /** Remove the override for a key at a scope, so the next layer down applies again. */
  async clearValue(key: string, options: ConfigWriteOptions = {}): Promise<{ removed: boolean; previous?: unknown }> {
    const { entityType, entityId } = parseConfigKey(key);
    const scope = storageScope(options.scope);
    const previous = await this.getStoredValue(entityType, entityId, scope);
    if (previous === undefined) return { removed: false };

    await this.persistence.deleteConfig({ entityType, entityId, scope });
    await this.audit('delete', entityType, entityId, scope, previous, undefined, options);
    return { removed: true, previous };
  }

  /** Remove every override at a scope whose key starts with the prefix. */
  async clearPrefix(prefix: string, options: ConfigWriteOptions = {}): Promise<string[]> {
    const overrides = await this.getOverrides(options.scope);
    const keys = Object.keys(overrides).filter((key) => key === prefix || key.startsWith(prefix));
    for (const key of keys) await this.clearValue(key, options);
    return keys;
  }

  // --------------------------------------------------------------------------
  // Export, import, diff and validate
  // --------------------------------------------------------------------------

  async exportLayer(layer: ConfigSnapshot['layer'], scope?: ConfigScope): Promise<ConfigSnapshot> {
    const values =
      layer === 'defaults'
        ? this.getDefaults()
        : layer === 'merged'
          ? await this.getEffective(scope)
          : await this.getOverrides(scope);
    return {
      kind: 'lattice-config',
      version: 1,
      layer,
      scope: layer === 'defaults' ? 'global' : formatScope(scope),
      exportedAt: new Date().toISOString(),
      values: sortKeys(values),
    };
  }

  /**
   * Write values as overrides at a scope. Accepts an exported snapshot or a
   * flat key → value map. Invalid input is rejected before anything is written.
   */
  async importValues(input: unknown, options: ConfigImportOptions = {}): Promise<ConfigImportResult> {
    const validation = this.validate(input);
    if (!validation.valid || validation.kind === 'lattice-config') {
      const reason =
        validation.kind === 'lattice-config'
          ? 'This looks like a LatticeConfig. Defaults come from lattice.config.ts; import takes an exported snapshot or a key map.'
          : validation.errors.map((e) => `${e.path}: ${e.message}`).join('; ');
      throw new ConfigAdminError(`Cannot import: ${reason}`, 'VALIDATION_ERROR');
    }

    const snapshot = isSnapshot(input) ? input : undefined;
    const incoming = (snapshot ? snapshot.values : input) as Record<string, unknown>;
    const scope = options.scope ?? (snapshot ? parseScope(snapshot.scope) : undefined);
    const existing = await this.getOverrides(scope);

    const result: ConfigImportResult = {
      scope: formatScope(scope),
      dryRun: options.dryRun ?? false,
      set: [],
      removed: [],
      unchanged: 0,
    };

    for (const [key, value] of Object.entries(incoming)) {
      const has = Object.prototype.hasOwnProperty.call(existing, key);
      if (has && sameValue(existing[key], value)) {
        result.unchanged++;
        continue;
      }
      result.set.push(has ? { key, from: existing[key], to: value } : { key, to: value });
    }

    if (options.strategy === 'replace') {
      for (const [key, value] of Object.entries(existing)) {
        if (!Object.prototype.hasOwnProperty.call(incoming, key)) result.removed.push({ key, from: value });
      }
    }

    if (!result.dryRun) {
      const writeOptions = { ...options, scope };
      for (const change of result.set) await this.setValue(change.key, change.to, writeOptions);
      for (const change of result.removed) await this.clearValue(change.key, writeOptions);
    }

    return result;
  }

  /** Effective values at one scope compared with another. */
  async diffScopes(from?: ConfigScope, to?: ConfigScope): Promise<ConfigDiffEntry[]> {
    const [a, b] = await Promise.all([this.getEffective(from), this.getEffective(to)]);
    return diffConfigValues(a, b);
  }

  /** Defaults compared with the effective values at a scope: what the overrides change. */
  async diffDefaults(scope?: ConfigScope): Promise<ConfigDiffEntry[]> {
    return diffConfigValues(this.getDefaults(), await this.getEffective(scope));
  }

  /**
   * Check a file before importing it. Accepts an exported snapshot, a flat
   * key → value map, or a LatticeConfig object. Unknown capabilities and
   * features are warnings; malformed keys and wrong value types are errors.
   */
  validate(input: unknown): ConfigValidationResult {
    const errors: ConfigValidationIssue[] = [];
    const warnings: ConfigValidationIssue[] = [];

    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return {
        valid: false,
        kind: 'values',
        errors: [{ path: '$', message: 'Configuration must be a JSON object' }],
        warnings,
      };
    }

    const record = input as Record<string, unknown>;

    if ('app' in record && 'capabilities' in record && !('values' in record)) {
      this.validateLatticeConfig(record, errors, warnings);
      return { valid: errors.length === 0, kind: 'lattice-config', errors, warnings };
    }

    let values: unknown = record;
    let kind: ConfigValidationResult['kind'] = 'values';
    if ('values' in record || record.kind === 'lattice-config') {
      kind = 'snapshot';
      values = record.values;
      if (record.kind !== undefined && record.kind !== 'lattice-config') {
        errors.push({ path: '$.kind', message: 'Expected "lattice-config"' });
      }
      if (record.version !== undefined && record.version !== 1) {
        errors.push({ path: '$.version', message: `Unsupported version ${String(record.version)}` });
      }
      if (record.scope !== undefined) {
        try {
          parseScope(String(record.scope));
        } catch (error) {
          errors.push({ path: '$.scope', message: (error as Error).message });
        }
      }
      if (typeof values !== 'object' || values === null || Array.isArray(values)) {
        errors.push({ path: '$.values', message: 'Expected an object of key → value' });
        return { valid: false, kind, errors, warnings };
      }
    }

    const base = kind === 'snapshot' ? '$.values' : '$';
    for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
      const path = `${base}["${key}"]`;
      let parsed: { entityType: ConfigEntityType; entityId: string };
      try {
        parsed = parseConfigKey(key);
      } catch (error) {
        errors.push({ path, message: (error as Error).message });
        continue;
      }
      if (parsed.entityType !== 'capability') continue;

      const capabilityKey = parseCapabilityEntityId(parsed.entityId);
      if (!capabilityKey) {
        errors.push({
          path,
          message: 'Capability keys end in .enabled, .features.<id>.enabled, .surfaces.<id>.enabled or .settings.<name>',
        });
        continue;
      }
      if (capabilityKey.part.kind !== 'setting' && typeof value !== 'boolean') {
        errors.push({ path, message: `Expected true or false, got ${JSON.stringify(value)}` });
      }
      if (!this.hasCapability(capabilityKey.capabilityId)) {
        warnings.push({ path, message: `Unknown capability "${capabilityKey.capabilityId}"` });
      } else if (
        capabilityKey.part.kind === 'feature' &&
        !this.getFeatureIds(capabilityKey.capabilityId).includes(capabilityKey.part.featureId)
      ) {
        warnings.push({
          path,
          message: `Capability "${capabilityKey.capabilityId}" has no feature "${capabilityKey.part.featureId}"`,
        });
      } else if (
        capabilityKey.part.kind === 'surface' &&
        this.config.surfaces &&
        !(capabilityKey.part.surfaceId in this.config.surfaces)
      ) {
        warnings.push({ path, message: `Unknown surface "${capabilityKey.part.surfaceId}"` });
      }
    }

    return { valid: errors.length === 0, kind, errors, warnings };
  }

  // --------------------------------------------------------------------------
  // Internals
  // --------------------------------------------------------------------------

  private validateLatticeConfig(
    record: Record<string, unknown>,
    errors: ConfigValidationIssue[],
    warnings: ConfigValidationIssue[]
  ): void {
    const app = record.app as Record<string, unknown> | undefined;
    if (typeof app !== 'object' || app === null) errors.push({ path: '$.app', message: 'Expected an object' });
    else if (typeof app.id !== 'string' && typeof app.name !== 'string') {
      errors.push({ path: '$.app', message: 'Expected app.id or app.name' });
    }

    const scopes = record.scopes as Record<string, unknown> | undefined;
    if (scopes !== undefined && (typeof scopes !== 'object' || !Array.isArray(scopes?.hierarchy))) {
      errors.push({ path: '$.scopes.hierarchy', message: 'Expected an array of scope names' });
    }

    for (const field of ['surfaces', 'experiences'] as const) {
      const value = record[field];
      if (value !== undefined && (typeof value !== 'object' || value === null || Array.isArray(value))) {
        errors.push({ path: `$.${field}`, message: 'Expected an object keyed by id' });
      }
    }

    const capabilities = record.capabilities;
    if (typeof capabilities !== 'object' || capabilities === null || Array.isArray(capabilities)) {
      errors.push({ path: '$.capabilities', message: 'Expected an object keyed by capability id' });
      return;
    }
    const surfaces = (record.surfaces ?? {}) as Record<string, unknown>;
    for (const [id, binding] of Object.entries(capabilities as Record<string, unknown>)) {
      const path = `$.capabilities["${id}"]`;
      if (typeof binding !== 'object' || binding === null) {
        errors.push({ path, message: 'Expected an object' });
        continue;
      }
      const b = binding as Record<string, unknown>;
      if (b.enabled !== undefined && typeof b.enabled !== 'boolean') {
        errors.push({ path: `${path}.enabled`, message: 'Expected true or false' });
      }
      if (Array.isArray(b.surfaces)) {
        for (const surface of b.surfaces) {
          if (!(String(surface) in surfaces)) {
            warnings.push({ path: `${path}.surfaces`, message: `Unknown surface "${String(surface)}"` });
          }
        }
      }
      if (b.features !== undefined) {
        if (typeof b.features !== 'object' || b.features === null) {
          errors.push({ path: `${path}.features`, message: 'Expected an object keyed by feature id' });
        } else {
          for (const [featureId, feature] of Object.entries(b.features as Record<string, unknown>)) {
            const enabled = (feature as Record<string, unknown> | null)?.enabled;
            if (enabled !== undefined && typeof enabled !== 'boolean') {
              errors.push({ path: `${path}.features["${featureId}"].enabled`, message: 'Expected true or false' });
            }
          }
        }
      }
    }
  }

  private assertCapability(capabilityId: string): void {
    if (!this.hasCapability(capabilityId)) {
      throw new ConfigAdminError(`Unknown capability "${capabilityId}"`, 'CAPABILITY_NOT_FOUND');
    }
  }

  private getFeatureIds(capabilityId: string): string[] {
    const fromManifest = this.manifests.get(capabilityId)?.features?.map((f) => f.id) ?? [];
    const fromConfig = Object.keys(this.config.capabilities?.[capabilityId]?.features ?? {});
    return Array.from(new Set([...fromManifest, ...fromConfig]));
  }

  private buildDefaults(): Map<string, unknown> {
    const defaults = new Map<string, unknown>();
    for (const id of this.getCapabilityIds()) {
      const binding = this.config.capabilities?.[id];
      const manifest = this.manifests.get(id);
      defaults.set(`capability:${id}.enabled`, binding?.enabled ?? true);
      for (const featureId of this.getFeatureIds(id)) {
        const featureBinding = binding?.features?.[featureId];
        const featureManifest = manifest?.features?.find((f) => f.id === featureId);
        defaults.set(
          `capability:${id}.features.${featureId}.enabled`,
          featureBinding?.enabled ?? featureManifest?.enabled ?? true
        );
      }
      for (const [name, value] of Object.entries(binding?.settings ?? {})) {
        defaults.set(`capability:${id}.settings.${name}`, value);
      }
    }
    return defaults;
  }

  /** Read every stored override once, across pages. */
  private async loadEntries(entityType?: ConfigEntityType): Promise<ConfigEntry[]> {
    const entries: ConfigEntry[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 1000; page++) {
      const result = await this.persistence.listConfigs({
        ...(entityType ? { entityType } : {}),
        limit: 500,
        cursor,
      });
      entries.push(...result.items);
      if (!result.nextCursor || result.nextCursor === cursor || result.items.length === 0) break;
      cursor = result.nextCursor;
    }
    return entries;
  }

  private inLayer(entryScope: ConfigScope | undefined, layer: ConfigScope): boolean {
    const scope = entryScope ?? { global: true };
    if (layer.userId) return scope.userId === layer.userId;
    if (layer.tenantId) return scope.tenantId === layer.tenantId && !scope.userId;
    return !scope.userId && !scope.tenantId;
  }

  private async loadLayers(scope: ConfigScope): Promise<Layers> {
    const entries = await this.loadEntries();
    const layerScopes: ConfigScope[] = [];
    if (scope.userId) layerScopes.push({ global: false, userId: scope.userId });
    if (scope.tenantId) layerScopes.push({ global: false, tenantId: scope.tenantId });
    layerScopes.push({ global: true });

    return {
      defaults: this.buildDefaults(),
      overrides: layerScopes.map((layerScope) => {
        const values = new Map<string, unknown>();
        for (const entry of entries) {
          if (this.inLayer(entry.scope, layerScope)) {
            values.set(formatConfigKey(entry.entityType, entry.entityId), entry.value);
          }
        }
        return { scope: layerScope, values };
      }),
    };
  }

  private resolve(key: string, layers: Layers): { value: unknown; source: ConfigValueSource } {
    for (const layer of layers.overrides) {
      if (layer.values.has(key)) return { value: layer.values.get(key), source: sourceFor(layer.scope) };
    }
    return { value: layers.defaults.get(key), source: 'defaults' };
  }

  private describeCapability(id: string, layers: Layers): CapabilityAdminState {
    const manifest = this.manifests.get(id);
    const binding = this.config.capabilities?.[id];
    const enabled = this.resolve(`capability:${id}.enabled`, layers);

    const features = this.getFeatureIds(id).map((featureId) => {
      const featureManifest = manifest?.features?.find((f) => f.id === featureId);
      const state = this.resolve(`capability:${id}.features.${featureId}.enabled`, layers);
      return {
        id: featureId,
        name: featureManifest?.name ?? featureId,
        ...(featureManifest?.description ? { description: featureManifest.description } : {}),
        enabled: state.value !== false,
        source: state.source,
      };
    });

    const settings: Record<string, unknown> = {};
    const settingPrefix = `capability:${id}.settings.`;
    const settingKeys = new Set<string>();
    for (const key of layers.defaults.keys()) if (key.startsWith(settingPrefix)) settingKeys.add(key);
    for (const layer of layers.overrides) {
      for (const key of layer.values.keys()) if (key.startsWith(settingPrefix)) settingKeys.add(key);
    }
    for (const key of settingKeys) settings[key.slice(settingPrefix.length)] = this.resolve(key, layers).value;

    const declaredIn: CapabilityAdminState['declaredIn'] = [];
    if (binding) declaredIn.push('config');
    if (manifest) declaredIn.push('manifest');

    return {
      id,
      name: manifest?.name ?? id,
      ...(manifest?.description ? { description: manifest.description } : {}),
      ...(manifest?.version ? { version: manifest.version } : {}),
      enabled: enabled.value !== false,
      source: enabled.source,
      aiEnabled: binding?.ai?.enabled ?? manifest?.ai?.enabled ?? false,
      declaredIn,
      features,
      settings,
      actions: (manifest?.actions ?? []).map((action) => ({
        id: action.id,
        name: action.name ?? action.id,
        aiEnabled: (action as { ai?: { enabled?: boolean } }).ai?.enabled ?? false,
      })),
    };
  }

  private async getStoredValue(
    entityType: ConfigEntityType,
    entityId: string,
    scope: ConfigScope
  ): Promise<unknown> {
    const entries = await this.loadEntries(entityType);
    const match = entries.find((entry) => entry.entityId === entityId && this.inLayer(entry.scope, scope));
    return match?.value;
  }

  private async audit(
    action: 'set' | 'delete',
    entityType: ConfigEntityType,
    entityId: string,
    scope: ConfigScope,
    previousValue: unknown,
    newValue: unknown,
    options: ConfigWriteOptions
  ): Promise<void> {
    if (!this.persistence.createAuditLog) return;
    await this.persistence.createAuditLog({
      timestamp: new Date(),
      userId: options.actor ?? 'system',
      ...(scope.tenantId ? { tenantId: scope.tenantId } : {}),
      category: auditCategory(entityType),
      action,
      entityType,
      entityId,
      ...(previousValue !== undefined ? { previousValue } : {}),
      ...(newValue !== undefined ? { newValue } : {}),
      metadata: {
        scope: formatScope(scope),
        ...(options.reason ? { reason: options.reason } : {}),
      },
    });
  }
}

function isSnapshot(input: unknown): input is ConfigSnapshot {
  return typeof input === 'object' && input !== null && 'values' in input;
}

function sortKeys(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(values).sort().map((key) => [key, values[key]]));
}
