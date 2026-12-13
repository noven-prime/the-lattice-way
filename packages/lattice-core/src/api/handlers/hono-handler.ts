/**
 * Hono API Handler
 *
 * Auto-generates Hono routes from capability definitions.
 * Provides REST endpoints for data operations and tool execution.
 */

import type {
  LatticeCapabilityDefinition,
  ExecutionContext,
  ResolvedTool,
  ScopeContext,
} from '../../types/index.js';
import type { LatticeRegistry } from '../../registry/registry.js';

/**
 * Hono types (to avoid hard dependency)
 */
interface HonoApp {
  get(path: string, ...handlers: HonoHandler[]): void;
  post(path: string, ...handlers: HonoHandler[]): void;
  put(path: string, ...handlers: HonoHandler[]): void;
  patch(path: string, ...handlers: HonoHandler[]): void;
  delete(path: string, ...handlers: HonoHandler[]): void;
  use(path: string, ...handlers: HonoHandler[]): void;
  route(path: string, app: HonoApp): void;
}

interface HonoContext {
  req: {
    param(name: string): string;
    query(name: string): string | undefined;
    json<T>(): Promise<T>;
    header(name: string): string | undefined;
  };
  json(data: unknown, status?: number): Response;
  get<T>(key: string): T;
  set(key: string, value: unknown): void;
}

type HonoHandler = (c: HonoContext, next?: () => Promise<void>) => Promise<Response | void>;

/**
 * Configuration for HonoApiHandler
 */
export interface HonoApiHandlerConfig {
  /** Hono application factory */
  createApp: () => HonoApp;
  /** Base path for Lattice routes */
  basePath?: string;
  /** Middleware to apply to all routes */
  middleware?: HonoHandler[];
  /** Context key for storing registry reference */
  registryKey?: string;
}

/**
 * Hono API Handler
 *
 * Creates Hono routes for Lattice capabilities.
 */
export class HonoApiHandler {
  private readonly createApp: () => HonoApp;
  private readonly basePath: string;
  private readonly middleware: HonoHandler[];
  private readonly registryKey: string;
  private app: HonoApp | null = null;

  constructor(config: HonoApiHandlerConfig) {
    this.createApp = config.createApp;
    this.basePath = config.basePath ?? '/api/lattice';
    this.middleware = config.middleware ?? [];
    this.registryKey = config.registryKey ?? 'latticeRegistry';
  }

  /**
   * Build the Hono app with all routes
   */
  build(registry: LatticeRegistry): HonoApp {
    const app = this.createApp();

    // Apply middleware
    for (const mw of this.middleware) {
      app.use('*', mw);
    }

    // Inject registry into context
    app.use('*', async (c, next) => {
      c.set(this.registryKey, registry);
      await next?.();
    });

    // Tool routes
    this.addToolRoutes(app, registry);

    // Data routes for each capability
    for (const definition of registry.getAllDefinitions()) {
      if (definition.data) {
        this.addDataRoutes(app, definition);
      }
    }

    // Settings routes
    this.addSettingsRoutes(app, registry);

    // Capability state routes
    this.addCapabilityStateRoutes(app, registry);

    // Request routes
    this.addRequestRoutes(app, registry);

    this.app = app;
    return app;
  }

  /**
   * Get the built app
   */
  getApp(): HonoApp | null {
    return this.app;
  }

  /**
   * Add tool-related routes
   */
  private addToolRoutes(app: HonoApp, registry: LatticeRegistry): void {
    // GET /tools - List available tools
    app.get('/tools', async (c) => {
      try {
        const tools = registry.getAvailableTools();
        const toolList = tools.map((t) => ({
          id: `${t.capability}:${t.feature ? `${t.feature}:` : ''}${t.tool.id}`,
          capability: t.capability,
          feature: t.feature,
          name: t.tool.name,
          description: t.tool.description,
          parameters: t.tool.parameters,
          response: t.tool.response,
        }));
        return c.json({ tools: toolList });
      } catch (error) {
        return c.json(
          { error: 'Failed to list tools', message: String(error) },
          500
        );
      }
    });

    // POST /tools/:capability/:toolId - Execute a tool
    app.post('/tools/:capability/:toolId', async (c) => {
      try {
        const capability = c.req.param('capability');
        const toolId = c.req.param('toolId');
        const payload = await c.req.json();

        const tools = registry.getAvailableTools();
        const tool = tools.find(
          (t) => t.capability === capability && t.tool.id === toolId
        );

        if (!tool) {
          return c.json({ error: 'Tool not found' }, 404);
        }

        const context = registry.getContext();
        const result = await tool.handler(payload, {
          scopeType: context.scope.type,
          scopeId: context.scope.id,
          userId: context.userId,
          permissions: context.permissions,
        });

        return c.json({ result });
      } catch (error) {
        return c.json(
          { error: 'Tool execution failed', message: String(error) },
          500
        );
      }
    });

    // POST /tools/:capability/:featureId/:toolId - Execute a feature tool
    app.post('/tools/:capability/:featureId/:toolId', async (c) => {
      try {
        const capability = c.req.param('capability');
        const featureId = c.req.param('featureId');
        const toolId = c.req.param('toolId');
        const payload = await c.req.json();

        const tools = registry.getAvailableTools();
        const tool = tools.find(
          (t) =>
            t.capability === capability &&
            t.feature === featureId &&
            t.tool.id === toolId
        );

        if (!tool) {
          return c.json({ error: 'Tool not found' }, 404);
        }

        const context = registry.getContext();
        const result = await tool.handler(payload, {
          scopeType: context.scope.type,
          scopeId: context.scope.id,
          userId: context.userId,
          permissions: context.permissions,
        });

        return c.json({ result });
      } catch (error) {
        return c.json(
          { error: 'Tool execution failed', message: String(error) },
          500
        );
      }
    });
  }

  /**
   * Add data CRUD routes for a capability
   */
  private addDataRoutes(app: HonoApp, definition: LatticeCapabilityDefinition): void {
    const capabilityId = definition.id;

    if (!definition.data?.models) return;

    for (const model of definition.data.models) {
      const modelPath = `/${capabilityId}/data/${model.name.toLowerCase()}`;

      // GET /:capability/data/:model - List records
      app.get(modelPath, async (c) => {
        try {
          const registry = c.get<LatticeRegistry>(this.registryKey);
          const service = registry.getCapability(capabilityId);
          const dataContext = registry.getDataContext(capabilityId);

          // Parse query params for filtering
          const skip = parseInt(c.req.query('skip') ?? '0');
          const take = parseInt(c.req.query('take') ?? '50');

          const records = await dataContext.findMany(model.name, {
            skip,
            take,
          });

          return c.json({ data: records, meta: { skip, take } });
        } catch (error) {
          return c.json(
            { error: 'Failed to fetch records', message: String(error) },
            500
          );
        }
      });

      // GET /:capability/data/:model/:id - Get single record
      app.get(`${modelPath}/:id`, async (c) => {
        try {
          const registry = c.get<LatticeRegistry>(this.registryKey);
          const dataContext = registry.getDataContext(capabilityId);
          const id = c.req.param('id');

          const record = await dataContext.findOne(model.name, { id });

          if (!record) {
            return c.json({ error: 'Record not found' }, 404);
          }

          return c.json({ data: record });
        } catch (error) {
          return c.json(
            { error: 'Failed to fetch record', message: String(error) },
            500
          );
        }
      });

      // POST /:capability/data/:model - Create record
      app.post(modelPath, async (c) => {
        try {
          const registry = c.get<LatticeRegistry>(this.registryKey);
          const dataContext = registry.getDataContext(capabilityId);
          const data = await c.req.json<Record<string, unknown>>();

          const record = await dataContext.create(model.name, data);

          return c.json({ data: record }, 201);
        } catch (error) {
          return c.json(
            { error: 'Failed to create record', message: String(error) },
            500
          );
        }
      });

      // PATCH /:capability/data/:model/:id - Update record
      app.patch(`${modelPath}/:id`, async (c) => {
        try {
          const registry = c.get<LatticeRegistry>(this.registryKey);
          const dataContext = registry.getDataContext(capabilityId);
          const id = c.req.param('id');
          const data = await c.req.json<Record<string, unknown>>();

          const record = await dataContext.update(model.name, {
            where: { id },
            data,
          });

          return c.json({ data: record });
        } catch (error) {
          return c.json(
            { error: 'Failed to update record', message: String(error) },
            500
          );
        }
      });

      // DELETE /:capability/data/:model/:id - Delete record
      app.delete(`${modelPath}/:id`, async (c) => {
        try {
          const registry = c.get<LatticeRegistry>(this.registryKey);
          const dataContext = registry.getDataContext(capabilityId);
          const id = c.req.param('id');

          await dataContext.delete(model.name, { where: { id } });

          return c.json({ success: true });
        } catch (error) {
          return c.json(
            { error: 'Failed to delete record', message: String(error) },
            500
          );
        }
      });
    }
  }

  /**
   * Add request/response routes
   */
  private addRequestRoutes(app: HonoApp, registry: LatticeRegistry): void {
    // POST /:capability/requests/:requestId - Send a request
    app.post('/:capability/requests/:requestId', async (c) => {
      try {
        const capability = c.req.param('capability');
        const requestId = c.req.param('requestId');
        const payload = await c.req.json();

        const context = registry.getContext();
        const result = await registry.request(
          capability,
          requestId,
          payload,
          'api' // Source is the API layer
        );

        return c.json({ result });
      } catch (error) {
        return c.json(
          { error: 'Request failed', message: String(error) },
          500
        );
      }
    });
  }

  /**
   * Helper to parse scope from request headers or query params
   */
  private parseScopeFromRequest(c: HonoContext): ScopeContext {
    // Try headers first
    const scopeType = c.req.header('X-Lattice-Scope-Type') ?? c.req.query('scopeType') ?? 'root';
    const scopeId = c.req.header('X-Lattice-Scope-Id') ?? c.req.query('scopeId') ?? 'system';
    return { type: scopeType, id: scopeId };
  }

  /**
   * Add settings routes for capabilities
   */
  private addSettingsRoutes(app: HonoApp, registry: LatticeRegistry): void {
    // GET /capabilities/:capabilityId/settings - Get all settings for a capability
    app.get('/capabilities/:capabilityId/settings', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const scope = this.parseScopeFromRequest(c);

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        const settings = await reg.getAllSettings(capabilityId, scope);

        // Convert Map to object for JSON response
        const settingsObj: Record<string, unknown> = {};
        for (const [key, value] of settings) {
          settingsObj[key] = value;
        }

        return c.json({
          capabilityId,
          scope,
          settings: settingsObj
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to fetch settings', message: String(error) },
          500
        );
      }
    });

    // GET /capabilities/:capabilityId/settings/:key - Get a specific setting
    app.get('/capabilities/:capabilityId/settings/:key', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const key = c.req.param('key');
        const scope = this.parseScopeFromRequest(c);

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        const setting = await reg.getSettingAsync(capabilityId, key, scope);

        return c.json({
          capabilityId,
          key,
          scope,
          setting
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to fetch setting', message: String(error) },
          500
        );
      }
    });

    // PUT /capabilities/:capabilityId/settings/:key - Set a setting value
    app.put('/capabilities/:capabilityId/settings/:key', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const key = c.req.param('key');
        const scope = this.parseScopeFromRequest(c);
        const body = await c.req.json<{ value: unknown; locked?: boolean }>();

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        await reg.setSettingAsync({
          capabilityId,
          key,
          scope,
          value: body.value,
          locked: body.locked,
        });

        return c.json({
          success: true,
          capabilityId,
          key,
          scope,
          value: body.value,
          locked: body.locked ?? false,
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to set setting', message: String(error) },
          500
        );
      }
    });

    // DELETE /capabilities/:capabilityId/settings/:key - Delete a setting value at scope
    app.delete('/capabilities/:capabilityId/settings/:key', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const key = c.req.param('key');
        const scope = this.parseScopeFromRequest(c);

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        const deleted = await reg.deleteSettingAsync(capabilityId, key, scope);

        return c.json({
          success: deleted,
          capabilityId,
          key,
          scope,
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to delete setting', message: String(error) },
          500
        );
      }
    });
  }

  /**
   * Add capability state routes (enable/disable capabilities and features)
   */
  private addCapabilityStateRoutes(app: HonoApp, registry: LatticeRegistry): void {
    // GET /capabilities - List all capabilities with their state
    app.get('/capabilities', async (c) => {
      try {
        const scope = this.parseScopeFromRequest(c);
        const reg = c.get<LatticeRegistry>(this.registryKey);

        const definitions = reg.getAllDefinitions();
        const capabilities = await Promise.all(
          definitions.map(async (def) => {
            const state = await reg.getCapabilityStateAsync(def.id, scope);
            return {
              id: def.id,
              name: def.name,
              description: def.description,
              version: def.version,
              features: def.features.map((f) => ({
                id: f.id,
                name: f.name,
                description: f.description,
                permissions: f.permissions,
              })),
              ...state,
            };
          })
        );

        return c.json({ capabilities, scope });
      } catch (error) {
        return c.json(
          { error: 'Failed to list capabilities', message: String(error) },
          500
        );
      }
    });

    // GET /capabilities/:capabilityId - Get a single capability with state
    app.get('/capabilities/:capabilityId', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const scope = this.parseScopeFromRequest(c);
        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        const definitions = reg.getAllDefinitions();
        const def = definitions.find((d) => d.id === capabilityId);
        const state = await reg.getCapabilityStateAsync(capabilityId, scope);
        const featureStates = await reg.getFeatureStatesAsync(capabilityId, scope);

        return c.json({
          id: def!.id,
          name: def!.name,
          description: def!.description,
          version: def!.version,
          features: def!.features.map((f) => ({
            id: f.id,
            name: f.name,
            description: f.description,
            permissions: f.permissions,
            defaultEnabled: f.defaultEnabled,
            isEnabled: featureStates.get(f.id) ?? f.defaultEnabled ?? true,
          })),
          ...state,
          scope,
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to fetch capability', message: String(error) },
          500
        );
      }
    });

    // PUT /capabilities/:capabilityId/enabled - Enable/disable a capability
    app.put('/capabilities/:capabilityId/enabled', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const scope = this.parseScopeFromRequest(c);
        const body = await c.req.json<{ enabled: boolean }>();

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        await reg.setCapabilityEnabledAsync(capabilityId, body.enabled, scope);

        return c.json({
          success: true,
          capabilityId,
          enabled: body.enabled,
          scope,
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to update capability state', message: String(error) },
          500
        );
      }
    });

    // PUT /capabilities/:capabilityId/ai-enabled - Enable/disable AI for a capability
    app.put('/capabilities/:capabilityId/ai-enabled', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const scope = this.parseScopeFromRequest(c);
        const body = await c.req.json<{ enabled: boolean }>();

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        await reg.setCapabilityAiEnabledAsync(capabilityId, body.enabled, scope);

        return c.json({
          success: true,
          capabilityId,
          aiEnabled: body.enabled,
          scope,
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to update capability AI state', message: String(error) },
          500
        );
      }
    });

    // PUT /capabilities/:capabilityId/features/:featureId/enabled - Enable/disable a feature
    app.put('/capabilities/:capabilityId/features/:featureId/enabled', async (c) => {
      try {
        const capabilityId = c.req.param('capabilityId');
        const featureId = c.req.param('featureId');
        const scope = this.parseScopeFromRequest(c);
        const body = await c.req.json<{ enabled: boolean }>();

        const reg = c.get<LatticeRegistry>(this.registryKey);

        if (!reg.hasCapability(capabilityId)) {
          return c.json({ error: 'Capability not found' }, 404);
        }

        const feature = reg.getFeature(capabilityId, featureId);
        if (!feature) {
          return c.json({ error: 'Feature not found' }, 404);
        }

        await reg.setFeatureEnabledAsync(capabilityId, featureId, body.enabled, scope);

        return c.json({
          success: true,
          capabilityId,
          featureId,
          enabled: body.enabled,
          scope,
        });
      } catch (error) {
        return c.json(
          { error: 'Failed to update feature state', message: String(error) },
          500
        );
      }
    });
  }
}

/**
 * Create a Hono API handler with default configuration
 */
export function createHonoApiHandler(
  honoFactory: () => HonoApp,
  config?: Partial<HonoApiHandlerConfig>
): HonoApiHandler {
  return new HonoApiHandler({
    createApp: honoFactory,
    ...config,
  });
}
