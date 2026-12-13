/**
 * Lattice Provider
 *
 * React provider component for the Lattice framework.
 * Initializes the runtime and provides context for hooks.
 *
 * Supports both the new runtime-based API and the legacy controller-based API
 * for backwards compatibility.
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
import type { LatticeController } from '../legacy/LatticeController.js';
import { LatticeContext, type LatticeContextValue } from './LatticeContext.js';

/**
 * Props for the new runtime-based Lattice Provider
 */
export interface LatticeProviderRuntimeProps {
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
 * Props for the legacy controller-based Lattice Provider
 */
export interface LatticeProviderControllerProps {
  /**
   * The Lattice controller instance (legacy)
   */
  controller: LatticeController;

  /**
   * Children to render
   */
  children: ReactNode;
}

/**
 * Combined props type for Lattice Provider
 */
export type LatticeProviderProps = LatticeProviderRuntimeProps | LatticeProviderControllerProps;

/**
 * Type guard to check if props are controller-based (legacy)
 */
function isControllerProps(
  props: LatticeProviderProps
): props is LatticeProviderControllerProps {
  return 'controller' in props && props.controller !== undefined;
}

/**
 * Lattice Provider Component
 *
 * Provides Lattice runtime context to all descendant components.
 * Supports both the new runtime-based API and the legacy controller-based API.
 *
 * @example New Runtime API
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
 *
 * @example Legacy Controller API
 * ```tsx
 * const controller = new LatticeController(registry);
 *
 * function App() {
 *   return (
 *     <LatticeProvider controller={controller}>
 *       <MyApp />
 *     </LatticeProvider>
 *   );
 * }
 * ```
 */
export function LatticeProvider(props: LatticeProviderProps): React.ReactElement {
  // Handle legacy controller-based props
  if (isControllerProps(props)) {
    return <LegacyLatticeProvider {...props} />;
  }

  // Handle new runtime-based props
  return <RuntimeLatticeProvider {...props} />;
}

/**
 * Legacy Lattice Provider for controller-based API
 */
function LegacyLatticeProvider({
  controller,
  children,
}: LatticeProviderControllerProps): React.ReactElement {
  const [, forceUpdate] = useState({});

  // Subscribe to controller changes
  useEffect(() => {
    const unsubscribe = controller.subscribe(() => {
      forceUpdate({});
    });
    return unsubscribe;
  }, [controller]);

  // Build a minimal context for legacy mode
  // The runtime is not available in legacy mode, so hooks that require it
  // will need to fall back to controller-based access
  const contextValue = useMemo<LatticeContextValue>(
    () => ({
      runtime: null as unknown as LatticeRuntime,
      controller, // Expose controller for legacy hooks
      userContext: null as unknown as RuntimeUserContext,
      surfaceId: 'default',
      experienceId: 'default',
      initialized: true,
      executeAction: async () => {
        throw new Error('executeAction not available in legacy mode. Use controller.executeTool instead.');
      },
      getAvailableActions: () => [],
      getAITools: () => [],
      setSurface: () => {},
      setExperience: () => {},
    }),
    [controller]
  );

  return (
    <LatticeContext.Provider value={contextValue}>
      {children}
    </LatticeContext.Provider>
  );
}

/**
 * Runtime-based Lattice Provider (new API)
 */
function RuntimeLatticeProvider({
  runtime,
  userContext,
  surfaceId: initialSurfaceId,
  experienceId: initialExperienceId,
  capabilities,
  onInitError,
  children,
}: LatticeProviderRuntimeProps): React.ReactElement {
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
