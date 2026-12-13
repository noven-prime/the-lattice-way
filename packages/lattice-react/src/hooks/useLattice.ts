/**
 * Legacy Lattice Hooks
 *
 * Backwards-compatible hooks for accessing Lattice services.
 * These provide compatibility with the old LatticeController-based API.
 */

import { useLatticeContextOrNull } from '../provider/index.js';
import type { CapabilityManifest, FeatureManifest, FeatureAvailability } from '@the-lattice-way/core';

/**
 * Hook to access a Lattice service by capability ID.
 * This is a legacy hook that maps to the new LatticeRuntime API or falls back
 * to the legacy LatticeController when in backwards-compatibility mode.
 *
 * @param capabilityId - The capability ID to access
 * @returns The service instance or null if not available
 *
 * @example
 * ```typescript
 * const service = useLattice<TenantManagementService>('tenant-management');
 * ```
 */
export function useLattice<T = unknown>(capabilityId: string): T | null {
  const context = useLatticeContextOrNull();
  if (!context) {
    return null;
  }

  // If we have a legacy controller, use it
  if (context.controller) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return context.controller.getCapability(capabilityId) as T | null;
  }

  // Otherwise, try the new runtime API
  if (!context.runtime) {
    return null;
  }

  // Get the capability from the runtime
  const capability: CapabilityManifest | undefined = context.runtime.getCapability(capabilityId);

  if (!capability) {
    return null;
  }

  // For legacy compatibility, return the capability's manifest
  // In the new architecture, capabilities don't have a "service" - they use actions
  // But for backwards compatibility, we return the capability manifest which can
  // be used to access actions
  return capability as unknown as T;
}

/**
 * Hook to check if a feature is enabled for a capability.
 * This is a legacy hook that maps to the new LatticeRuntime API or falls back
 * to the legacy LatticeController when in backwards-compatibility mode.
 *
 * Returns a FeatureAvailability object with `available`, `reason`, and `missing` fields.
 *
 * @param capabilityId - The capability ID
 * @param featureId - The feature ID to check
 * @returns FeatureAvailability object
 *
 * @example
 * ```typescript
 * const { available, reason, missing } = useLatticeFeature('tenant-management', 'domainManagement');
 * ```
 */
export function useLatticeFeature(
  capabilityId: string,
  featureId: string
): FeatureAvailability {
  const context = useLatticeContextOrNull();
  if (!context) {
    return { available: false, reason: 'not-found' };
  }

  // If we have a legacy controller, use it
  if (context.controller) {
    return context.controller.isFeatureAvailable(capabilityId, featureId);
  }

  // Otherwise, try the new runtime API
  if (!context.runtime) {
    return { available: false, reason: 'not-found' };
  }

  // Check if the feature is enabled in the runtime
  const capability: CapabilityManifest | undefined = context.runtime.getCapability(capabilityId);

  if (!capability) {
    return { available: false, reason: 'not-found' };
  }

  // Check if the feature exists and is enabled
  const feature: FeatureManifest | undefined = capability.features?.find(
    (f: FeatureManifest) => f.id === featureId
  );

  if (!feature) {
    return { available: false, reason: 'not-found' };
  }

  return { available: feature.enabled ?? false };
}
