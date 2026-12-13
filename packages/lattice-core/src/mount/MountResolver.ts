/**
 * Mount Resolver
 *
 * Resolves which capabilities are available at a given Surface/Experience
 * intersection, filtering by access control and configuration.
 */

import type { AccessEngine } from '../access/AccessEngine.js';
import type { AccessContext } from '../access/types.js';
import type { MountPointConfig, MountedCapabilityOverride } from '../config/types.js';
import type { ExecutionContext } from '../types/context.js';
import type {
  SurfaceDefinition,
  ExperienceDefinition,
  CapabilityManifest,
  MountPoint,
  MountedCapability,
  MountResolutionContext,
  MountResolutionResult,
} from './types.js';

/**
 * Mount resolver configuration
 */
export interface MountResolverConfig {
  /**
   * Access engine for permission checks
   */
  accessEngine: AccessEngine;

  /**
   * Registered surfaces
   */
  surfaces: SurfaceDefinition[];

  /**
   * Registered experiences
   */
  experiences: ExperienceDefinition[];

  /**
   * Explicit mount point configurations.
   * When defined, capabilities at a matching surface+experience pair are restricted
   * to those listed in the mount config. Unmatched pairs fall back to allow/exclude behavior.
   */
  explicitMounts?: MountPointConfig[];
}

/**
 * Unsubscribe function
 */
export type Unsubscribe = () => void;

/**
 * Mount change event
 */
export interface MountChangeEvent {
  type: 'capability_registered' | 'capability_unregistered' | 'capability_updated';
  capabilityId: string;
  timestamp: number;
}

/**
 * Mount change callback
 */
export type MountChangeCallback = (event: MountChangeEvent) => void;

/**
 * Mount Resolver
 *
 * Determines which capabilities are available at each Surface/Experience
 * intersection, taking into account access control and configuration.
 *
 * @example
 * ```typescript
 * const resolver = new MountResolver({
 *   accessEngine,
 *   surfaces: [
 *     { id: 'web', name: 'Web Portal' },
 *     { id: 'api', name: 'REST API' },
 *   ],
 *   experiences: [
 *     { id: 'admin', name: 'Administrator' },
 *     { id: 'customer', name: 'Customer' },
 *   ],
 * });
 *
 * // Register a capability
 * resolver.registerCapability({
 *   id: 'user-management',
 *   version: '1.0.0',
 *   surfaces: { allowed: ['web', 'api'] },
 *   experiences: { allowed: ['admin'] },
 *   actions: [...],
 * });
 *
 * // Resolve mount point
 * const result = resolver.resolve({
 *   surfaceId: 'web',
 *   experienceId: 'admin',
 *   userScope: 'admin',
 * });
 * ```
 */
export class MountResolver {
  private readonly accessEngine: AccessEngine;
  private readonly surfaces: Map<string, SurfaceDefinition>;
  private readonly experiences: Map<string, ExperienceDefinition>;
  private readonly capabilities: Map<string, CapabilityManifest>;
  private readonly subscribers: Set<MountChangeCallback>;
  private readonly explicitMounts: Map<string, MountPointConfig>;

  // Cache for resolved mount points
  private readonly resolutionCache: Map<string, MountResolutionResult>;
  private cacheEnabled: boolean;

  constructor(config: MountResolverConfig) {
    this.accessEngine = config.accessEngine;
    this.surfaces = new Map(config.surfaces.map((s) => [s.id, s]));
    this.experiences = new Map(config.experiences.map((e) => [e.id, e]));
    this.capabilities = new Map();
    this.subscribers = new Set();
    this.resolutionCache = new Map();
    this.cacheEnabled = true;

    // Index explicit mounts by "surface:experience" key
    this.explicitMounts = new Map();
    if (config.explicitMounts) {
      for (const mount of config.explicitMounts) {
        this.explicitMounts.set(`${mount.surface}:${mount.experience}`, mount);
      }
    }
  }

  /**
   * Register a capability.
   */
  registerCapability(manifest: CapabilityManifest): void {
    this.capabilities.set(manifest.id, manifest);
    this.invalidateCache();
    this.notify({
      type: 'capability_registered',
      capabilityId: manifest.id,
      timestamp: Date.now(),
    });
  }

  /**
   * Unregister a capability.
   */
  unregisterCapability(capabilityId: string): void {
    if (this.capabilities.delete(capabilityId)) {
      this.invalidateCache();
      this.notify({
        type: 'capability_unregistered',
        capabilityId,
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Update a capability manifest.
   */
  updateCapability(manifest: CapabilityManifest): void {
    this.capabilities.set(manifest.id, manifest);
    this.invalidateCache();
    this.notify({
      type: 'capability_updated',
      capabilityId: manifest.id,
      timestamp: Date.now(),
    });
  }

  /**
   * Register a surface.
   */
  registerSurface(surface: SurfaceDefinition): void {
    this.surfaces.set(surface.id, surface);
    this.invalidateCache();
  }

  /**
   * Register an experience.
   */
  registerExperience(experience: ExperienceDefinition): void {
    this.experiences.set(experience.id, experience);
    this.invalidateCache();
  }

  /**
   * Resolve capabilities for a mount point.
   *
   * @param context - Resolution context
   * @returns Resolution result with mounted capabilities
   */
  resolve(context: MountResolutionContext): MountResolutionResult {
    const cacheKey = this.getCacheKey(context);

    // Check cache
    if (this.cacheEnabled) {
      const cached = this.resolutionCache.get(cacheKey);
      if (cached) {
        return cached;
      }
    }

    // Validate surface and experience exist
    if (!this.surfaces.has(context.surfaceId)) {
      throw new Error(`Unknown surface: ${context.surfaceId}`);
    }
    if (!this.experiences.has(context.experienceId)) {
      throw new Error(`Unknown experience: ${context.experienceId}`);
    }

    const mountPoint: MountPoint = {
      surfaceId: context.surfaceId,
      experienceId: context.experienceId,
    };

    // Build access context
    const accessContext: AccessContext = {
      userScope: context.userScope,
      attributes: {
        user: context.userAttributes ?? {},
        tenant: {},
        session: {},
        custom: {},
      },
    };

    // Filter and mount capabilities
    const mountedCapabilities: MountedCapability[] = [];

    // Check for explicit mount config
    const mountKey = `${context.surfaceId}:${context.experienceId}`;
    const explicitMount = this.explicitMounts.get(mountKey);

    for (const [, manifest] of this.capabilities) {
      // When explicit mounts are defined, only include listed capabilities
      let mountOverride: MountedCapabilityOverride | undefined;
      if (explicitMount) {
        mountOverride = explicitMount.capabilities.find(
          (c) => c.capabilityId === manifest.id
        );
        if (!mountOverride || mountOverride.enabled === false) {
          continue;
        }
      } else {
        // Fall back to allow/exclude pattern
        if (!this.isCapabilityAvailable(manifest, mountPoint)) {
          continue;
        }
      }

      // Check access control
      if (manifest.access) {
        const accessResult = this.accessEngine.checkAccess(
          accessContext,
          manifest.access
        );
        if (!accessResult.allowed) {
          continue;
        }
      }

      // Filter actions by access control
      const availableActions = manifest.actions.filter((action) => {
        if (!action.access) return true;
        const result = this.accessEngine.checkAccess(accessContext, action.access);
        return result.allowed;
      });

      // Get available features, respecting mount-level overrides
      const featureOverrides = mountOverride?.features;
      const availableFeatures = (manifest.features ?? [])
        .filter((feature) => {
          // Check mount-level feature override first
          if (featureOverrides && feature.id in featureOverrides) {
            return featureOverrides[feature.id];
          }
          if (feature.enabled === false) return false;
          if (!feature.access) return true;
          const result = this.accessEngine.checkAccess(accessContext, feature.access);
          return result.allowed;
        })
        .map((f) => f.id);

      // Determine AI enablement (mount override takes precedence)
      const aiEnabled = mountOverride?.aiEnabled ?? (manifest.ai?.enabled !== false);

      mountedCapabilities.push({
        capabilityId: manifest.id,
        mountPoint,
        actions: availableActions,
        features: availableFeatures,
        aiEnabled,
        priority: manifest.priority ?? 0,
      });
    }

    // Sort by priority (higher first)
    mountedCapabilities.sort((a, b) => b.priority - a.priority);

    // Calculate action counts
    const actionCount = mountedCapabilities.reduce(
      (sum, c) => sum + c.actions.length,
      0
    );
    const aiActionCount = mountedCapabilities.reduce(
      (sum, c) =>
        sum +
        c.actions.filter(
          (a) => a.ai?.enabled !== false && c.aiEnabled
        ).length,
      0
    );

    const result: MountResolutionResult = {
      mountPoint,
      capabilities: mountedCapabilities,
      actionCount,
      aiActionCount,
    };

    // Cache result
    if (this.cacheEnabled) {
      this.resolutionCache.set(cacheKey, result);
    }

    return result;
  }

  /**
   * Get capabilities available at a surface (any experience).
   */
  getCapabilitiesForSurface(surfaceId: string): CapabilityManifest[] {
    return Array.from(this.capabilities.values()).filter((manifest) =>
      this.isSurfaceAllowed(manifest, surfaceId)
    );
  }

  /**
   * Get capabilities available for an experience (any surface).
   */
  getCapabilitiesForExperience(experienceId: string): CapabilityManifest[] {
    return Array.from(this.capabilities.values()).filter((manifest) =>
      this.isExperienceAllowed(manifest, experienceId)
    );
  }

  /**
   * Get all mount points where a capability is available.
   */
  getCapabilityMountPoints(capabilityId: string): MountPoint[] {
    const manifest = this.capabilities.get(capabilityId);
    if (!manifest) return [];

    const mountPoints: MountPoint[] = [];

    for (const [surfaceId] of this.surfaces) {
      if (!this.isSurfaceAllowed(manifest, surfaceId)) continue;

      for (const [experienceId] of this.experiences) {
        if (!this.isExperienceAllowed(manifest, experienceId)) continue;

        mountPoints.push({ surfaceId, experienceId });
      }
    }

    return mountPoints;
  }

  /**
   * Get a capability manifest by ID.
   */
  getCapability(capabilityId: string): CapabilityManifest | undefined {
    return this.capabilities.get(capabilityId);
  }

  /**
   * Get all registered capability IDs.
   */
  getCapabilityIds(): string[] {
    return Array.from(this.capabilities.keys());
  }

  /**
   * Get all registered capability manifests.
   */
  getAllCapabilities(): CapabilityManifest[] {
    return Array.from(this.capabilities.values());
  }

  /**
   * Get all registered surfaces.
   */
  getSurfaces(): SurfaceDefinition[] {
    return Array.from(this.surfaces.values());
  }

  /**
   * Get all registered experiences.
   */
  getExperiences(): ExperienceDefinition[] {
    return Array.from(this.experiences.values());
  }

  /**
   * Get a specific surface.
   */
  getSurface(surfaceId: string): SurfaceDefinition | undefined {
    return this.surfaces.get(surfaceId);
  }

  /**
   * Get a specific experience.
   */
  getExperience(experienceId: string): ExperienceDefinition | undefined {
    return this.experiences.get(experienceId);
  }

  // ─────────────────────────────────────────────────────────────
  // v0.2.0 — Explicit mount point queries
  // ─────────────────────────────────────────────────────────────

  /**
   * Returns true if the capability is available at the current mount point.
   * Checks explicit mounts first, then falls back to allow/exclude patterns.
   */
  isCapabilityMounted(capabilityId: string, context: ExecutionContext): boolean {
    const surface = context.surface;
    const experience = context.experience;
    if (!surface || !experience) return true; // No mount context → allow

    const mountKey = `${surface}:${experience}`;
    const explicitMount = this.explicitMounts.get(mountKey);

    if (explicitMount) {
      const entry = explicitMount.capabilities.find((c) => c.capabilityId === capabilityId);
      return entry ? (entry.enabled !== false) : false;
    }

    // Fall back to manifest allow/exclude
    const manifest = this.capabilities.get(capabilityId);
    if (!manifest) return false;

    return this.isCapabilityAvailable(manifest, {
      surfaceId: surface,
      experienceId: experience,
    });
  }

  /**
   * Returns feature overrides for a capability at the current mount point.
   */
  getFeatureOverrides(
    capabilityId: string,
    context: ExecutionContext
  ): Record<string, boolean> {
    const surface = context.surface;
    const experience = context.experience;
    if (!surface || !experience) return {};

    const mountKey = `${surface}:${experience}`;
    const explicitMount = this.explicitMounts.get(mountKey);
    if (!explicitMount) return {};

    const entry = explicitMount.capabilities.find((c) => c.capabilityId === capabilityId);
    return entry?.features ?? {};
  }

  /**
   * Returns true if AI tools are enabled for this capability at this mount.
   */
  isAiEnabled(capabilityId: string, context: ExecutionContext): boolean {
    const surface = context.surface;
    const experience = context.experience;
    if (!surface || !experience) return true;

    const mountKey = `${surface}:${experience}`;
    const explicitMount = this.explicitMounts.get(mountKey);
    if (!explicitMount) return true;

    const entry = explicitMount.capabilities.find((c) => c.capabilityId === capabilityId);
    return entry?.aiEnabled ?? true;
  }

  /**
   * Returns all capabilities available at a given surface + experience.
   */
  getAvailableCapabilities(surface: string, experience: string): string[] {
    const mountKey = `${surface}:${experience}`;
    const explicitMount = this.explicitMounts.get(mountKey);

    if (explicitMount) {
      return explicitMount.capabilities
        .filter((c) => c.enabled !== false)
        .map((c) => c.capabilityId);
    }

    // Fall back to allow/exclude resolution
    const mountPoint: MountPoint = { surfaceId: surface, experienceId: experience };
    return Array.from(this.capabilities.values())
      .filter((m) => this.isCapabilityAvailable(m, mountPoint))
      .map((m) => m.id);
  }

  /**
   * Subscribe to mount changes.
   */
  subscribe(callback: MountChangeCallback): Unsubscribe {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  /**
   * Enable or disable caching.
   */
  setCacheEnabled(enabled: boolean): void {
    this.cacheEnabled = enabled;
    if (!enabled) {
      this.resolutionCache.clear();
    }
  }

  /**
   * Clear the resolution cache.
   */
  clearCache(): void {
    this.resolutionCache.clear();
  }

  /**
   * Check if a capability is available at a mount point.
   */
  private isCapabilityAvailable(
    manifest: CapabilityManifest,
    mountPoint: MountPoint
  ): boolean {
    return (
      this.isSurfaceAllowed(manifest, mountPoint.surfaceId) &&
      this.isExperienceAllowed(manifest, mountPoint.experienceId)
    );
  }

  /**
   * Check if a surface is allowed for a capability.
   */
  private isSurfaceAllowed(
    manifest: CapabilityManifest,
    surfaceId: string
  ): boolean {
    const { allowed, excluded } = manifest.surfaces;

    // Check exclusions first
    if (excluded?.includes(surfaceId)) {
      return false;
    }

    // Check allowed
    if (allowed === '*') {
      return true;
    }

    return allowed.includes(surfaceId);
  }

  /**
   * Check if an experience is allowed for a capability.
   */
  private isExperienceAllowed(
    manifest: CapabilityManifest,
    experienceId: string
  ): boolean {
    const { allowed, excluded } = manifest.experiences;

    // Check exclusions first
    if (excluded?.includes(experienceId)) {
      return false;
    }

    // Check allowed
    if (allowed === '*') {
      return true;
    }

    return allowed.includes(experienceId);
  }

  /**
   * Generate cache key for a resolution context.
   */
  private getCacheKey(context: MountResolutionContext): string {
    return `${context.surfaceId}:${context.experienceId}:${context.userScope}`;
  }

  /**
   * Invalidate the resolution cache.
   */
  private invalidateCache(): void {
    this.resolutionCache.clear();
  }

  /**
   * Notify subscribers of a change.
   */
  private notify(event: MountChangeEvent): void {
    for (const callback of this.subscribers) {
      try {
        callback(event);
      } catch (error) {
        console.error('Error in mount change subscriber:', error);
      }
    }
  }
}
