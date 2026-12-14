/**
 * Lattice Provider
 *
 * React provider component for the Lattice framework.
 * Initializes the runtime and provides context for hooks.
 */

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import type {
  LatticeRuntime,
  LatticeRuntimeLike,
  RuntimeUserContext,
  ActionExecutionResult,
  RegisteredAction,
  AITool,
  CapabilityManifest,
} from '@the-lattice-way/core';
import { LatticeContext, type LatticeContextValue } from './LatticeContext.js';

/**
 * Props for the Lattice Provider
 */
export interface LatticeProviderProps {
  /**
   * The Lattice runtime instance.
   *
   * Accepts the full {@link LatticeRuntime} or any {@link LatticeRuntimeLike}
   * implementation (e.g. a `RemoteLatticeRuntime` from `@the-lattice-way/client`
   * that proxies actions over HTTP to a server-side runtime).
   */
  runtime: LatticeRuntimeLike;

  /**
   * Current user context
   */
  userContext: RuntimeUserContext;

  /**
   * Initial surface ID
   */
  surfaceId: string;

  /**
   * Initial experience ID
   */
  experienceId: string;

  /**
   * Capabilities to register on mount
   */
  capabilities?: CapabilityManifest[];

  /**
   * Callback when initialization fails
   */
  onInitError?: (error: Error) => void;

  /**
   * Children to render
   */
  children: ReactNode;
}

/**
 * Lattice Provider Component
 *
 * Provides Lattice runtime context to all descendant components.
 *
 * @example
 * ```tsx
 * const runtime = new LatticeRuntime({ config: latticeConfig });
 *
 * function App() {
 *   return (
 *     <LatticeProvider
 *       runtime={runtime}
 *       userContext={{ id: 'user-1', scope: 'admin', attributes: {} }}
 *       surfaceId="web"
 *       experienceId="admin"
 *       capabilities={[userManagementCapability]}
 *     >
 *       <MyApp />
 *     </LatticeProvider>
 *   );
 * }
 * ```
 */
export function LatticeProvider({
  runtime,
  userContext,
  surfaceId: initialSurfaceId,
  experienceId: initialExperienceId,
  capabilities,
  onInitError,
  children,
}: LatticeProviderProps): React.ReactElement {
  const [initialized, setInitialized] = useState(false);
  const [surfaceId, setSurfaceId] = useState(initialSurfaceId);
  const [experienceId, setExperienceId] = useState(initialExperienceId);
  const [, forceUpdate] = useState({});

  // Initialize runtime and register capabilities
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        // Initialize runtime if not already initialized
        await runtime.initialize();

        // Register capabilities
        if (capabilities) {
          for (const capability of capabilities) {
            runtime.registerCapability(capability);
          }
        }

        // Set initial surface and experience
        runtime.setSurface(initialSurfaceId);
        runtime.setExperience(initialExperienceId);

        if (mounted) {
          setInitialized(true);
        }
      } catch (error) {
        if (mounted && onInitError) {
          onInitError(error instanceof Error ? error : new Error(String(error)));
        }
      }
    }

    init();

    // Subscribe to runtime events
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === 'capability_registered' || event.type === 'capability_unregistered') {
        // Force re-render when capabilities change
        forceUpdate({});
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [runtime, capabilities, initialSurfaceId, initialExperienceId, onInitError]);

  // Handle surface change
  const handleSetSurface = useCallback(
    (newSurfaceId: string) => {
      runtime.setSurface(newSurfaceId);
      setSurfaceId(newSurfaceId);
    },
    [runtime]
  );

  // Handle experience change
  const handleSetExperience = useCallback(
    (newExperienceId: string) => {
      runtime.setExperience(newExperienceId);
      setExperienceId(newExperienceId);
    },
    [runtime]
  );

  // Execute action
  const executeAction = useCallback(
    async <TResult = unknown>(
      actionId: string,
      params: unknown,
      isAiInvocation = false
    ): Promise<ActionExecutionResult<TResult>> => {
      return runtime.executeAction<TResult>({
        actionId,
        params,
        user: userContext,
        isAiInvocation,
      });
    },
    [runtime, userContext]
  );

  // Get available actions
  const getAvailableActions = useCallback((): RegisteredAction[] => {
    return runtime.getAvailableActions(userContext);
  }, [runtime, userContext]);

  // Get AI tools
  const getAITools = useCallback((): AITool[] => {
    return runtime.getAIToolsForCurrentMount(userContext);
  }, [runtime, userContext]);

  // Build context value
  const contextValue = useMemo<LatticeContextValue>(
    () => ({
      // The context value is typed against the full LatticeRuntime for the
      // benefit of richer hooks (e.g. useCapabilityDocs). A LatticeRuntimeLike
      // satisfies every method the core hooks actually call.
      runtime: runtime as unknown as LatticeRuntime,
      userContext,
      surfaceId,
      experienceId,
      initialized,
      executeAction,
      getAvailableActions,
      getAITools,
      setSurface: handleSetSurface,
      setExperience: handleSetExperience,
    }),
    [
      runtime,
      userContext,
      surfaceId,
      experienceId,
      initialized,
      executeAction,
      getAvailableActions,
      getAITools,
      handleSetSurface,
      handleSetExperience,
    ]
  );

  return (
    <LatticeContext.Provider value={contextValue}>
      {children}
    </LatticeContext.Provider>
  );
}

export default LatticeProvider;
