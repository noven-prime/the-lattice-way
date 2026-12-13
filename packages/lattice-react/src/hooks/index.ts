/**
 * Hooks Module
 *
 * React hooks for the Lattice framework.
 */

export { useAction, type ActionState, type UseActionReturn } from './useAction.js';
export {
  useActionState,
  type ActionExecutionEntry,
  type UseActionStateReturn,
} from './useActionState.js';
export {
  useAvailableActions,
  type UseAvailableActionsReturn,
} from './useAvailableActions.js';
export {
  useAiTools,
  getToolSchema,
  getAllToolSchemas,
  buildAiSystemPrompt,
  type UseAiToolsReturn,
} from './useAiTools.js';
export {
  useCapabilityDocs,
  useActionDoc,
  useContextualTips,
  type ResolvedCapabilityDocs,
} from './useCapabilityDocs.js';

// Legacy hooks for backwards compatibility
export { useLattice, useLatticeFeature } from './useLattice.js';
