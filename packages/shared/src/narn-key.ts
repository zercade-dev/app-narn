/**
 * Text format of the keys NARN hands out: access keys for one shared project
 * (`access`) and API keys for programs (`api`).
 *
 *   narn_<kind>_<id>_<secret><checksum>
 *
 * - `id`: 12 lower-case letters and digits. Public, names the key.
 * - `secret`: 24 random bytes as 33 Base62 characters. Shown once.
 * - `checksum`: CRC32 of everything before it as 6 Base62 characters, so a
 *   mistyped or cut-off key is noticed without asking the server.
 *
 * Runs in the browser and in Node, so it uses neither Buffer nor node:crypto.
 */
export type NarnKeyKind = 'api' | 'access';

export interface NarnKey {
  kind: NarnKeyKind;
  id: string;
  secret: Uint8Array;
}

export type ParseNarnKeyResult =
  { ok: true; key: NarnKey } | { ok: false; reason: 'not-a-key' | 'damaged' };

export const NARN_KEY_SECRET_BYTES = 24;
export const NARN_KEY_ID_LENGTH = 12;

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SECRET_CHARS = 33;
const CHECKSUM_CHARS = 6;

const ID = /^[0-9a-z]{12}$/;
const LOOKS_LIKE_KEY = /^narn_(api|access)_([0-9a-z]{12})_([0-9A-Za-z]+)$/;
const KEY_IN_TEXT = /narn_(?:api|access)_[0-9a-z]{12}_[0-9A-Za-z]{39}/;
/**
 * Any length, because a cut-off key still gives most of its secret away. Stops
 * at the next `narn_`, so two keys pasted without a space are both found.
 */
const SECRET_IN_TEXT = /(narn_(?:api|access)_[0-9a-z]{12}_)(?:(?!narn_)[0-9A-Za-z])+/g;

/**
 * What a person may call a key: one line with something visible in it, and nothing
 * that turns the text after it around.
 */
export const KEY_NAME_PATTERN =
  /^(?=.*[\p{L}\p{N}\p{P}\p{S}])[^\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]*$/u;

export function isNarnKeyId(value: string): boolean {
  return value.length === NARN_KEY_ID_LENGTH && ID.test(value);
}

function toBase62(value: bigint, length: number): string {
  let rest = value;
  let text = '';
  while (rest > 0n) {
    text = DIGITS[Number(rest % 62n)] + text;
    rest /= 62n;
  }
  return text.padStart(length, '0');
}

function encodeSecret(secret: Uint8Array): string {
  let value = 0n;
  for (const byte of secret) value = (value << 8n) | BigInt(byte);
  return toBase62(value, SECRET_CHARS);
}

/** `undefined` when the text stands for more than 24 bytes. */
function decodeSecret(text: string): Uint8Array | undefined {
  let value = 0n;
  for (const char of text) value = value * 62n + BigInt(DIGITS.indexOf(char));
  if (value >> BigInt(NARN_KEY_SECRET_BYTES * 8) !== 0n) return undefined;
  const secret = new Uint8Array(NARN_KEY_SECRET_BYTES);
  for (let i = NARN_KEY_SECRET_BYTES - 1; i >= 0; i--) {
    secret[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return secret;
}

/** CRC32 (IEEE) of an ASCII text. */
function crc32(text: string): number {
  let crc = 0xffffffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i);
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function formatNarnKey({ kind, id, secret }: NarnKey): string {
  if (!isNarnKeyId(id)) throw new Error('A key id is 12 lower-case letters and digits');
  if (secret.length !== NARN_KEY_SECRET_BYTES) {
    throw new Error(`A key secret is ${NARN_KEY_SECRET_BYTES} bytes`);
  }
  const body = `narn_${kind}_${id}_${encodeSecret(secret)}`;
  return body + toBase62(BigInt(crc32(body)), CHECKSUM_CHARS);
}

export function parseNarnKey(text: string): ParseNarnKeyResult {
  const trimmed = text.trim();
  const match = LOOKS_LIKE_KEY.exec(trimmed);
  if (!match) return { ok: false, reason: 'not-a-key' };
  const [, kind, id, tail] = match as unknown as [string, NarnKeyKind, string, string];
  if (tail.length !== SECRET_CHARS + CHECKSUM_CHARS) return { ok: false, reason: 'damaged' };
  const body = trimmed.slice(0, -CHECKSUM_CHARS);
  if (toBase62(BigInt(crc32(body)), CHECKSUM_CHARS) !== trimmed.slice(-CHECKSUM_CHARS)) {
    return { ok: false, reason: 'damaged' };
  }
  const secret = decodeSecret(tail.slice(0, SECRET_CHARS));
  return secret ? { ok: true, key: { kind, id, secret } } : { ok: false, reason: 'damaged' };
}

/** The first complete key inside a longer text, such as a link or a message. */
export function extractNarnKey(text: string): string | undefined {
  return KEY_IN_TEXT.exec(text)?.[0];
}

/**
 * Hides the secret of every key in a text that goes to a log or into an error
 * message. The public id stays, so support can still tell which key it was.
 */
export function redactNarnKeys(text: string): string {
  return text.replace(SECRET_IN_TEXT, '$1…');
}
