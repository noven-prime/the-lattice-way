/**
 * Lattice Context
 *
 * React context for accessing the Lattice runtime.
 */

import { createContext, useContext } from 'react';
import type {
  LatticeRuntime,
  RuntimeUserContext,
  ActionExecutionResult,
  RegisteredAction,
  AITool,
} from '@the-lattice-way/core';
import type { LatticeController } from '../legacy/LatticeController.js';

/**
 * Lattice context value
 */
export interface LatticeContextValue {
  /**
   * The Lattice runtime instance
   */
  runtime: LatticeRuntime;

  /**
   * Legacy controller (for backwards compatibility)
   * @deprecated Use runtime instead
   */
  controller?: LatticeController;

  /**
   * Current user context
   */
  userContext: RuntimeUserContext;

  /**
   * Current surface ID
   */
  surfaceId: string;

  /**
   * Current experience ID
   */
  experienceId: string;

  /**
   * Whether the runtime is initialized
   */
  initialized: boolean;

  /**
   * Execute an action
   */
  executeAction: <TResult = unknown>(
    actionId: string,
    params: unknown,
    isAiInvocation?: boolean
  ) => Promise<ActionExecutionResult<TResult>>;

  /**
   * Get available actions for the current context
   */
  getAvailableActions: () => RegisteredAction[];

  /**
   * Get AI tools for the current context
   */
  getAITools: () => AITool[];

  /**
   * Set the current surface
   */
  setSurface: (surfaceId: string) => void;

  /**
   * Set the current experience
   */
  setExperience: (experienceId: string) => void;
}

/**
 * Lattice context (starts as null until provider is mounted)
 */
export const LatticeContext = createContext<LatticeContextValue | null>(null);

/**
 * Hook to access the Lattice context.
 *
 * @throws If used outside of LatticeProvider
 */
export function useLatticeContext(): LatticeContextValue {
  const context = useContext(LatticeContext);

  if (!context) {
    throw new Error(
      'useLatticeContext must be used within a LatticeProvider. ' +
      'Make sure your component is wrapped in <LatticeProvider>.'
    );
  }

  return context;
}

/**
 * Hook to access the Lattice context, returning null if not available.
 */
export function useLatticeContextOrNull(): LatticeContextValue | null {
  return useContext(LatticeContext);
}
