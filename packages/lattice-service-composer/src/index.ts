/**
 * @the-lattice-way/service-composer
 *
 * Compose multiple Lattice applications into a single surface — CLI, MCP server,
 * AI tool suite, or HTTP API — with each application mounted under its own
 * namespace. The multi-app analogue of the single-app service adapters.
 *
 * A single application is just a suite of one; the single-app adapters
 * (`createLatticeCli`, `createLatticeMcpServer`, `createLatticeTools`,
 * `createLatticeRoutes`) are untouched and remain the direct path.
 *
 * @example
 * ```typescript
 * import { createLatticeCliSuite } from '@the-lattice-way/service-composer';
 *
 * const cli = createLatticeCliSuite({
 *   apps: [
 *     { namespace: 'books',   registry: booksReg,   executor: booksExec,   runtime: booksRt },
 *     { namespace: 'catalog', registry: catalogReg, executor: catalogExec, runtime: catalogRt },
 *   ],
 * });
 * // books:config:get, catalog:manifests:list, ...
 * ```
 */

export { assertValidNamespaces, type LatticeMountedApp } from './types.js';

export { createLatticeCliSuite, type CreateCliSuiteConfig } from './cli.js';

export { createLatticeToolSuite, type CreateToolSuiteConfig } from './ai.js';

export { createLatticeMcpSuite, type CreateMcpSuiteConfig } from './mcp.js';

export {
  createLatticeRouteSuite,
  type CreateRouteSuiteConfig,
  type HonoMountedApp,
} from './hono.js';
