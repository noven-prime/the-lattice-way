/**
 * defineLatticeConfig
 *
 * Type-safe configuration definition for Lattice applications.
 * This function validates and returns the configuration with full type inference.
 */

import type { LatticeConfig } from './types.js';

/**
 * Define a Lattice configuration with full type safety.
 *
 * @example
 * ```typescript
 * export default defineLatticeConfig({
 *   app: {
 *     id: 'my-app',
 *     version: '1.0.0',
 *   },
 *   scopes: {
 *     hierarchy: ['admin', 'user', 'guest'],
 *     relationships: {
 *       admin: ['user'],
 *       user: ['guest'],
 *     },
 *   },
 *   surfaces: {
 *     main: {
 *       id: 'main',
 *       label: 'Main Application',
 *       access: { scopes: ['user', 'admin'] },
 *     },
 *   },
 *   experiences: {},
 *   capabilities: {},
 * });
 * ```
 */
export function defineLatticeConfig<T extends LatticeConfig>(config: T): T {
  // Validate required fields
  if (!config.app?.id) {
    throw new Error('Lattice config requires app.id');
  }
  if (!config.app?.version) {
    throw new Error('Lattice config requires app.version');
  }
  if (!config.scopes?.hierarchy || config.scopes.hierarchy.length === 0) {
    throw new Error('Lattice config requires at least one scope in hierarchy');
  }

  // Validate scope relationships
  if (config.scopes.relationships) {
    for (const [parent, children] of Object.entries(config.scopes.relationships)) {
      if (!config.scopes.hierarchy.includes(parent)) {
        throw new Error(`Scope relationship parent '${parent}' is not in hierarchy`);
      }
      for (const child of children) {
        if (!config.scopes.hierarchy.includes(child)) {
          throw new Error(`Scope relationship child '${child}' is not in hierarchy`);
        }
      }
    }
  }

  // Validate custom scopes
  if (config.scopes.custom) {
    for (const custom of config.scopes.custom) {
      for (const inherited of custom.inherits) {
        if (!config.scopes.hierarchy.includes(inherited) &&
            !config.scopes.custom.some(c => c.scope === inherited)) {
          throw new Error(
            `Custom scope '${custom.scope}' inherits from unknown scope '${inherited}'`
          );
        }
      }
      for (const grantor of custom.grantedBy) {
        if (!config.scopes.hierarchy.includes(grantor) &&
            !config.scopes.custom.some(c => c.scope === grantor)) {
          throw new Error(
            `Custom scope '${custom.scope}' grantedBy unknown scope '${grantor}'`
          );
        }
      }
    }
  }

  // Validate surface references in experiences
  if (config.experiences) {
    for (const [expId, experience] of Object.entries(config.experiences)) {
      if (experience.applicableSurfaces) {
        for (const surfaceId of experience.applicableSurfaces) {
          if (!config.surfaces[surfaceId]) {
            throw new Error(
              `Experience '${expId}' references unknown surface '${surfaceId}'`
            );
          }
        }
      }
    }
  }

  // Validate variant references
  if (config.variants) {
    if (config.variants.default && !config.variants.definitions[config.variants.default]) {
      throw new Error(
        `Default variant '${config.variants.default}' is not defined`
      );
    }
  }

  return config;
}
