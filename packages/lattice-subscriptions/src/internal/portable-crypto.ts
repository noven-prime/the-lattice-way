/**
 * Portable crypto helpers.
 *
 * Wraps the Web Crypto API so lattice-subscriptions never has to
 * `import 'node:crypto'`. Works unchanged in Node >= 20 and modern browsers,
 * so consumers can bundle this package for the browser.
 */

/**
 * Generate a v4 UUID.
 *
 * `crypto.randomUUID` is available in Node >= 19 and every modern browser.
 */
export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}
