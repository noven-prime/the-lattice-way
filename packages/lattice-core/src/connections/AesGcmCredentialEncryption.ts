import {
  base64ToBytes,
  bytesToBase64,
  randomBytes,
} from '../internal/portable-crypto.js';
import type { CredentialEncryption } from './types.js';

const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface AesGcmCredentialEncryptionOptions {
  /**
   * 32-byte key. Accepts a `Uint8Array` (a Node `Buffer` works, since `Buffer`
   * is a `Uint8Array`) or a base64-encoded string.
   */
  key: Uint8Array | string;
}

/**
 * AES-256-GCM credential encryption built on the Web Crypto API, so it runs in
 * Node and the browser alike with no `node:crypto` import.
 *
 * Wire format: `base64(iv | authTag | ciphertext)` — unchanged from the
 * previous `node:crypto` implementation, so ciphertext written by older
 * versions still decrypts.
 *
 * Browser note: `crypto.subtle` is only available in a secure context
 * (HTTPS or localhost).
 */
export class AesGcmCredentialEncryption implements CredentialEncryption {
  private readonly keyBytes: Uint8Array<ArrayBuffer>;
  private cryptoKey: Promise<CryptoKey> | null = null;

  constructor(opts: AesGcmCredentialEncryptionOptions) {
    const raw =
      typeof opts.key === 'string' ? base64ToBytes(opts.key) : opts.key;
    if (raw.length !== 32) {
      throw new Error(
        `AesGcmCredentialEncryption: key must be 32 bytes (got ${raw.length})`
      );
    }
    // Copy into a fresh ArrayBuffer-backed view so it satisfies BufferSource.
    this.keyBytes = new Uint8Array(raw);
  }

  /** Import the raw key once, then reuse the resulting CryptoKey. */
  private getKey(): Promise<CryptoKey> {
    if (!this.cryptoKey) {
      this.cryptoKey = globalThis.crypto.subtle.importKey(
        'raw',
        this.keyBytes,
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt']
      );
    }
    return this.cryptoKey;
  }

  async encrypt(plaintext: unknown): Promise<string> {
    const key = await this.getKey();
    const iv = randomBytes(IV_BYTES);
    const data = new TextEncoder().encode(JSON.stringify(plaintext));
    const sealed = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, tagLength: TAG_BYTES * 8 },
        key,
        data
      )
    );
    // Web Crypto returns `ciphertext | tag`; re-order to `iv | tag | ciphertext`.
    const ciphertext = sealed.subarray(0, sealed.length - TAG_BYTES);
    const tag = sealed.subarray(sealed.length - TAG_BYTES);
    const out = new Uint8Array(iv.length + tag.length + ciphertext.length);
    out.set(iv, 0);
    out.set(tag, iv.length);
    out.set(ciphertext, iv.length + tag.length);
    return bytesToBase64(out);
  }

  async decrypt<T = unknown>(ciphertext: string): Promise<T> {
    const key = await this.getKey();
    const buf = base64ToBytes(ciphertext);
    const iv = buf.subarray(0, IV_BYTES);
    const tag = buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const payload = buf.subarray(IV_BYTES + TAG_BYTES);
    // Web Crypto expects `ciphertext | tag`.
    const sealed = new Uint8Array(payload.length + tag.length);
    sealed.set(payload, 0);
    sealed.set(tag, payload.length);
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, tagLength: TAG_BYTES * 8 },
      key,
      sealed
    );
    return JSON.parse(new TextDecoder().decode(decrypted)) as T;
  }
}
