/**
 * Lattice React Hooks
 *
 * Custom hooks for consuming Lattice capabilities in React components.
 */

import React, { useSyncExternalStore, useCallback, useMemo, useRef } from 'react';
import type { LatticeService } from '../service/lattice-service.js';
import type { FeatureAvailability } from '../types/index.js';
import { useLatticeController } from './provider.js';

/**
 * Hook to subscribe to controller updates and get a capability
 *
 * @example
 * ```tsx
 * function Dashboard() {
 *   const systemAdmin = useLattice<SystemAdminService>('system-admin');
 *
 *   if (!systemAdmin) {
 *     return <div>System Admin not available</div>;
 *   }
 *
 *   return <SystemAdminDashboard service={systemAdmin} />;
 * }
 * ```
 */
export function useLattice<T extends LatticeService>(
  capabilityId: string
): T | null {
  const controller = useLatticeController();

  const subscribe = useCallback(
    (callback: () => void) => controller.subscribe(callback),
    [controller]
  );

  const getSnapshot = useCallback(
    () => controller.getCapability<T>(capabilityId),
    [controller, capabilityId]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Hook to check if a feature is available
 *
 * Returns a FeatureAvailability object with `available`, `reason`, and `missing` fields.
 *
 * @example
 * ```tsx
 * function TransactionWidget({ fallback = null }) {
 *   const { available, reason, missing } = useLatticeFeature('accounting', 'view-balance');
 *
 *   if (!available && reason === 'requires-capability')
 *     return <FeatureUnavailable message={`Requires: ${missing}`} />;
 *   if (!available) return fallback;
 *
 *   return <TransactionWidgetInner />;
 * }
 * ```
 */
export function useLatticeFeature(
  capabilityId: string,
  featureId: string
): FeatureAvailability {
  const controller = useLatticeController();
  const cachedRef = useRef<FeatureAvailability>({ available: false, reason: 'not-found' });

  const subscribe = useCallback(
    (callback: () => void) => controller.subscribe(callback),
    [controller]
  );

  const getSnapshot = useCallback(() => {
    const result = controller.isFeatureAvailable(capabilityId, featureId);
    // Preserve referential stability for useSyncExternalStore
    const cached = cachedRef.current;
    if (
      cached.available === result.available &&
      cached.reason === result.reason &&
      cached.missing === result.missing
    ) {
      return cached;
    }
    cachedRef.current = result;
    return result;
  }, [controller, capabilityId, featureId]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Hook to get a setting value
 *
 * @example
 * ```tsx
 * function RefreshButton() {
 *   const interval = useLatticeSetting<number>('system-admin', 'refreshInterval');
 *   // Use interval for auto-refresh logic
 * }
 * ```
 */
export function useLatticeSetting<T>(
  capabilityId: string,
  key: string
): T | undefined {
  const controller = useLatticeController();

  const subscribe = useCallback(
    (callback: () => void) => controller.subscribe(callback),
    [controller]
  );

  const getSnapshot = useCallback(() => {
    try {
      return controller.getSetting<T>(capabilityId, key);
    } catch {
      return undefined;
    }
  }, [controller, capabilityId, key]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Hook to get all capabilities with availability info
 *
 * @example
 * ```tsx
 * function CapabilityList() {
 *   const capabilities = useLatticeCapabilities();
 *
 *   return (
 *     <ul>
 *       {capabilities.map(cap => (
 *         <li key={cap.id}>{cap.displayName}</li>
 *       ))}
 *     </ul>
 *   );
 * }
 * ```
 */
export function useLatticeCapabilities() {
  const controller = useLatticeController();

  const subscribe = useCallback(
    (callback: () => void) => controller.subscribe(callback),
    [controller]
  );

  const getSnapshot = useCallback(
    () => controller.getCapabilities(),
    [controller]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Hook to get available AI tools
 */
export function useLatticeTools() {
  const controller = useLatticeController();

  const subscribe = useCallback(
    (callback: () => void) => controller.subscribe(callback),
    [controller]
  );

  const getSnapshot = useCallback(
    () => controller.getAvailableTools(),
    [controller]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Hook to execute an AI tool
 *
 * @example
 * ```tsx
 * function SyncButton() {
 *   const { execute, loading, error } = useLatticeToolExecution(
 *     'accounting',
 *     'trigger-sync'
 *   );
 *
 *   return (
 *     <button onClick={() => execute({ accountId: '...' })} disabled={loading}>
 *       {loading ? 'Syncing...' : 'Sync Now'}
 *     </button>
 *   );
 * }
 * ```
 */
export function useLatticeToolExecution<TParams = unknown, TResult = unknown>(
  capabilityId: string,
  toolId: string
) {
  const controller = useLatticeController();

  const execute = useCallback(
    async (params: TParams): Promise<TResult> => {
      return controller.executeTool<TResult>(capabilityId, toolId, params);
    },
    [controller, capabilityId, toolId]
  );

  return { execute };
}

/**
 * Hook to check if context is available
 */
export function useLatticeContext() {
  const controller = useLatticeController();

  const subscribe = useCallback(
    (callback: () => void) => controller.subscribe(callback),
    [controller]
  );

  const getSnapshot = useCallback(() => {
    return {
      hasContext: controller.hasContext(),
      context: controller.getContext(),
    };
  }, [controller]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Higher-order component to wrap components with feature gate
 *
 * @example
 * ```tsx
 * const ProtectedWidget = withLatticeFeature(
 *   'accounting',
 *   'view-balance',
 *   TransactionWidget,
 *   <UpgradePrompt />
 * );
 * ```
 */
export function withLatticeFeature<P extends object>(
  capabilityId: string,
  featureId: string,
  Component: React.ComponentType<P>,
  Fallback: React.ReactNode = null
): React.FC<P> {
  const WrappedComponent: React.FC<P> = (props) => {
    const { available } = useLatticeFeature(capabilityId, featureId);

    if (!available) {
      return <>{Fallback}</>;
    }

    return <Component {...props} />;
  };

  WrappedComponent.displayName = `withLatticeFeature(${Component.displayName || Component.name})`;

  return WrappedComponent;
}
