/**
 * @the-lattice-way/react
 *
 * React integration for the Lattice capability framework.
 * Provides hooks and components for React applications.
 *
 * @packageDocumentation
 */

// Provider
export {
  LatticeProvider,
  type LatticeProviderProps,
  LatticeContext,
  useLatticeContext,
  useLatticeContextOrNull,
  type LatticeContextValue,
} from './provider/index.js';

// Hooks
export {
  useAction,
  type ActionState,
  type UseActionReturn,
  useActionState,
  type ActionExecutionEntry,
  type UseActionStateReturn,
  useAvailableActions,
  type UseAvailableActionsReturn,
  useAiTools,
  getToolSchema,
  getAllToolSchemas,
  buildAiSystemPrompt,
  type UseAiToolsReturn,
  // Documentation hooks (v0.2.1)
  useCapabilityDocs,
  useActionDoc,
  useContextualTips,
  type ResolvedCapabilityDocs,
  // Legacy hooks for backwards compatibility
  useLattice,
  useLatticeFeature,
} from './hooks/index.js';

// Re-export core types for convenience
export type {
  LatticeRuntime,
  RuntimeUserContext,
  ActionExecutionResult,
  RegisteredAction,
  AITool,
  CapabilityManifest,
  SurfaceDefinition,
  ExperienceDefinition,
  // Documentation types (v0.2.1)
  CapabilityDocs,
  DocSection,
  ActionDoc,
  ContextualTip,
} from '@the-lattice-way/core';

// =============================================================================
// Legacy Exports (Backwards Compatibility)
// =============================================================================

// Re-export LatticeRegistry and related types from headless
// These are used by applications that haven't migrated to the new API yet
export {
  LatticeRegistry,
  LatticeService,
  type LatticeConfig,
  type DataHandler,
  type LatticeCapabilityDefinition,
  type HandlerFunction,
  type ToolExecutionContext,
} from '@the-lattice-way/core/headless';

// Legacy LatticeController class for React applications
// This wraps LatticeRegistry and provides React-specific functionality
export { LatticeController } from './legacy/LatticeController.js';
