/**
 * Lattice Service Composer — shared types.
 *
 * The composer joins several Lattice applications into ONE surface (CLI, MCP
 * server, AI tool suite, or HTTP API), each application mounted under its own
 * namespace. It is the multi-app analogue of the single-app adapters:
 *
 *   single app  →  createLatticeCli({ registry, executor, runtime })
 *   many apps   →  createLatticeCliSuite({ apps: [{ namespace, ... }, ...] })
 *
 * A single application is simply a suite of one — the single-app adapters are
 * untouched and remain the direct path. Nothing here changes the action model:
 * the namespace lives on the MOUNT, never baked into an action id.
 */

import type {
  ServiceRegistry,
  ServiceExecutor,
  ServiceUserContext,
  ApiServiceAction,
  LatticeRuntime,
} from '@the-lattice-way/core';

/**
 * One Lattice application mounted into a composed surface.
 *
 * Each app brings its OWN registry + executor + runtime. The composer never
 * merges registries or assumes a shared backend — apps may live behind
 * different runtimes/persistence entirely. The composer only federates them and
 * keys the result by {@link LatticeMountedApp.namespace}.
 */
export interface LatticeMountedApp {
  /**
   * The mount namespace, e.g. `"books"`. Becomes:
   *  - CLI:  `books:config:get`        (first command segment)
   *  - MCP:  `books_config_get`        (tool-name prefix)
   *  - AI:   `books_config_get`        (tool-name prefix)
   *  - HTTP: `/<basePath>/books/...`   (route prefix)
   *
   * Must be unique within a suite and a safe identifier (see
   * {@link assertValidNamespaces}).
   */
  namespace: string;

  /** The application's service registry (its action catalog). */
  registry: ServiceRegistry;

  /** The application's executor (its middleware chain + execution). */
  executor: ServiceExecutor;

  /** The application's runtime (gates, config, persistence handle). */
  runtime: LatticeRuntime;

  /** Per-app user-context provider. Falls back to the suite-level default. */
  getUserContext?: () => Promise<ServiceUserContext>;

  /** Per-app action filter (e.g. expose only read-only actions on this mount). */
  filter?: (action: ApiServiceAction) => boolean;
}

const NAMESPACE_PATTERN = /^[a-zA-Z][a-zA-Z0-9-]*$/;

/**
 * Validate the namespaces in a suite: non-empty, identifier-safe, and unique.
 *
 * Identifier-safety matters because the namespace is woven into command names,
 * tool names, and URL paths across four surfaces; `.`/`_`/`/`/spaces would
 * collide with each surface's own separators. Throws on the first problem.
 */
export function assertValidNamespaces(apps: LatticeMountedApp[]): void {
  const seen = new Set<string>();
  for (const app of apps) {
    const ns = app.namespace;
    if (!ns || !NAMESPACE_PATTERN.test(ns)) {
      throw new Error(
        `Invalid Lattice mount namespace ${JSON.stringify(ns)}: must match ${NAMESPACE_PATTERN} ` +
          `(letters, digits, hyphens; starting with a letter) so it composes safely into ` +
          `command names, tool names, and URL paths.`,
      );
    }
    if (seen.has(ns)) {
      throw new Error(`Duplicate Lattice mount namespace: ${JSON.stringify(ns)}`);
    }
    seen.add(ns);
  }
}
