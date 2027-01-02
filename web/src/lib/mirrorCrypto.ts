// Xmirror browser crypto: password -> PBKDF2(SHA-256, 210k) -> AES-256-GCM.
// Matches src/xmirror.js exactly. Decryption happens only in this browser.
const ITERATIONS = 210000;

const b64ToBytes = (b64: string) =>
  Uint8Array.from(atob(b64), c => c.charCodeAt(0));

export async function deriveMirrorKey(password: string, saltB64: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64ToBytes(saltB64), iterations: ITERATIONS, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}

export async function decryptMirrorPayload<T>(key: CryptoKey, payloadB64: string): Promise<T | null> {
  try {
    const raw = b64ToBytes(payloadB64);
    const iv = raw.slice(0, 12);
    const ct = raw.slice(12); // ciphertext + GCM tag, as WebCrypto expects
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}
