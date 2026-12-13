/**
 * useActionState Hook
 *
 * Hook for subscribing to action execution state changes.
 */

import { useState, useEffect, useCallback } from 'react';
import type { ActionExecutionResult } from '@the-lattice-way/core';
import { useLatticeContext } from '../provider/LatticeContext.js';

/**
 * Action execution history entry
 */
export interface ActionExecutionEntry {
  /**
   * Action ID that was executed
   */
  actionId: string;

  /**
   * Execution timestamp
   */
  timestamp: number;

  /**
   * Whether execution succeeded
   */
  success: boolean;

  /**
   * Execution duration in ms
   */
  duration: number;

  /**
   * Error message if failed
   */
  error?: string;
}

/**
 * useActionState return type
 */
export interface UseActionStateReturn {
  /**
   * Recent action executions (most recent first)
   */
  history: ActionExecutionEntry[];

  /**
   * Whether any action is currently executing
   */
  isAnyExecuting: boolean;

  /**
   * Count of successful executions
   */
  successCount: number;

  /**
   * Count of failed executions
   */
  errorCount: number;

  /**
   * Clear the history
   */
  clearHistory: () => void;
}

/**
 * Default max history entries
 */
const DEFAULT_MAX_HISTORY = 100;

/**
 * Hook for subscribing to action execution state.
 *
 * @param options - Optional configuration
 * @returns Action state and history
 *
 * @example
 * ```tsx
 * function ActionHistory() {
 *   const { history, isAnyExecuting, successCount, errorCount } = useActionState();
 *
 *   return (
 *     <div>
 *       <p>Executing: {isAnyExecuting ? 'Yes' : 'No'}</p>
 *       <p>Success: {successCount} / Error: {errorCount}</p>
 *       <ul>
 *         {history.map((entry, i) => (
 *           <li key={i}>
 *             {entry.actionId} - {entry.success ? 'OK' : 'FAILED'} ({entry.duration}ms)
 *           </li>
 *         ))}
 *       </ul>
 *     </div>
 *   );
 * }
 * ```
 */
export function useActionState(options?: {
  /**
   * Maximum history entries to keep
   */
  maxHistory?: number;

  /**
   * Filter to specific action IDs
   */
  actionIds?: string[];
}): UseActionStateReturn {
  const { runtime } = useLatticeContext();
  const maxHistory = options?.maxHistory ?? DEFAULT_MAX_HISTORY;
  const actionIds = options?.actionIds;

  const [history, setHistory] = useState<ActionExecutionEntry[]>([]);
  const [isAnyExecuting, setIsAnyExecuting] = useState(false);
  const [executingActions] = useState(new Set<string>());

  // Subscribe to runtime events
  useEffect(() => {
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === 'action_executed') {
        const { actionId, success, duration } = event;

        // Check if we should track this action
        if (actionIds && !actionIds.includes(actionId)) {
          return;
        }

        // Remove from executing set
        executingActions.delete(actionId);
        setIsAnyExecuting(executingActions.size > 0);

        // Add to history
        setHistory((prev) => {
          const entry: ActionExecutionEntry = {
            actionId,
            timestamp: Date.now(),
            success,
            duration,
          };

          const newHistory = [entry, ...prev];
          return newHistory.slice(0, maxHistory);
        });
      }

      if (event.type === 'error') {
        // Track errors in history as well
        setHistory((prev) => {
          const entry: ActionExecutionEntry = {
            actionId: 'unknown',
            timestamp: Date.now(),
            success: false,
            duration: 0,
            error: event.message,
          };

          const newHistory = [entry, ...prev];
          return newHistory.slice(0, maxHistory);
        });
      }
    });

    return unsubscribe;
  }, [runtime, actionIds, maxHistory, executingActions]);

  // Calculate counts
  const successCount = history.filter((e) => e.success).length;
  const errorCount = history.filter((e) => !e.success).length;

  // Clear history callback
  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  return {
    history,
    isAnyExecuting,
    successCount,
    errorCount,
    clearHistory,
  };
}
