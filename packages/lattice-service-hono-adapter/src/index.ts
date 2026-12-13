/**
 * @the-lattice-way/service-hono-adapter
 *
 * Hono HTTP adapter for the Lattice service layer.
 * Provides HTTP routes and middleware for exposing service actions via REST API.
 */

// Routes
export {
  createLatticeRoutes,
  createCategoryRoutes,
  type CreateLatticeRoutesConfig,
} from './routes.js';

// Middleware
export {
  HonoAuthMiddleware,
  createHonoAuthMiddleware,
  type HonoAuthMiddlewareConfig,
} from './middleware/HonoAuthMiddleware.js';

export {
  HonoContextMiddleware,
  createHonoContextMiddleware,
  withHonoContext,
  type HonoServiceContext,
  type HonoContextMiddlewareConfig,
} from './middleware/HonoContextMiddleware.js';
