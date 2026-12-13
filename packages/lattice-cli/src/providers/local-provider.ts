/**
 * Local provider
 *
 * Reads the app's `lattice.config.ts` (or .mts, .js, .mjs, .cjs, .json) and
 * keeps overrides and the audit log in a local directory (`./.lattice` by
 * default) through `LocalPersistenceProvider`.
 */

import { access, readFile } from 'fs/promises';
import { constants } from 'fs';
import { resolve, extname } from 'path';
import { pathToFileURL } from 'url';
import { createJiti } from 'jiti';
import { ConfigAdmin, InMemoryPersistenceProvider } from '@the-lattice-way/core';
import type { LatticeConfig, CapabilityManifest } from '@the-lattice-way/core';
import { LocalPersistenceProvider } from '@the-lattice-way/persistence-local';

export interface LocalProviderConfig {
  /** Path to the config file. Found automatically in the working directory when left out. */
  configPath?: string;
  /** Directory for overrides and the audit log. Defaults to `./.lattice`. */
  storagePath?: string;
  /** Directory to search from. Defaults to `process.cwd()`. */
  cwd?: string;
}

/** What a loaded config file provides. */
export interface LoadedProject {
  configPath: string;
  config: LatticeConfig;
  manifests: CapabilityManifest[];
}

/** File names tried, in order, when no config path is given. */
export const CONFIG_FILE_NAMES = [
  'lattice.config.ts',
  'lattice.config.mts',
  'lattice.config.js',
  'lattice.config.mjs',
  'lattice.config.cjs',
  'lattice.config.json',
];

export class ConfigNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigNotFoundError';
  }
}

export class LocalProvider {
  private readonly configPath?: string;
  private readonly storagePath: string;
  private readonly cwd: string;
  private persistence?: LocalPersistenceProvider;

  constructor(config: LocalProviderConfig = {}) {
    this.cwd = config.cwd ?? process.cwd();
    this.configPath = config.configPath ? resolve(this.cwd, config.configPath) : undefined;
    this.storagePath = resolve(this.cwd, config.storagePath ?? './.lattice');
  }

  /** The config file that will be loaded, or undefined if none exists. */
  async findConfig(): Promise<string | undefined> {
    const candidates = this.configPath
      ? [this.configPath]
      : CONFIG_FILE_NAMES.map((name) => resolve(this.cwd, name));
    for (const candidate of candidates) {
      if (await isReadable(candidate)) return candidate;
    }
    return undefined;
  }

  async hasConfig(): Promise<boolean> {
    return (await this.findConfig()) !== undefined;
  }

  /**
   * Load the config file. The module may export the LatticeConfig as its
   * default export or as `latticeConfig` or `config`, and capability manifests
   * as `capabilities` or `manifests` (an array or an object of manifests).
   */
  async loadConfig(): Promise<LoadedProject> {
    const configPath = await this.findConfig();
    if (!configPath) {
      throw new ConfigNotFoundError(
        this.configPath
          ? `Config file not found: ${this.configPath}`
          : `No lattice config found in ${this.cwd}. Looked for ${CONFIG_FILE_NAMES.join(', ')}. Pass --config <path>.`
      );
    }

    const mod = await importConfigModule(configPath);
    const config = pickConfig(mod);
    if (!config) {
      throw new Error(
        `${configPath} does not export a LatticeConfig. Export it as the default export, latticeConfig or config.`
      );
    }

    return {
      configPath,
      config: { ...config, capabilities: config.capabilities ?? {} } as LatticeConfig,
      manifests: pickManifests(mod),
    };
  }

  /** Open (and create if needed) the local store for overrides and the audit log. */
  async openPersistence(): Promise<LocalPersistenceProvider> {
    if (!this.persistence) {
      const persistence = new LocalPersistenceProvider();
      await persistence.initialize({ dataDir: this.storagePath, enableAudit: true, prettyPrint: true });
      await persistence.setup();
      this.persistence = persistence;
    }
    return this.persistence;
  }

  /**
   * A ConfigAdmin over the loaded config and the local store. Commands that
   * only read pass `write: false`, so they do not create the store directory
   * when it does not exist yet.
   */
  async createAdmin(options: { write?: boolean } = {}): Promise<{ admin: ConfigAdmin; project: LoadedProject }> {
    const project = await this.loadConfig();
    const persistence =
      options.write === false && !(await isReadable(this.storagePath))
        ? await emptyStore()
        : await this.openPersistence();
    return {
      project,
      admin: new ConfigAdmin({ config: project.config, persistence, manifests: project.manifests }),
    };
  }

  /** Where overrides and the audit log are kept. */
  get dataDir(): string {
    return this.storagePath;
  }

  async close(): Promise<void> {
    await this.persistence?.destroy?.();
    this.persistence = undefined;
  }
}

async function emptyStore(): Promise<InMemoryPersistenceProvider> {
  const store = new InMemoryPersistenceProvider();
  await store.initialize();
  return store;
}

async function isReadable(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function importConfigModule(path: string): Promise<Record<string, unknown>> {
  const extension = extname(path);
  if (extension === '.json') {
    return { default: JSON.parse(await readFile(path, 'utf-8')) };
  }
  if (extension === '.js' || extension === '.mjs' || extension === '.cjs') {
    return (await import(pathToFileURL(path).href)) as Record<string, unknown>;
  }
  // TypeScript: compiled on the fly so the CLI works without a build step.
  const jiti = createJiti(pathToFileURL(path).href, { interopDefault: false, moduleCache: false });
  return (await jiti.import(path)) as Record<string, unknown>;
}

function isLatticeConfig(value: unknown): value is LatticeConfig {
  return typeof value === 'object' && value !== null && 'app' in value;
}

function pickConfig(mod: Record<string, unknown>): LatticeConfig | undefined {
  for (const candidate of [mod.default, mod.latticeConfig, mod.config]) {
    if (isLatticeConfig(candidate)) return candidate;
    // `export default { config, capabilities }` style modules
    if (typeof candidate === 'object' && candidate !== null) {
      const nested = (candidate as Record<string, unknown>).config;
      if (isLatticeConfig(nested)) return nested;
    }
  }
  return undefined;
}

function isManifest(value: unknown): value is CapabilityManifest {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string';
}

function pickManifests(mod: Record<string, unknown>): CapabilityManifest[] {
  const defaultExport = mod.default as Record<string, unknown> | undefined;
  const source =
    mod.capabilities ??
    mod.manifests ??
    (defaultExport && !isLatticeConfig(defaultExport)
      ? (defaultExport.capabilities ?? defaultExport.manifests)
      : undefined);
  if (!source) return [];
  const list = Array.isArray(source) ? source : Object.values(source as Record<string, unknown>);
  return list.filter(isManifest);
}
