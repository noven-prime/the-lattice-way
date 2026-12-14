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
  // Documentation hooks
  useCapabilityDocs,
  useActionDoc,
  useContextualTips,
  type ResolvedCapabilityDocs,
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
  // Documentation types
  CapabilityDocs,
  DocSection,
  ActionDoc,
  ContextualTip,
} from '@the-lattice-way/core';
