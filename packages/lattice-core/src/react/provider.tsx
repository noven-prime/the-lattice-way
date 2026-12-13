/**
 * Lattice Provider
 *
 * React Context provider for the Lattice framework.
 */

import React, { createContext, useContext, useMemo } from 'react';
import type { LatticeController } from './controller.js';

/**
 * Context for the Lattice controller
 */
const LatticeContext = createContext<LatticeController | null>(null);

/**
 * Props for LatticeProvider
 */
export interface LatticeProviderProps {
  /** The LatticeController instance */
  controller: LatticeController;
  /** Child components */
  children: React.ReactNode;
}

/**
 * Lattice Provider Component
 *
 * Provides the LatticeController to the React component tree.
 *
 * @example
 * ```tsx
 * const controller = new LatticeController(registry);
 *
 * function App() {
 *   return (
 *     <LatticeProvider controller={controller}>
 *       <Dashboard />
 *     </LatticeProvider>
 *   );
 * }
 * ```
 */
export function LatticeProvider({
  controller,
  children,
}: LatticeProviderProps): React.ReactElement {
  // Memoize the context value to prevent unnecessary re-renders
  const value = useMemo(() => controller, [controller]);

  return (
    <LatticeContext.Provider value={value}>
      {children}
    </LatticeContext.Provider>
  );
}

/**
 * Hook to access the LatticeController
 *
 * @throws Error if used outside of LatticeProvider
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const controller = useLatticeController();
 *   const capability = controller.getCapability('system-admin');
 *   // ...
 * }
 * ```
 */
export function useLatticeController(): LatticeController {
  const controller = useContext(LatticeContext);

  if (!controller) {
    throw new Error(
      'useLatticeController must be used within a LatticeProvider'
    );
  }

  return controller;
}

/**
 * Hook to safely access the LatticeController (returns null if not in provider)
 */
export function useLatticeControllerOrNull(): LatticeController | null {
  return useContext(LatticeContext);
}

/**
 * Display name for debugging
 */
LatticeProvider.displayName = 'LatticeProvider';
