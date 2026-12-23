import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  NARN_KEY_ID_LENGTH,
  NARN_KEY_SECRET_BYTES,
  formatNarnKey,
  type NarnKeyKind,
} from '@zercade-dev/narn-shared';

const ID_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Stands in for the hash of a key that doesn't exist, so both cases compare. */
const NO_KEY_HASH = '0'.repeat(64);

export interface NewNarnKey {
  id: string;
  /** The full key. Shown to its owner once and never stored. */
  text: string;
  /** What gets stored: hex SHA-256 of the secret. */
  secretHash: string;
  /** Last characters of the key, to recognise it in a list. */
  hint: string;
}

/**
 * Creates a key with 192 random bits. A plain SHA-256 is enough to store it,
 * because a secret of that size can't be found by trying.
 * Pass an `id` to give an existing key a new secret.
 */
export function createNarnKey(kind: NarnKeyKind, id: string = randomKeyId()): NewNarnKey {
  const secret = randomBytes(NARN_KEY_SECRET_BYTES);
  const text = formatNarnKey({ kind, id, secret });
  return { id, text, secretHash: hashNarnSecret(secret), hint: text.slice(-4) };
}

function randomKeyId(): string {
  let id = '';
  for (let i = 0; i < NARN_KEY_ID_LENGTH; i++) id += ID_DIGITS[randomInt(ID_DIGITS.length)];
  return id;
}

export function hashNarnSecret(secret: Uint8Array): string {
  return createHash('sha256').update(secret).digest('hex');
}

/**
 * Compares in constant time. Pass `undefined` for a key that doesn't exist:
 * the same work is done and the answer is `false`.
 */
export function narnSecretMatches(secret: Uint8Array, storedHash: string | undefined): boolean {
  const given = Buffer.from(hashNarnSecret(secret), 'hex');
  const stored = Buffer.from(storedHash ?? NO_KEY_HASH, 'hex');
  return stored.length === given.length && timingSafeEqual(given, stored) && storedHash != null;
}
