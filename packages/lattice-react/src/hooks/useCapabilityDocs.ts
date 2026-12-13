/**
 * Capability Documentation Hooks
 *
 * React hooks for accessing capability documentation with access filtering.
 */

import { useMemo } from 'react';
import type {
  CapabilityDocs,
  DocSection,
  ActionDoc,
  ContextualTip,
} from '@the-lattice-way/core';
import { useLatticeContext } from '../provider/LatticeContext.js';

/**
 * Resolved capability documentation with sections filtered by user access.
 */
export interface ResolvedCapabilityDocs {
  summary: string;
  sections: DocSection[];
  actionDocs: Record<string, ActionDoc>;
  tips: ContextualTip[];
  relatedCapabilities: string[];
}

/**
 * Hook for accessing capability documentation.
 *
 * Returns docs with sections filtered by the current user's access context.
 * Sections without `requires` are always visible. Sections with `requires`
 * are only included if the user meets the access requirements.
 *
 * @param capabilityId - The capability to get docs for
 * @returns Resolved docs or null if capability has no docs
 *
 * @example
 * ```tsx
 * function HelpPanel({ capabilityId }: { capabilityId: string }) {
 *   const docs = useCapabilityDocs(capabilityId);
 *   if (!docs) return null;
 *
 *   return (
 *     <div>
 *       <p>{docs.summary}</p>
 *       {docs.sections.map((section) => (
 *         <section key={section.id}>
 *           <h2>{section.title}</h2>
 *           <div>{section.content}</div>
 *         </section>
 *       ))}
 *     </div>
 *   );
 * }
 * ```
 */
export function useCapabilityDocs(
  capabilityId: string
): ResolvedCapabilityDocs | null {
  const { runtime, userContext } = useLatticeContext();

  return useMemo(() => {
    const docs = runtime.getCapabilityDocs(capabilityId);
    if (!docs) return null;

    const accessEngine = runtime.getAccessEngine();
    const accessContext = {
      userScope: userContext.scope,
      attributes: {
        user: userContext.attributes,
        tenant: {},
        session: {},
        custom: {},
      },
    };

    const visibleSections = (docs.sections ?? []).filter((section) => {
      if (!section.requires) return true;
      return accessEngine.checkAccess(accessContext, section.requires).allowed;
    });

    return {
      summary: docs.summary,
      sections: visibleSections,
      actionDocs: docs.actionDocs ?? {},
      tips: docs.tips ?? [],
      relatedCapabilities: docs.relatedCapabilities ?? [],
    };
  }, [capabilityId, runtime, userContext]);
}

/**
 * Hook for accessing a single action's documentation.
 *
 * @param capabilityId - The capability the action belongs to
 * @param actionId - The action to get docs for
 * @returns ActionDoc or null
 *
 * @example
 * ```tsx
 * function ActionHelp({ capabilityId, actionId }: Props) {
 *   const doc = useActionDoc(capabilityId, actionId);
 *   if (!doc) return null;
 *
 *   return (
 *     <div>
 *       <p>{doc.help}</p>
 *       {doc.warnings?.map((w, i) => <p key={i} className="warning">{w}</p>)}
 *     </div>
 *   );
 * }
 * ```
 */
export function useActionDoc(
  capabilityId: string,
  actionId: string
): ActionDoc | null {
  const docs = useCapabilityDocs(capabilityId);
  return docs?.actionDocs[actionId] ?? null;
}

/**
 * Hook for accessing contextual tips from a capability.
 *
 * @param capabilityId - The capability to get tips for
 * @param trigger - Optional trigger to filter by
 * @returns Array of matching contextual tips
 *
 * @example
 * ```tsx
 * function FirstOrderTip({ capabilityId }: Props) {
 *   const tips = useContextualTips(capabilityId, 'first-order');
 *   return (
 *     <>
 *       {tips.map((tip, i) => <div key={i} className="tip">{tip.content}</div>)}
 *     </>
 *   );
 * }
 * ```
 */
export function useContextualTips(
  capabilityId: string,
  trigger?: string
): ContextualTip[] {
  const docs = useCapabilityDocs(capabilityId);
  if (!docs) return [];
  if (!trigger) return docs.tips;
  return docs.tips.filter((tip) => tip.trigger === trigger);
}
