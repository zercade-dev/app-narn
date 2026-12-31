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

/** A name as it is kept, `''` for no name. `undefined` if it isn't allowed. */
function allowedName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = value.trim();
  return name.length > MAX_KEY_NAME_LENGTH || LINE_BREAK.test(name) ? undefined : name;
}

function allowedTier(value: unknown): KeyTier | undefined {
  return value === 'free' || value === 'billed' ? value : undefined;
}

/** One entry of a patch, `undefined` if it isn't allowed. */
function parseEntry(value: unknown): KeyInfo | undefined {
  if (!isObject(value)) return undefined;
  const { name, tier, ...rest } = value;
  if (Object.keys(rest).length > 0) return undefined;
  const entry: KeyInfo = {};
  if (name !== undefined) {
    const allowed = allowedName(name);
    if (allowed === undefined) return undefined;
    if (allowed) entry.name = allowed;
  }
  if (tier !== undefined) {
    const allowed = allowedTier(tier);
    if (allowed === undefined) return undefined;
    entry.tier = allowed;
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
 * entry keeps it. Without an entry a key in `replaced` loses the mark `free`,
 * which was about the value it had before. `billed` stays until somebody changes
 * it, because Freeway may use a key without a mark. `undefined` if the patch
 * names a key that isn't in `keys`.
 */
export function applyKeyInfo(
  current: KeyInfoMap,
  patch: KeyInfoPatch,
  keys: readonly string[],
  replaced: readonly string[] = [],
): KeyInfoMap | undefined {
  const known = new Set(keys);
  if (Object.keys(patch).some((key) => !known.has(key))) return undefined;
  const entries: [string, KeyInfo][] = [];
  for (const key of known) {
    // Own properties only: a key may be called like something every object has.
    const isPatched = Object.hasOwn(patch, key);
    const source = isPatched ? patch : current;
    const entry = { ...(Object.hasOwn(source, key) ? source[key] : undefined) };
    if (!isPatched && entry.tier === 'free' && replaced.includes(key)) delete entry.tier;
    if (Object.keys(entry).length > 0) entries.push([key, entry]);
  }
  return Object.fromEntries(entries);
}

/**
 * What a vault holds about `keys`. Of each entry the name and the mark count
 * where they are allowed, and everything else is ignored: a vault written by a
 * later version must not lose its marks, and nothing in it may keep it shut.
 */
export function readKeyInfo(stored: unknown, keys: readonly string[]): KeyInfoMap {
  if (!isObject(stored)) return {};
  const entries: [string, KeyInfo][] = [];
  for (const key of new Set(keys)) {
    const raw = Object.hasOwn(stored, key) ? stored[key] : undefined;
    if (!isObject(raw)) continue;
    const name = allowedName(raw.name);
    const tier = allowedTier(raw.tier);
    if (name || tier) entries.push([key, { ...(name ? { name } : {}), ...(tier ? { tier } : {}) }]);
  }
  return Object.fromEntries(entries);
}
