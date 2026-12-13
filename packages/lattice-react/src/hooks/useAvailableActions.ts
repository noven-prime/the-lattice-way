/**
 * useAvailableActions Hook
 *
 * Hook for getting available actions at the current mount point.
 */

import { useMemo } from 'react';
import type { RegisteredAction } from '@the-lattice-way/core';
import { useLatticeContext } from '../provider/LatticeContext.js';

/**
 * useAvailableActions return type
 */
export interface UseAvailableActionsReturn {
  /**
   * All available actions
   */
  actions: RegisteredAction[];

  /**
   * Actions grouped by capability
   */
  byCapability: Record<string, RegisteredAction[]>;

  /**
   * Get a specific action by ID
   */
  getAction: (actionId: string) => RegisteredAction | undefined;

  /**
   * Check if an action is available
   */
  hasAction: (actionId: string) => boolean;
}

/**
 * Hook for getting available actions at the current mount point.
 *
 * @param options - Optional filtering options
 * @returns Available actions and utilities
 *
 * @example
 * ```tsx
 * function ActionMenu() {
 *   const { actions, byCapability } = useAvailableActions();
 *
 *   return (
 *     <div>
 *       {Object.entries(byCapability).map(([capId, capActions]) => (
 *         <div key={capId}>
 *           <h3>{capId}</h3>
 *           <ul>
 *             {capActions.map((action) => (
 *               <li key={action.id}>{action.name}</li>
 *             ))}
 *           </ul>
 *         </div>
 *       ))}
 *     </div>
 *   );
 * }
 * ```
 */
export function useAvailableActions(options?: {
  /**
   * Filter to specific capability IDs
   */
  capabilityIds?: string[];

  /**
   * Filter to AI-enabled actions only
   */
  aiEnabledOnly?: boolean;

  /**
   * Filter to read-only actions only
   */
  readOnlyOnly?: boolean;
}): UseAvailableActionsReturn {
  const { getAvailableActions } = useLatticeContext();

  const actions = useMemo(() => {
    let result = getAvailableActions();

    // Filter by capability IDs
    if (options?.capabilityIds) {
      result = result.filter((a) =>
        options.capabilityIds!.includes(a.capabilityId)
      );
    }

    // Filter by AI enabled
    if (options?.aiEnabledOnly) {
      result = result.filter((a) => a.ai?.enabled !== false);
    }

    // Filter by read-only
    if (options?.readOnlyOnly) {
      result = result.filter((a) => a.ai?.readOnly === true);
    }

    return result;
  }, [getAvailableActions, options?.capabilityIds, options?.aiEnabledOnly, options?.readOnlyOnly]);

  // Group by capability
  const byCapability = useMemo(() => {
    return actions.reduce(
      (acc, action) => {
        if (!acc[action.capabilityId]) {
          acc[action.capabilityId] = [];
        }
        acc[action.capabilityId].push(action);
        return acc;
      },
      {} as Record<string, RegisteredAction[]>
    );
  }, [actions]);

  // Get action by ID
  const getAction = useMemo(() => {
    const actionMap = new Map(
      actions.map((a) => [`${a.capabilityId}:${a.id}`, a])
    );
    return (actionId: string) => actionMap.get(actionId);
  }, [actions]);

  // Check if action exists
  const hasAction = useMemo(() => {
    const actionSet = new Set(actions.map((a) => `${a.capabilityId}:${a.id}`));
    return (actionId: string) => actionSet.has(actionId);
  }, [actions]);

  return {
    actions,
    byCapability,
    getAction,
    hasAction,
  };
}
