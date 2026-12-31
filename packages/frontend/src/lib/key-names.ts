/**
 * What the keys of a provider are called. Every place that shows a key asks here.
 *
 * The vault page of the web version is on its own and has the same rules in its own
 * code. A key that has another name there could be mistaken for a different one, so a
 * change here needs the same change there.
 */
import {
  DEFAULT_INSTANCE_SLUG,
  deriveInstanceCredentialKey,
  isKeyOf,
  type KeyInfoMap,
  type KeyTier,
} from '@zercade-dev/narn-shared';
import { keyOfModule, type KeyUser } from './provider-keys.js';

export interface KeyProvider {
  /** The base module. */
  id: string;
  name: string;
  /** Where its default key is saved. */
  vaultKey: string;
}

export interface ProviderKey {
  vaultKey: string;
  /** Whether it is on this device. If not, an instance names it. */
  isSaved: boolean;
  name?: string;
  tier?: KeyTier;
  /** The instance that was made for NARN Freeway runs on it. */
  forFreeway: boolean;
}

/** What `/api/modules` says about an instance that matters for its key. */
export interface KeyInstance extends KeyUser {
  baseModuleId?: string;
  madeFor?: string;
}

/** The names of keys that aren't translated. */
const DEFAULT_NAME = 'Default';
const FREEWAY_NAME = 'NARN Freeway';

/** The key with the ID of the default instance, from before instances could name one. */
export const oldDefaultKey = ({ vaultKey }: KeyProvider) =>
  deriveInstanceCredentialKey(vaultKey, DEFAULT_INSTANCE_SLUG);

/** The key a new instance starts with: the one that is called "Default". */
export function defaultKeyNow(provider: KeyProvider, keys: readonly string[]): string {
  const old = oldDefaultKey(provider);
  return !keys.includes(provider.vaultKey) && keys.includes(old) ? old : provider.vaultKey;
}

/**
 * The saved keys of a provider and those that an instance names but that aren't here.
 * The one of the default instance comes first, then the one made for Freeway.
 */
export function keysOf(
  provider: KeyProvider,
  { keys, keyInfo }: { keys: readonly string[]; keyInfo: KeyInfoMap },
  modules: readonly KeyInstance[],
): ProviderKey[] {
  const instances = modules
    .filter((module) => module.baseModuleId === provider.id)
    .map((module) => ({ ...module, runsOn: keyOfModule(module, provider.vaultKey, keys) }));
  const main =
    instances.find(({ id }) => id === `${provider.id}:${DEFAULT_INSTANCE_SLUG}`)?.runsOn ??
    provider.vaultKey;
  const found = new Set([
    ...keys.filter((vaultKey) => isKeyOf(provider.vaultKey, vaultKey)),
    ...instances.flatMap(({ linkedKey }) => linkedKey ?? []),
  ]);
  const place = ({ vaultKey, forFreeway }: ProviderKey) => {
    if (vaultKey === main) return 0;
    return forFreeway ? 1 : 2;
  };
  return [...found]
    .map((vaultKey): ProviderKey => ({
      vaultKey,
      isSaved: keys.includes(vaultKey),
      ...keyInfo[vaultKey],
      forFreeway: instances.some((one) => one.madeFor === 'freeway' && one.runsOn === vaultKey),
    }))
    .sort((a, b) => place(a) - place(b));
}

/** Names that look the same are the same. */
const comparable = (name: string) =>
  name
    .normalize('NFKC')
    .replaceAll(/[\s\p{White_Space}]+/gu, ' ')
    .trim()
    .toLowerCase();

/** A name nobody has: the fixed one of a key, or else one with a number. */
function freeName(
  fixed: string | undefined,
  provider: KeyProvider,
  names: Iterable<string>,
): string {
  const taken = new Set([...names].map(comparable));
  if (fixed !== undefined && !taken.has(comparable(fixed))) return fixed;
  let number = 2;
  while (taken.has(comparable(`${fixed ?? provider.name} ${number}`))) number += 1;
  return `${fixed ?? provider.name} ${number}`;
}

/**
 * Whether a key is called "Default" as long as nobody gives it a name: the provider's
 * default key, or, only while that isn't saved, the old one of the default instance.
 */
const isCalledDefault = (provider: KeyProvider, vaultKey: string, keys: readonly ProviderKey[]) =>
  vaultKey === provider.vaultKey ||
  (vaultKey === oldDefaultKey(provider) &&
    !keys.some((key) => key.vaultKey === provider.vaultKey && key.isSaved));

/** The names that somebody gave, by where the key is saved. */
const givenNames = (keys: readonly ProviderKey[]) =>
  new Map(
    keys.flatMap(({ vaultKey, name }): [string, string][] => {
      const given = name?.trim();
      return given ? [[vaultKey, given]] : [];
    }),
  );

const fixedName = ({ forFreeway }: ProviderKey) => (forFreeway ? FREEWAY_NAME : undefined);

/**
 * What each key is called, with the names that are filled in, by where it is saved.
 * The names of saved keys depend on nothing but the saved keys: not on their order in
 * an answer, and not on who uses them.
 */
export function namesOf(provider: KeyProvider, keys: readonly ProviderKey[]): Map<string, string> {
  const given = givenNames(keys);
  const names = new Map(given);
  // The one that can lose "Default" comes last, or it would take a number from another key then.
  const isLast = ({ vaultKey }: ProviderKey) => vaultKey === oldDefaultKey(provider);
  const saved = keys
    .filter((key) => key.isSaved)
    .sort((a, b) => Number(isLast(a)) - Number(isLast(b)) || (a.vaultKey < b.vaultKey ? -1 : 1));
  for (const key of [...saved, ...keys.filter((one) => !one.isSaved)]) {
    if (names.has(key.vaultKey)) continue;
    // Two can be called "Default" for now, if the default key is missing. It goes to that one then.
    const name = isCalledDefault(provider, key.vaultKey, keys)
      ? freeName(DEFAULT_NAME, provider, given.values())
      : freeName(key.isSaved ? undefined : fixedName(key), provider, names.values());
    names.set(key.vaultKey, name);
  }
  return names;
}

/** What the other keys are called once this one is saved. */
function otherNames(provider: KeyProvider, vaultKey: string, keys: readonly ProviderKey[]) {
  // "Default" goes over to the provider's default key as soon as that is saved.
  const names = namesOf(
    provider,
    vaultKey === provider.vaultKey
      ? [
          ...keys.filter((key) => key.vaultKey !== vaultKey),
          { vaultKey, isSaved: true, forFreeway: false },
        ]
      : keys,
  );
  names.delete(vaultKey);
  return names;
}

/**
 * The name that is filled in for a key, which no other saved key has. If the key has a
 * name, this is what it would be called without it. It may be one that isn't in `keys` yet.
 */
export function defaultName(
  provider: KeyProvider,
  key: ProviderKey,
  keys: readonly ProviderKey[],
): string {
  const { vaultKey } = key;
  if (isCalledDefault(provider, vaultKey, keys)) {
    const others = keys.filter((one) => one.vaultKey !== vaultKey);
    return freeName(DEFAULT_NAME, provider, givenNames(others).values());
  }
  // An old key without a name has a number already, also if Freeway uses it by now.
  const isUnnamed = keys.some(
    (one) => one.vaultKey === vaultKey && one.isSaved && !one.name?.trim(),
  );
  const names = otherNames(provider, vaultKey, keys);
  return freeName(isUnnamed ? undefined : fixedName(key), provider, names.values());
}

/**
 * The name to save with a key when its field says `typed`. One that was only filled in is
 * saved too, or its number could go to another key. Only "Default" isn't: it goes over to
 * the provider's default key once that is saved.
 */
export function nameToSave(
  provider: KeyProvider,
  key: ProviderKey,
  keys: readonly ProviderKey[],
  typed: string,
): string | undefined {
  const name = typed.trim() || defaultName(provider, key, keys);
  const isDefaultName =
    isCalledDefault(provider, key.vaultKey, keys) && comparable(name) === comparable(DEFAULT_NAME);
  return isDefaultName ? undefined : name;
}

/**
 * Whether another key of the provider is called like that, also if its name is only filled
 * in. No name at all is never taken, because then a free one is filled in.
 */
export function isNameTaken(
  provider: KeyProvider,
  keys: readonly ProviderKey[],
  name: string,
  vaultKey: string,
): boolean {
  return [...otherNames(provider, vaultKey, keys).values()].some(
    (other) => comparable(other) === comparable(name),
  );
}
