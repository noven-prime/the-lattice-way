/**
 * defineDocs — Type-safe factory for authoring capability documentation.
 *
 * Validates the docs structure and returns it unchanged.
 * Follows the same pattern as definePage() and defineActions().
 */

import type { CapabilityDocs } from './types.js';

/**
 * Define and validate capability documentation.
 *
 * @param docs - The capability documentation to validate
 * @returns The validated CapabilityDocs object
 * @throws Error if validation fails
 *
 * @example
 * ```typescript
 * import { defineDocs } from '@the-lattice-way/core';
 *
 * const docs = defineDocs({
 *   summary: 'Place trades, scan for signals, and manage orders.',
 *   sections: [
 *     {
 *       id: 'getting-started',
 *       title: 'Getting Started',
 *       content: 'Trading works through **signals** and **orders**...',
 *     },
 *   ],
 *   actionDocs: {
 *     placeOrder: {
 *       help: 'Submit an order to your connected broker.',
 *       examples: ['Place a market buy for 10 shares of AAPL'],
 *       warnings: ['Orders in live environments use real money.'],
 *     },
 *   },
 * });
 * ```
 */
export function defineDocs(docs: CapabilityDocs): CapabilityDocs {
  validateDocs(docs);
  return docs;
}

/**
 * Validate a CapabilityDocs object.
 *
 * @param docs - The docs to validate
 * @param actionIds - Optional list of known action IDs for cross-referencing
 * @throws Error if validation fails
 */
export function validateDocs(
  docs: CapabilityDocs,
  actionIds?: string[]
): void {
  // Summary is required and must be non-empty
  if (!docs.summary || docs.summary.trim().length === 0) {
    throw new Error('Capability docs require a non-empty summary');
  }

  // Section IDs must be unique
  if (docs.sections) {
    const ids = docs.sections.map((s) => s.id);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (duplicates.length > 0) {
      throw new Error(
        `Doc section ids must be unique within a capability: ${[...new Set(duplicates)].join(', ')}`
      );
    }
  }

  // Dev-only: warn if actionDocs references unknown action IDs
  if (
    docs.actionDocs &&
    actionIds &&
    typeof process !== 'undefined' &&
    process.env?.NODE_ENV !== 'production'
  ) {
    const docKeys = Object.keys(docs.actionDocs);
    const unknown = docKeys.filter((id) => !actionIds.includes(id));
    if (unknown.length > 0) {
      console.warn(
        `[Lattice] actionDocs references unknown action IDs: ${unknown.join(', ')}. ` +
          `These may be defined in features or may be typos.`
      );
    }
  }
}
