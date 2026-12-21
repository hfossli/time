/**
 * Secret tokens and sign-in codes with WebCrypto, which Node and Cloudflare Workers both have.
 * Only their SHA-256 is ever stored, so a copy of the accounts database can't sign anyone in.
 */

const encoder = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** A random secret, base64url (32 bytes = 256 bits by default). */
export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A random six-digit sign-in code, e.g. "042817": every code as likely as any other. */
export function randomCode(): string {
  const limit = 4_294_000_000; // the largest multiple of 1 000 000 below 2³², so no code is likelier
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return n < limit ? String(n % 1_000_000).padStart(6, '0') : randomCode();
}

/** SHA-256 of a string, hex. */
export async function sha256(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}
