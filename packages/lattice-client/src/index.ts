/**
 * @the-lattice-way/client
 *
 * HTTP runtime client for the Lattice framework. The {@link RemoteLatticeRuntime}
 * implements the `LatticeRuntimeLike` surface from `@the-lattice-way/core` by
 * proxying every call to a server-side `LatticeRuntime` over REST, so browser apps
 * can drive a remote runtime through the standard `@the-lattice-way/react`
 * hooks.
 *
 * @packageDocumentation
 */

export {
  RemoteLatticeRuntime,
  type RemoteLatticeRuntimeConfig,
  type ActionRoute,
  type ActionCatalogResponse,
} from './RemoteLatticeRuntime.js';
