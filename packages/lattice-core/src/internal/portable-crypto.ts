/**
 * Portable crypto helpers.
 *
 * These wrap the Web Crypto API and other universal globals so lattice-core
 * never has to `import 'node:crypto'`. Everything here works unchanged in
 * Node >= 20 and in modern browsers, keeping lattice-core safe to bundle for
 * the browser.
 */

/**
 * Generate a v4 UUID.
 *
 * `crypto.randomUUID` is available in Node >= 19 and every modern browser.
 */
export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Generate cryptographically strong random bytes.
 */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

/**
 * Encode bytes as a base64 string. `btoa` is a global in Node >= 16 and in
 * browsers.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/**
 * Decode a base64 string to bytes.
 */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
