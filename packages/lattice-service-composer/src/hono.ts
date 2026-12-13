/**
 * HTTP suite — compose many Lattice apps into one Hono app.
 *
 * Each app is mounted at `<basePath>/<namespace>`, so `config.get` on the
 * `books` app serves at `/<basePath>/books/config/get` (plus per-namespace
 * `/actions` and `/health`). Built directly on the single-app
 * `createLatticeRoutes`: one child Hono per app (with its own full base path),
 * all mounted onto a parent. Each app keeps its own executor/runtime — and may
 * carry its own `extractUserContext`/`onError`. The Hono adapter is untouched.
 */

import { Hono } from 'hono';
import type { Context } from 'hono';
import type { ServiceUserContext } from '@the-lattice-way/core';
import { createLatticeRoutes } from '@the-lattice-way/service-hono-adapter';
import { assertValidNamespaces, type LatticeMountedApp } from './types.js';

/**
 * A mounted app for the HTTP surface. HTTP auth is request-shaped
 * (`(c) => context`) rather than the ambient `() => context` the other surfaces
 * use, so the extractor/error-handler live here instead of on the base
 * descriptor (which would otherwise couple every surface to Hono's `Context`).
 */
export interface HonoMountedApp extends LatticeMountedApp {
  /** Per-app user-context extractor. Falls back to the suite-level default. */
  extractUserContext?: (c: Context) => Promise<ServiceUserContext>;
  /** Per-app error handler. Falls back to the suite-level default. */
  onError?: (error: Error, c: Context) => globalThis.Response | Promise<globalThis.Response>;
}

export interface CreateRouteSuiteConfig {
  /** The applications to mount, each under its own namespace. */
  apps: HonoMountedApp[];
  /** Base path shared by every mount (default: `/api/lattice`). */
  basePath?: string;
  /** Default user-context extractor (apps may override). */
  extractUserContext?: (c: Context) => Promise<ServiceUserContext>;
  /** Default error handler (apps may override). */
  onError?: (error: Error, c: Context) => globalThis.Response | Promise<globalThis.Response>;
}

/**
 * Compose a single Hono app from multiple mounted apps. Adds a suite-level
 * `GET <basePath>/namespaces` that lists the mounted namespaces.
 */
export function createLatticeRouteSuite(config: CreateRouteSuiteConfig): Hono {
  const { apps, basePath = '/api/lattice', extractUserContext, onError } = config;

  assertValidNamespaces(apps);

  const parent = new Hono();

  for (const app of apps) {
    const child = createLatticeRoutes({
      registry: app.registry,
      executor: app.executor,
      runtime: app.runtime,
      basePath: `${basePath}/${app.namespace}`,
      extractUserContext: app.extractUserContext ?? extractUserContext,
      onError: app.onError ?? onError,
    });
    // The child's routes already carry their full `<basePath>/<namespace>/...`
    // paths, so mounting at '/' simply merges them into the parent.
    parent.route('/', child);
  }

  parent.get(`${basePath}/namespaces`, (c) =>
    c.json({
      success: true,
      data: {
        namespaces: apps.map((a) => ({ namespace: a.namespace, basePath: `${basePath}/${a.namespace}` })),
        total: apps.length,
      },
    }),
  );

  return parent;
}
