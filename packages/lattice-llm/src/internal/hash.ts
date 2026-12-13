/**
 * Portable hashing helpers.
 *
 * These avoid a `node:crypto` import so lattice-llm — and therefore any
 * consumer that pulls it in through lattice-core — stays safe to bundle for
 * the browser.
 */

/**
 * SHA-256 hex digest via the Web Crypto API.
 *
 * Async because `crypto.subtle` is async. Available in Node >= 15 and in
 * browsers running in a secure context (HTTPS or localhost). Use this where a
 * cryptographically strong, non-reversible digest is required — e.g. hashing a
 * prompt for an audit record without persisting the prompt itself.
 */
export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Fast, synchronous, non-cryptographic 53-bit hash (cyrb53) rendered as hex.
 *
 * Use this for cache keys, where good distribution and a synchronous API
 * matter but cryptographic strength does not. Do not use it as a security or
 * privacy boundary — see {@link sha256Hex} for that.
 */
export function fastHashHex(value: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return hash.toString(16).padStart(14, '0');
}
