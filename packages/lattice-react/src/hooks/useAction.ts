/**
 * useAction Hook
 *
 * Hook for executing a specific action with type-safe parameters.
 */

import { useCallback, useState } from 'react';
import type { ActionExecutionResult } from '@the-lattice-way/core';
import { useLatticeContext } from '../provider/LatticeContext.js';

/**
 * Action execution state
 */
export interface ActionState<TResult = unknown> {
  /**
   * Whether the action is currently executing
   */
  isExecuting: boolean;

  /**
   * The last execution result (null if never executed)
   */
  lastResult: ActionExecutionResult<TResult> | null;

  /**
   * Error from the last execution (null if success or never executed)
   */
  error: Error | null;
}

/**
 * useAction return type
 */
export interface UseActionReturn<TParams = unknown, TResult = unknown> {
  /**
   * Execute the action with parameters
   */
  execute: (params: TParams) => Promise<ActionExecutionResult<TResult>>;

  /**
   * Current execution state
   */
  state: ActionState<TResult>;

  /**
   * Reset the state to initial values
   */
  reset: () => void;
}

/**
 * Hook for executing a specific action.
 *
 * @param actionId - The fully qualified action ID (capability:actionId)
 * @returns Action executor and state
 *
 * @example
 * ```tsx
 * function UserList() {
 *   const { execute, state } = useAction<{ limit: number }, { users: User[] }>(
 *     'user-management:listUsers'
 *   );
 *
 *   useEffect(() => {
 *     execute({ limit: 10 });
 *   }, [execute]);
 *
 *   if (state.isExecuting) return <Loading />;
 *   if (state.error) return <Error error={state.error} />;
 *   if (state.lastResult?.success) {
 *     return <UserTable users={state.lastResult.result.users} />;
 *   }
 *   return null;
 * }
 * ```
 */
export function useAction<TParams = unknown, TResult = unknown>(
  actionId: string
): UseActionReturn<TParams, TResult> {
  const { executeAction } = useLatticeContext();

  const [state, setState] = useState<ActionState<TResult>>({
    isExecuting: false,
    lastResult: null,
    error: null,
  });

  const execute = useCallback(
    async (params: TParams): Promise<ActionExecutionResult<TResult>> => {
      setState((prev) => ({
        ...prev,
        isExecuting: true,
        error: null,
      }));

      try {
        const result = await executeAction<TResult>(actionId, params);

        setState({
          isExecuting: false,
          lastResult: result,
          error: result.success ? null : new Error(result.error?.message ?? 'Unknown error'),
        });

        return result;
      } catch (error) {
        const errorObj = error instanceof Error ? error : new Error(String(error));

        setState({
          isExecuting: false,
          lastResult: null,
          error: errorObj,
        });

        return {
          success: false,
          error: {
            code: 'EXECUTION_ERROR',
            message: errorObj.message,
            details: error,
          },
          duration: 0,
        };
      }
    },
    [actionId, executeAction]
  );

  const reset = useCallback(() => {
    setState({
      isExecuting: false,
      lastResult: null,
      error: null,
    });
  }, []);

  return { execute, state, reset };
}
