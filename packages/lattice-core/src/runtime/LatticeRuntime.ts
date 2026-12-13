/**
 * Lattice Runtime
 *
 * Main orchestrator for the Lattice framework. Coordinates all components
 * including access control, configuration, events, actions, and mount resolution.
 *
 * This replaces the previous LatticeRegistry with a more modular architecture.
 */

import { ScopeEngine } from '../access/ScopeEngine.js';
import { AccessEngine } from '../access/AccessEngine.js';
import { ConfigResolver } from '../config/ConfigResolver.js';
import { EventBus } from '../events/EventBus.js';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import { MountResolver } from '../mount/MountResolver.js';
import { PageRegistry } from '../pages/PageRegistry.js';
import { PageResolver } from '../pages/PageResolver.js';
import { InMemoryPersistenceProvider } from '../persistence/types.js';
import { GateRegistry } from '../gates/index.js';

import type { AccessContext } from '../access/types.js';
import type { LatticeConfig, SurfaceConfig, ExperienceConfig } from '../config/types.js';
import type { PersistenceProvider } from '../persistence/types.js';
import type { CapabilityEvent, EventHandler, EventVisibility } from '../events/types.js';
import type { ActionDefinition, RegisteredAction, ActionExecutionResult } from '../actions/types.js';
import type { CapabilityManifest, MountedCapability, MountResolutionResult, SurfaceDefinition, ExperienceDefinition, CapabilityDocs, ActionDoc } from '../mount/types.js';
import type { PageDefinition, ResolvedPage, PageResolutionResult } from '../pages/types.js';
import type {
  LatticeRuntimeConfig,
  RuntimeLogger,
  RuntimeState,
  RuntimeUserContext,
  ExecuteActionRequest,
  RuntimeEvent,
  RuntimeEventCallback,
  Unsubscribe,
  AITool,
  RegisterCapabilityOptions,
} from './types.js';

/**
 * Default console logger
 */
const defaultLogger: RuntimeLogger = {
  debug: (message, data) => console.debug(`[Lattice] ${message}`, data ?? ''),
  info: (message, data) => console.info(`[Lattice] ${message}`, data ?? ''),
  warn: (message, data) => console.warn(`[Lattice] ${message}`, data ?? ''),
  error: (message, error, data) => console.error(`[Lattice] ${message}`, error, data ?? ''),
};

/**
 * Lattice Runtime
 *
 * Central orchestrator for the Lattice framework.
 *
 * @example
 * ```typescript
 * // Create runtime
 * const runtime = new LatticeRuntime({
 *   config: latticeConfig,
 *   persistence: azureStorageProvider,
 * });
 *
 * // Initialize
 * await runtime.initialize();
 *
 * // Register capability
 * runtime.registerCapability(userManagementCapability);
 *
 * // Set surface/experience
 * runtime.setSurface('web');
 * runtime.setExperience('admin');
 *
 * // Execute action
 * const result = await runtime.executeAction({
 *   actionId: 'user-management:listUsers',
 *   params: { limit: 10 },
 *   user: { id: 'user-1', scope: 'admin', attributes: {} },
 * });
 *
 * // Get AI tools
 * const tools = runtime.getAITools({
 *   userScope: 'admin',
 *   attributes: { user: {}, tenant: {}, session: {}, custom: {} },
 * });
 * ```
 */
export class LatticeRuntime {
  private readonly config: LatticeConfig;
  private readonly logger: RuntimeLogger;
  private readonly devMode: boolean;

  // Core components
  private readonly scopeEngine: ScopeEngine;
  private readonly accessEngine: AccessEngine;
  private readonly configResolver: ConfigResolver;
  private readonly eventBus: EventBus;
  private readonly actionRegistry: ActionRegistry;
  private readonly mountResolver: MountResolver;
  private readonly pageRegistry: PageRegistry;
  private readonly pageResolver: PageResolver;
  private readonly persistence: PersistenceProvider;
  /** Pre-action gate registry (v0.3.0). Public so applications register gates against it. */
  public readonly gates: GateRegistry = new GateRegistry();

  // Runtime state
  private initialized = false;
  private currentSurface?: string;
  private currentExperience?: string;
  private readonly subscribers = new Set<RuntimeEventCallback>();

  constructor(runtimeConfig: LatticeRuntimeConfig) {
    this.config = runtimeConfig.config;
    this.logger = runtimeConfig.logger ?? defaultLogger;
    this.devMode = runtimeConfig.devMode ?? false;
    this.persistence = runtimeConfig.persistence ?? new InMemoryPersistenceProvider();

    // Initialize scope engine
    this.scopeEngine = new ScopeEngine(this.config.scopes);

    // Initialize access engine
    this.accessEngine = new AccessEngine({
      scopeEngine: this.scopeEngine,
    });

    // Initialize config resolver
    this.configResolver = new ConfigResolver({
      config: this.config,
      persistence: this.persistence,
      accessEngine: this.accessEngine,
    });

    // Initialize event bus
    this.eventBus = new EventBus();

    // Initialize action registry
    this.actionRegistry = new ActionRegistry({
      accessEngine: this.accessEngine,
      validateParams: true,
      dataHandler: runtimeConfig.dataHandler,
      onError: (error, actionId) => {
        this.logger.error(`Action error: ${actionId}`, error);
        this.notify({
          type: 'error',
          code: error.code,
          message: error.message,
          details: error.details,
        });
      },
    });

    // Initialize mount resolver
    const surfaces = this.buildSurfaceDefinitions();
    const experiences = this.buildExperienceDefinitions();

    this.mountResolver = new MountResolver({
      accessEngine: this.accessEngine,
      surfaces,
      experiences,
    });

    // Initialize page registry and resolver
    this.pageRegistry = new PageRegistry({
      strictMode: !this.devMode,
      validateOnRegister: true,
    });

    this.pageResolver = new PageResolver({
      pageRegistry: this.pageRegistry,
      accessEngine: this.accessEngine,
      getCapabilityManifest: (id) => this.mountResolver.getCapability(id),
      isCapabilityEnabled: () => true, // TODO: integrate with config resolver
      cacheEnabled: true,
      warnOnVersionMismatch: true,
      allowPartialResolution: true,
    });

    this.logger.debug('LatticeRuntime created', {
      appId: this.config.app.id,
      surfaces: surfaces.length,
      experiences: experiences.length,
    });
  }

  /**
   * Initialize the runtime.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      this.logger.warn('Runtime already initialized');
      return;
    }

    this.logger.info('Initializing LatticeRuntime');

    // Initialize persistence
    await this.persistence.initialize({});

    // Set default surface and experience if configured
    const surfaceIds = Object.keys(this.config.surfaces);
    const experienceIds = Object.keys(this.config.experiences);

    if (surfaceIds.length > 0) {
      this.currentSurface = surfaceIds[0];
    }
    if (experienceIds.length > 0) {
      this.currentExperience = experienceIds[0];
    }

    this.initialized = true;
    this.notify({ type: 'initialized' });

    this.logger.info('LatticeRuntime initialized', {
      surface: this.currentSurface,
      experience: this.currentExperience,
    });
  }

  /**
   * Register a capability with the runtime.
   */
  registerCapability(
    manifest: CapabilityManifest,
    options?: RegisterCapabilityOptions
  ): void {
    this.ensureInitialized();

    // Apply options overrides
    const effectiveManifest = {
      ...manifest,
      priority: options?.priority ?? manifest.priority,
      ai: {
        ...manifest.ai,
        enabled: options?.aiEnabled ?? manifest.ai?.enabled,
      },
    };

    // Register with mount resolver
    this.mountResolver.registerCapability(effectiveManifest);

    // Register actions with action registry
    this.actionRegistry.register(manifest.id, manifest.actions);

    // Register feature-specific actions
    if (manifest.features) {
      for (const feature of manifest.features) {
        if (feature.actions) {
          this.actionRegistry.register(manifest.id, feature.actions, feature.id);
        }
      }
    }

    // Register capability with event bus
    this.eventBus.registerCapability(manifest.id);

    // Register events if configured
    if (manifest.events?.emits) {
      for (const event of manifest.events.emits) {
        this.eventBus.registerEvent(
          manifest.id,
          event.name,
          event.visibility,
          {
            name: event.name,
            description: event.description,
            payloadSchema: event.schema,
          }
        );
      }
    }

    this.logger.info(`Capability registered: ${manifest.id}`, {
      actions: manifest.actions.length,
      features: manifest.features?.length ?? 0,
    });

    this.notify({ type: 'capability_registered', capabilityId: manifest.id });
  }

  /**
   * Unregister a capability.
   */
  unregisterCapability(capabilityId: string): void {
    this.ensureInitialized();

    this.mountResolver.unregisterCapability(capabilityId);
    this.actionRegistry.unregister(capabilityId);

    this.logger.info(`Capability unregistered: ${capabilityId}`);
    this.notify({ type: 'capability_unregistered', capabilityId });
  }

  /**
   * Set the current surface.
   */
  setSurface(surfaceId: string): void {
    this.ensureInitialized();

    if (!this.config.surfaces[surfaceId]) {
      throw new Error(`Unknown surface: ${surfaceId}`);
    }

    this.currentSurface = surfaceId;
    this.mountResolver.clearCache();

    this.logger.debug(`Surface changed: ${surfaceId}`);
    this.notify({ type: 'surface_changed', surfaceId });
  }

  /**
   * Set the current experience.
   */
  setExperience(experienceId: string): void {
    this.ensureInitialized();

    if (!this.config.experiences[experienceId]) {
      throw new Error(`Unknown experience: ${experienceId}`);
    }

    this.currentExperience = experienceId;
    this.mountResolver.clearCache();

    this.logger.debug(`Experience changed: ${experienceId}`);
    this.notify({ type: 'experience_changed', experienceId });
  }

  /**
   * Execute an action.
   */
  async executeAction<TResult = unknown>(
    request: ExecuteActionRequest
  ): Promise<ActionExecutionResult<TResult>> {
    this.ensureInitialized();

    const result = await this.actionRegistry.execute<unknown, TResult>({
      actionId: request.actionId,
      params: request.params,
      user: request.user,
      isAiInvocation: request.isAiInvocation,
    });

    this.notify({
      type: 'action_executed',
      actionId: request.actionId,
      success: result.success,
      duration: result.duration,
    });

    return result;
  }

  /**
   * Get the current mount resolution.
   */
  getCurrentMount(userContext: RuntimeUserContext): MountResolutionResult | null {
    this.ensureInitialized();

    if (!this.currentSurface || !this.currentExperience) {
      return null;
    }

    return this.mountResolver.resolve({
      surfaceId: this.currentSurface,
      experienceId: this.currentExperience,
      userScope: userContext.scope,
      userAttributes: userContext.attributes,
    });
  }

  /**
   * Get available actions for the current mount point.
   */
  getAvailableActions(userContext: RuntimeUserContext): RegisteredAction[] {
    const mount = this.getCurrentMount(userContext);
    if (!mount) return [];

    return mount.capabilities.flatMap((c) =>
      c.actions.map((a) => ({
        ...a,
        capabilityId: c.capabilityId,
      }))
    );
  }

  /**
   * Get AI tools available for the given access context.
   */
  getAITools(accessContext: AccessContext): AITool[] {
    this.ensureInitialized();

    const aiActions = this.actionRegistry.getAITools(accessContext);

    return aiActions
      .filter((action) => action.ai?.enabled !== false)
      .map((action) => this.actionToAITool(action));
  }

  /**
   * Get AI tools for the current mount point.
   */
  getAIToolsForCurrentMount(userContext: RuntimeUserContext): AITool[] {
    const mount = this.getCurrentMount(userContext);
    if (!mount) return [];

    const accessContext: AccessContext = {
      userScope: userContext.scope,
      attributes: {
        user: userContext.attributes,
        tenant: {},
        session: {},
        custom: {},
      },
    };

    const tools: AITool[] = [];

    for (const capability of mount.capabilities) {
      if (!capability.aiEnabled) continue;

      for (const action of capability.actions) {
        if (action.ai?.enabled === false) continue;

        // Check action-level access
        if (action.access) {
          const result = this.accessEngine.checkAccess(accessContext, action.access);
          if (!result.allowed) continue;
        }

        tools.push(
          this.actionToAITool({
            ...action,
            capabilityId: capability.capabilityId,
          })
        );
      }
    }

    return tools;
  }

  /**
   * Emit an event.
   */
  emitEvent<T>(event: CapabilityEvent<T>): void {
    this.ensureInitialized();
    this.eventBus.emit(event);
  }

  /**
   * Subscribe to an event.
   */
  subscribeToEvent(
    source: string,
    eventName: string,
    handler: EventHandler
  ): Unsubscribe {
    this.ensureInitialized();
    return this.eventBus.on({
      capability: source,
      event: eventName,
      handler,
      optional: true,
    });
  }

  /**
   * Get a configuration value.
   */
  async resolveConfig<T>(
    entityType: 'surface' | 'experience' | 'capability' | 'feature',
    entityId: string,
    accessContext: AccessContext
  ): Promise<T | null> {
    this.ensureInitialized();

    const result = await this.configResolver.resolve<T>({
      entityType,
      entityId,
      context: accessContext,
    });

    return result.value;
  }

  /**
   * Set a configuration value.
   */
  async setPersistedConfig<T>(
    entityType: 'surface' | 'experience' | 'capability' | 'feature',
    entityId: string,
    value: T,
    scope: { tenantId?: string; userId?: string } = {},
    modifiedBy: string = 'system'
  ): Promise<void> {
    this.ensureInitialized();

    await this.persistence.setConfig({
      entityType,
      entityId,
      scope,
      value,
      metadata: {
        modifiedBy,
      },
    });
  }

  /**
   * Check if AI is enabled for an entity.
   */
  async isAIEnabled(
    entityType: 'capability' | 'feature',
    entityId: string,
    accessContext: AccessContext
  ): Promise<boolean> {
    this.ensureInitialized();
    return this.configResolver.isAIEnabled(entityType, entityId, accessContext);
  }

  /**
   * Get runtime state.
   */
  getState(): RuntimeState {
    const capabilities = this.mountResolver.getCapabilityIds();
    const actions = this.actionRegistry.getActions();
    const aiActions = actions.filter((a) => a.ai?.enabled !== false);

    return {
      initialized: this.initialized,
      currentSurface: this.currentSurface,
      currentExperience: this.currentExperience,
      capabilityCount: capabilities.length,
      actionCount: actions.length,
      aiActionCount: aiActions.length,
    };
  }

  /**
   * Get the scope engine.
   */
  getScopeEngine(): ScopeEngine {
    return this.scopeEngine;
  }

  /**
   * Get the access engine.
   */
  getAccessEngine(): AccessEngine {
    return this.accessEngine;
  }

  /**
   * Get the config resolver.
   */
  getConfigResolver(): ConfigResolver {
    return this.configResolver;
  }

  /**
   * Get the event bus.
   */
  getEventBus(): EventBus {
    return this.eventBus;
  }

  /**
   * Get the action registry.
   */
  getActionRegistry(): ActionRegistry {
    return this.actionRegistry;
  }

  /**
   * Get the mount resolver.
   */
  getMountResolver(): MountResolver {
    return this.mountResolver;
  }

  /**
   * Get the page registry.
   */
  getPageRegistry(): PageRegistry {
    return this.pageRegistry;
  }

  /**
   * Get the page resolver.
   */
  getPageResolver(): PageResolver {
    return this.pageResolver;
  }

  /**
   * Register a page definition.
   */
  registerPage(definition: PageDefinition): void {
    this.ensureInitialized();
    this.pageRegistry.register(definition);

    this.logger.info(`Page registered: ${definition.id}`, {
      capabilities: definition.composition.capabilities.length,
      variants: Object.keys(definition.variants ?? {}).length,
    });

    this.notify({ type: 'page_registered', pageId: definition.id });
  }

  /**
   * Register multiple page definitions.
   */
  registerPages(definitions: PageDefinition[]): void {
    for (const definition of definitions) {
      this.registerPage(definition);
    }
  }

  /**
   * Unregister a page.
   */
  unregisterPage(pageId: string): boolean {
    this.ensureInitialized();
    const result = this.pageRegistry.unregister(pageId);

    if (result) {
      this.logger.info(`Page unregistered: ${pageId}`);
      this.notify({ type: 'page_unregistered', pageId });
    }

    return result;
  }

  /**
   * Resolve a page for the current mount point and user context.
   *
   * @param pageId - The page ID to resolve
   * @param userContext - User context for access checking
   * @param options - Additional resolution options
   * @returns The resolved page or null if not accessible
   */
  resolvePage(
    pageId: string,
    userContext: RuntimeUserContext,
    options?: { forceVariant?: string }
  ): ResolvedPage | null {
    this.ensureInitialized();

    if (!this.currentSurface || !this.currentExperience) {
      this.logger.warn('Cannot resolve page: no surface/experience set');
      return null;
    }

    const result = this.pageResolver.resolvePage(pageId, {
      mountPoint: {
        surfaceId: this.currentSurface,
        experienceId: this.currentExperience,
      },
      accessContext: {
        userScope: userContext.scope,
        attributes: {
          user: { id: userContext.id, ...userContext.attributes },
          tenant: {},
          session: {},
          custom: {},
        },
      },
      forceVariant: options?.forceVariant,
    });

    if (result.success && result.page) {
      this.notify({
        type: 'page_resolved',
        pageId,
        variant: result.page.variant || undefined,
      });
      return result.page;
    }

    if (result.accessDenied) {
      this.logger.debug(`Page access denied: ${pageId}`, { error: result.error });
    }

    return null;
  }

  /**
   * Resolve a page by route.
   *
   * @param route - The route path to resolve
   * @param userContext - User context for access checking
   * @param options - Additional resolution options
   * @returns The resolved page or null if not accessible
   */
  resolvePageByRoute(
    route: string,
    userContext: RuntimeUserContext,
    options?: { forceVariant?: string }
  ): ResolvedPage | null {
    this.ensureInitialized();

    if (!this.currentSurface || !this.currentExperience) {
      this.logger.warn('Cannot resolve page: no surface/experience set');
      return null;
    }

    const result = this.pageResolver.resolvePageByRoute(route, {
      mountPoint: {
        surfaceId: this.currentSurface,
        experienceId: this.currentExperience,
      },
      accessContext: {
        userScope: userContext.scope,
        attributes: {
          user: { id: userContext.id, ...userContext.attributes },
          tenant: {},
          session: {},
          custom: {},
        },
      },
      forceVariant: options?.forceVariant,
    });

    if (result.success && result.page) {
      this.notify({
        type: 'page_resolved',
        pageId: result.page.pageId,
        variant: result.page.variant || undefined,
      });
      return result.page;
    }

    return null;
  }

  /**
   * Get a page definition by ID.
   */
  getPage(pageId: string): PageDefinition | undefined {
    return this.pageRegistry.get(pageId);
  }

  /**
   * Get all registered pages.
   */
  getPages(): PageDefinition[] {
    return this.pageRegistry.getAll();
  }

  /**
   * Get the application config.
   */
  getLatticeConfig(): LatticeConfig {
    return this.config;
  }

  /**
   * Get all registered surfaces.
   */
  getSurfaces(): SurfaceDefinition[] {
    return this.mountResolver.getSurfaces();
  }

  /**
   * Get all registered experiences.
   */
  getExperiences(): ExperienceDefinition[] {
    return this.mountResolver.getExperiences();
  }

  /**
   * Get a capability manifest.
   */
  getCapability(capabilityId: string): CapabilityManifest | undefined {
    return this.mountResolver.getCapability(capabilityId);
  }

  /**
   * Get documentation for a specific capability.
   */
  getCapabilityDocs(capabilityId: string): CapabilityDocs | undefined {
    return this.mountResolver.getCapability(capabilityId)?.docs;
  }

  /**
   * Get documentation for all registered capabilities that have docs.
   */
  getAllDocs(): Array<{ capabilityId: string; name: string; docs: CapabilityDocs }> {
    return this.mountResolver
      .getAllCapabilities()
      .filter((c) => c.docs != null)
      .map((c) => ({
        capabilityId: c.id,
        name: c.name,
        docs: c.docs!,
      }));
  }

  /**
   * Get action-level documentation for a specific action within a capability.
   */
  getActionDoc(capabilityId: string, actionId: string): ActionDoc | undefined {
    return this.getCapabilityDocs(capabilityId)?.actionDocs?.[actionId];
  }

  /**
   * Get the persistence provider.
   */
  getPersistence(): PersistenceProvider {
    return this.persistence;
  }

  /**
   * Subscribe to runtime events.
   */
  subscribe(callback: RuntimeEventCallback): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  /**
   * Build surface definitions from config.
   */
  private buildSurfaceDefinitions(): SurfaceDefinition[] {
    return Object.entries(this.config.surfaces).map(([id, config]) => ({
      id,
      name: config.name,
      description: config.description,
      config: config.config,
    }));
  }

  /**
   * Build experience definitions from config.
   */
  private buildExperienceDefinitions(): ExperienceDefinition[] {
    return Object.entries(this.config.experiences).map(([id, config]) => ({
      id,
      name: config.name,
      description: config.description,
      defaultScopes: config.defaultScopes,
      config: config.config,
    }));
  }

  /**
   * Convert a registered action to an AI tool.
   */
  private actionToAITool(action: RegisteredAction): AITool {
    return {
      id: `${action.capabilityId}:${action.featureId ? action.featureId + ':' : ''}${action.id}`,
      name: action.name,
      description: action.ai?.description ?? action.description,
      capabilityId: action.capabilityId,
      featureId: action.featureId,
      inputSchema: {
        type: 'object',
        properties: action.params?.properties ?? {},
        required: action.params?.required as string[] | undefined,
      },
      readOnly: action.ai?.readOnly ?? false,
      requiresConfirmation: action.ai?.requiresConfirmation ?? false,
      hints: action.ai?.hints,
      examples: action.ai?.examples,
    };
  }

  /**
   * Ensure the runtime is initialized.
   */
  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error('LatticeRuntime not initialized. Call initialize() first.');
    }
  }

  /**
   * Notify subscribers of an event.
   */
  private notify(event: RuntimeEvent): void {
    for (const callback of this.subscribers) {
      try {
        callback(event);
      } catch (error) {
        this.logger.error('Error in runtime event subscriber', error);
      }
    }
  }
}
