/**
 * What a user noted about a saved API key: a name, and whether it is a
 * free-tier or a billed one. It lives beside the key, in the encrypted part of
 * the vault, under the key's vault name.
 */

export type KeyTier = 'free' | 'billed';

export interface KeyInfo {
  name?: string;
  tier?: KeyTier;
}

export type KeyInfoMap = Record<string, KeyInfo>;

/** What a client changes: an entry replaces the saved one, `null` clears it. */
export type KeyInfoPatch = Record<string, KeyInfo | null>;

export const MAX_KEY_NAME_LENGTH = 60;

const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One entry of a patch, `undefined` if it isn't allowed. An empty name is no name. */
function parseEntry(value: unknown): KeyInfo | undefined {
  if (!isObject(value)) return undefined;
  const { name, tier, ...rest } = value;
  if (Object.keys(rest).length > 0) return undefined;
  const entry: KeyInfo = {};
  if (name !== undefined) {
    if (typeof name !== 'string') return undefined;
    const trimmed = name.trim();
    if (trimmed.length > MAX_KEY_NAME_LENGTH || LINE_BREAK.test(trimmed)) return undefined;
    if (trimmed) entry.name = trimmed;
  }
  if (tier !== undefined) {
    if (tier !== 'free' && tier !== 'billed') return undefined;
    entry.tier = tier;
  }
  return entry;
}

/** Checks what a client sent. Nothing sent gives `{}`, anything not allowed gives `undefined`. */
export function parseKeyInfoPatch(value: unknown): KeyInfoPatch | undefined {
  if (value === undefined) return {};
  if (!isObject(value)) return undefined;
  const entries: [string, KeyInfo | null][] = [];
  for (const [key, raw] of Object.entries(value)) {
    const entry = raw === null ? null : parseEntry(raw);
    if (entry === undefined) return undefined;
    entries.push([key, entry]);
  }
  // `fromEntries` defines own properties, so a key called `__proto__` stays a key.
  return Object.fromEntries(entries);
}

/**
 * The new map for `keys`. An entry replaces the old one, `null` clears it, no
 * entry keeps it. `undefined` if the patch names a key that isn't in `keys`.
 */
export function applyKeyInfo(
  current: KeyInfoMap,
  patch: KeyInfoPatch,
  keys: readonly string[],
): KeyInfoMap | undefined {
  const known = new Set(keys);
  if (Object.keys(patch).some((key) => !known.has(key))) return undefined;
  const entries: [string, KeyInfo][] = [];
  for (const key of known) {
    // Own properties only: a key may be called like something every object has.
    const source = Object.hasOwn(patch, key) ? patch : current;
    const entry = Object.hasOwn(source, key) ? source[key] : undefined;
    if (entry && Object.keys(entry).length > 0) entries.push([key, { ...entry }]);
  }
  return Object.fromEntries(entries);
}
