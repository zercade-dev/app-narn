/**
 * How a browser keeps an access key.
 *
 * It creates a signing key it can use but not export, and turns the person's
 * passphrase into a second secret. The server wants both, so neither a copied
 * cookie nor copied browser files are enough.
 *
 * The second secret is never stored, not even encrypted. Nothing here can tell a
 * wrong passphrase from a right one: it gives another secret, and only the server
 * knows that it is wrong. So nobody can try passphrases without the server counting.
 */

const SIGNING = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SECRET_BYTES = 24;
const SALT_BYTES = 16;
const ROUNDS = 600_000;

type Bytes = Uint8Array<ArrayBuffer>;

/** What the browser stores to get the second secret from the passphrase again. */
export interface PassphraseSalt {
  salt: Bytes;
  rounds: number;
}

/** The signed parts of a request, exactly as they are sent. */
export interface SignedFields {
  action: 'open' | 'renew';
  keyId: string;
  challenge: string;
  secret?: string;
  link?: string;
  browserKey?: string;
}

export function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

/** `browserKey` is the public half, in the form the server stores. */
export async function createBrowserKey(): Promise<{ signingKey: CryptoKey; browserKey: string }> {
  const pair = await crypto.subtle.generateKey(SIGNING, false, ['sign', 'verify']);
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  return { signingKey: pair.privateKey, browserKey: toBase64(new Uint8Array(spki)) };
}

export async function signFields(signingKey: CryptoKey, fields: SignedFields): Promise<string> {
  const { action, keyId, challenge, secret = '', link = '', browserKey = '' } = fields;
  const text = ['narn-share', action, keyId, challenge, secret, link, browserKey].join('\n');
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    new TextEncoder().encode(text),
  );
  return toBase64(new Uint8Array(signature));
}

/** One per browser and access key. The same passphrase gives another secret with every salt. */
export function newSalt(): PassphraseSalt {
  return { salt: crypto.getRandomValues(new Uint8Array(SALT_BYTES)), rounds: ROUNDS };
}

export async function secretFrom(passphrase: string, from: PassphraseSalt): Promise<string> {
  const words = new TextEncoder().encode(passphrase.normalize('NFC'));
  const material = await crypto.subtle.importKey('raw', words, 'PBKDF2', false, ['deriveBits']);
  const algorithm = { name: 'PBKDF2', hash: 'SHA-256', salt: from.salt, iterations: from.rounds };
  const secret = await crypto.subtle.deriveBits(algorithm, material, SECRET_BYTES * 8);
  return toBase64(new Uint8Array(secret));
}
