/**
 * Every key in the vault with who uses it, put together from three answers of the
 * server: the vault's, the module list and the status of NARN Freeway. The vault page of
 * the web version does the same in its own code, and the two must not disagree.
 */
import {
  buildModuleInstanceId,
  DEFAULT_INSTANCE_SLUG,
  deriveInstanceCredentialKey,
  isKeyOf,
  parseModuleInstanceId,
  type FreewayStatusProvider,
  type KeyInfoMap,
  type KeyTier,
} from '@zercade-dev/narn-shared';
import { keyFacts } from '../../lib/key-facts.js';
import { keysOf, namesOf, type KeyProvider, type ProviderKey } from '../../lib/key-names.js';
import {
  keyOfModule,
  PROVIDER_KEYS,
  providerKeyUrl,
  providerName,
} from '../../lib/provider-keys.js';
import { isSwitchedOn } from '../../stores/module-names-store.js';

export interface VaultProvider extends KeyProvider {
  /** Where one makes a key. */
  url?: string;
  /** It has free keys, and the guide leads to them. */
  offersFree: boolean;
  /** It has no instances, so nothing could use a second key. */
  hasOneKey: boolean;
  /** Simple has a card for it. */
  isInSimple: boolean;
}

const providerWith = (id: string, more: Partial<VaultProvider> = {}): VaultProvider => ({
  id,
  name: providerName(id),
  vaultKey: PROVIDER_KEYS[id],
  url: providerKeyUrl(id),
  offersFree: false,
  hasOneKey: false,
  isInSimple: true,
  ...more,
});

/** In the order of the vault page. The last two are only here, in Advanced. */
export const VAULT_PROVIDERS: readonly VaultProvider[] = [
  providerWith('google', { offersFree: true }),
  providerWith('anthropic'),
  providerWith('groq', { offersFree: true }),
  providerWith('openai'),
  providerWith('openrouter', { offersFree: true }),
  providerWith('deepl', { offersFree: true, hasOneKey: true }),
  providerWith('deepseek'),
  providerWith('copilot', { isInSimple: false }),
  {
    ...providerWith('generic-ai', { isInSimple: false, url: undefined }),
    name: 'Generic AI',
    vaultKey: 'GENERIC_API_KEY',
  },
];

/** `missing`: an instance names the key, but it isn't in the vault. Never the default key. */
export type KeyState = 'saved' | 'rejected' | 'missing';

/**
 * Whoever uses a key. `others`: the default instance and all that have no other key. If the
 * default instance has a key of its own, there are no others, and it is named like any instance.
 */
export type KeyUserShown =
  { kind: 'others' } | { kind: 'freeway' } | { kind: 'instance'; id: string; title: string };

export interface VaultKey extends ProviderKey {
  /** Without one it is an empty place, and nobody misses a key there. */
  state?: KeyState;
  /** None: nobody uses it, as far as that is known. */
  users: KeyUserShown[];
  isDefault: boolean;
}

/**
 * What Freeway does with a provider where it can have a key of its own.
 *
 * `only-this`: it is set to `key` and to no other. If that was rejected, its state says so.
 * `not-used`: it is set to `key` and doesn't use it now: the key is missing or billed, or
 * its instance is off. Or `key` was added for Freeway, which is back on "Automatic" since.
 * `uses-default`: it picked `key` by itself. `needs-free`: it has no key it can use.
 * `choice-gone`: the instance somebody chose was deleted, so it uses none until another one
 * is chosen, or it gets a key of its own.
 * `switched-off`: somebody switched the provider off for Freeway.
 */
export interface FreewayBox {
  says: 'only-this' | 'not-used' | 'uses-default' | 'needs-free' | 'choice-gone' | 'switched-off';
  /** With `switched-off` only one that was added for Freeway, which is set to it. */
  key?: VaultKey;
  /** Somebody chose the instance, so nothing here changes it. */
  isOwnChoice: boolean;
}

export interface RunningInstance {
  id: string;
  title: string;
  /** The key it runs on, or would if it were there. */
  vaultKey: string;
  /** Where it looks for a key first, if it names none. */
  own?: string;
  /** It names this key, so it never takes another one. */
  isLinked: boolean;
  forFreeway: boolean;
  isOn: boolean;
}

export interface KeyList {
  provider: VaultProvider;
  /** The saved and the missing ones, first the default one and Freeway's. */
  keys: VaultKey[];
  /** The default key, or the empty place for it. Simple shows this one. */
  main: VaultKey;
  /** The empty ones for a key of an instance's own, which it uses once it's there. */
  places: VaultKey[];
  freewayBox?: FreewayBox;
  instances: RunningInstance[];
  /** The provider itself is switched on, beside its instances. */
  isBaseOn: boolean;
  /**
   * Nobody set Freeway to an instance here, so it picks a key by itself. If it couldn't be
   * asked, that is so without a key of its own.
   */
  isOnAutomatic: boolean;
}

export interface VaultOverview {
  providers: KeyList[];
  /** The keys of no known provider. While `!complete` an instance may use one. */
  others: VaultKey[];
  /** The instances are known. If not, a key without `users` can be in use. */
  complete: boolean;
  /** Freeway could be asked. If not, nobody knows which keys it uses and which were rejected. */
  freewayKnown: boolean;
}

export interface VaultAnswer {
  keys: readonly string[];
  keyInfo: KeyInfoMap;
}

/** What `/api/modules` says about a module or an instance. */
export interface ModuleAnswer {
  id: string;
  name: string;
  baseModuleId?: string;
  linkedKey?: string;
  madeFor?: string;
  enabled?: boolean;
  active?: boolean;
}

export interface Answers {
  vault: VaultAnswer;
  modules?: readonly ModuleAnswer[];
  freeway?: readonly FreewayStatusProvider[];
}

const defaultIdOf = (provider: KeyProvider) =>
  buildModuleInstanceId(provider.id, DEFAULT_INSTANCE_SLUG);

export const isSavedKey = ({ state }: Pick<VaultKey, 'state'>) =>
  state === 'saved' || state === 'rejected';

/** Only the user knows whether a key of this provider is billed, and something depends on it. */
export const onlyUserKnows = (vaultKey: string) => keyFacts(vaultKey).ask === 'required';

/** Whether a saved key has no mark although somebody should say what kind it is. */
export const asksForTier = (key: Pick<VaultKey, 'vaultKey' | 'state' | 'tier'>) =>
  isSavedKey(key) && key.tier === undefined && onlyUserKnows(key.vaultKey);

function instancesOf(
  provider: VaultProvider,
  modules: readonly ModuleAnswer[],
  saved: readonly string[],
): RunningInstance[] {
  return modules
    .filter(({ baseModuleId }) => baseModuleId === provider.id)
    .map((module) => {
      const { id, name, linkedKey, madeFor } = module;
      const slug = parseModuleInstanceId(id)?.slug ?? '';
      return {
        id,
        title: name || id,
        vaultKey: keyOfModule(module, provider.vaultKey, saved),
        ...(linkedKey === undefined && {
          own: deriveInstanceCredentialKey(provider.vaultKey, slug),
        }),
        isLinked: linkedKey !== undefined,
        forFreeway: madeFor === 'freeway',
        isOn: isSwitchedOn(module),
      };
    });
}

/** What the status of Freeway says about a provider. */
interface FreewayPick {
  /** The instance it is set to. One that is gone is no choice any more. */
  chosen?: RunningInstance;
  isChoiceGone: boolean;
  /** The module whose key it uses. */
  used?: string;
  /** It leaves the provider out, and not because the key was rejected. */
  isBlocked: boolean;
  isOff: boolean;
}

function pickOf(
  { chosenId, pickedModuleId, leftOut, disabled }: FreewayStatusProvider,
  instances: readonly RunningInstance[],
): FreewayPick {
  const chosen =
    leftOut === 'instance-gone' ? undefined : instances.find(({ id }) => id === chosenId);
  return {
    chosen,
    isChoiceGone: chosenId !== undefined && chosen === undefined,
    used: disabled || leftOut !== undefined ? undefined : pickedModuleId,
    isBlocked: leftOut !== undefined && leftOut !== 'rejected',
    isOff: disabled,
  };
}

/** Whether a free key beside another one changes what Freeway does. */
export const takesFreewayKey = ({ offersFree, hasOneKey, vaultKey }: VaultProvider) =>
  offersFree && !hasOneKey && !keyFacts(vaultKey).freeWithAnyKey;

function boxOf(
  { chosen, isChoiceGone, used, isBlocked, isOff }: FreewayPick,
  keys: readonly VaultKey[],
  main: VaultKey,
  keyOf: (moduleId: string | undefined) => string | undefined,
): FreewayBox {
  const isSetToOwn = chosen?.forFreeway === true;
  // Its own key can be the default one too, and that one is in no list if it isn't there.
  const known = isSetToOwn ? [...keys, main] : keys;
  const key = known.find(({ vaultKey }) => vaultKey === keyOf(chosen?.id ?? used));
  const isOwnChoice = chosen !== undefined && !isSetToOwn;
  if (isOff) return { says: 'switched-off', ...(key && isSetToOwn && { key }), isOwnChoice };
  if (chosen === undefined) {
    // Or somebody would add a second one for it.
    const added = keys.find((one) => one.forFreeway && one !== main && isSavedKey(one));
    if (added) return { says: 'not-used', key: added, isOwnChoice };
  }
  if (!key) return { says: isChoiceGone ? 'choice-gone' : 'needs-free', isOwnChoice };
  if (chosen === undefined) return { says: 'uses-default', key, isOwnChoice };
  return { says: isBlocked ? 'not-used' : 'only-this', key, isOwnChoice };
}

function keyListOf(provider: VaultProvider, { vault, modules, freeway }: Answers): KeyList {
  const about = freeway?.find(({ moduleId }) => moduleId === provider.id);
  const instances = instancesOf(provider, modules ?? [], vault.keys);
  const pick = about && pickOf(about, instances);
  const keyOf = (moduleId: string | undefined) =>
    moduleId === provider.id
      ? provider.vaultKey
      : instances.find(({ id }) => id === moduleId)?.vaultKey;
  const defaultKey = keyOf(defaultIdOf(provider)) ?? provider.vaultKey;
  const isSetToOwn = pick?.chosen?.forFreeway === true;

  const usersOf = (vaultKey: string, isSaved: boolean): KeyUserShown[] => {
    // Whoever runs on the global key is one of the others, also if it names that key. Nobody
    // else takes the key of a default instance that has one of its own.
    const isShared = vaultKey === defaultKey && vaultKey === provider.vaultKey;
    const isFreeways =
      (isSetToOwn && !pick?.isOff && vaultKey === pick?.chosen?.vaultKey) ||
      (isSaved && vaultKey === keyOf(pick?.used));
    return [
      ...(isShared ? [{ kind: 'others' } as const] : []),
      ...(isFreeways ? [{ kind: 'freeway' } as const] : []),
      ...instances
        .filter((one) => !isShared && !one.forFreeway && one.vaultKey === vaultKey)
        .map(({ id, title }) => ({ kind: 'instance', id, title }) as const),
    ];
  };
  const known = keysOf(provider, vault, modules ?? []);
  // Nobody names this one, but whoever has no key of its own would run on it.
  const isGlobalMissed =
    instances.some((one) => one.vaultKey === provider.vaultKey) &&
    !known.some(({ vaultKey }) => vaultKey === provider.vaultKey);
  const global = { vaultKey: provider.vaultKey, isSaved: false, forFreeway: false };
  const all = [...known, ...(isGlobalMissed ? [global] : [])].map((key): VaultKey => {
    const { vaultKey, isSaved } = key;
    const isRejected = about?.rejectedKeys?.includes(vaultKey) === true;
    return {
      ...key,
      state: isSaved ? (isRejected ? 'rejected' : 'saved') : 'missing',
      users: usersOf(vaultKey, isSaved),
      isDefault: vaultKey === defaultKey,
    };
  });
  // Nobody misses the default key: without it there is an empty place, whatever names it.
  const keys = all.filter((key) => key.isSaved || !key.isDefault);
  const main = keys.find(({ isDefault }) => isDefault) ?? {
    vaultKey: defaultKey,
    isSaved: false,
    forFreeway: all.some((key) => key.isDefault && key.forFreeway),
    users: usersOf(defaultKey, false),
    isDefault: true,
  };

  const places = instances.flatMap(({ id, title, own }): VaultKey[] => {
    if (own === undefined || keys.some(({ vaultKey }) => vaultKey === own)) return [];
    const user: KeyUserShown = { kind: 'instance', id, title };
    const isDefault = id === defaultIdOf(provider);
    return [{ vaultKey: own, isSaved: false, forFreeway: false, users: [user], isDefault }];
  });
  const base = modules?.find(({ id }) => id === provider.id);
  return {
    provider,
    keys,
    main,
    places,
    // Without the instances nobody knows whose key Freeway uses, or whether it has one.
    ...(modules &&
      pick &&
      takesFreewayKey(provider) && { freewayBox: boxOf(pick, keys, main, keyOf) }),
    instances,
    isBaseOn: base !== undefined && isSwitchedOn(base),
    isOnAutomatic: pick
      ? pick.chosen === undefined
      : !instances.some(({ forFreeway }) => forFreeway),
  };
}

/** By its name, or because an instance uses it. */
const belongsTo = ({ provider, keys }: KeyList, vaultKey: string) =>
  isKeyOf(provider.vaultKey, vaultKey) || keys.some((key) => key.vaultKey === vaultKey);

export function overviewOf(answers: Answers): VaultOverview {
  const { keys, keyInfo } = answers.vault;
  const providers = VAULT_PROVIDERS.map((provider) => keyListOf(provider, answers));
  const isListed = (vaultKey: string) => providers.some((entry) => belongsTo(entry, vaultKey));
  return {
    providers,
    others: keys
      .filter((vaultKey) => !isListed(vaultKey))
      .map((vaultKey) => ({
        vaultKey,
        isSaved: true,
        ...keyInfo[vaultKey],
        state: 'saved',
        users: [],
        isDefault: false,
        forFreeway: false,
      })),
    complete: answers.modules !== undefined,
    freewayKnown: VAULT_PROVIDERS.filter(({ offersFree }) => offersFree).every(({ id }) =>
      answers.freeway?.some(({ moduleId }) => moduleId === id),
    ),
  };
}

export interface KeyPlace {
  /** Absent for a key of no known provider. */
  entry?: KeyList;
  key: VaultKey;
}

/** Where a key belongs, also one that isn't there: what somebody typed for it is never without a place. */
export function placeOf(overview: VaultOverview, vaultKey: string): KeyPlace {
  const isIt = (key: VaultKey) => key.vaultKey === vaultKey;
  const empty = { vaultKey, isSaved: false, users: [], isDefault: false, forFreeway: false };
  const entry = overview.providers.find((one) => belongsTo(one, vaultKey));
  if (!entry) return { key: overview.others.find(isIt) ?? empty };
  return { entry, key: [...entry.keys, entry.main, ...entry.places].find(isIt) ?? empty };
}

/** What a key is called. One of no known provider goes by the name it is saved under. */
export const nameOf = (entry: KeyList | undefined, { vaultKey, name }: VaultKey): string =>
  (entry ? namesOf(entry.provider, entry.keys).get(vaultKey) : name?.trim()) || vaultKey;

/** The key that one changes in the box about Freeway. */
export function ownFreewayKey({ main, freewayBox }: KeyList): VaultKey | undefined {
  if (!freewayBox?.key || freewayBox.isOwnChoice || freewayBox.says === 'uses-default') {
    return undefined;
  }
  return freewayBox.key.vaultKey === main.vaultKey ? undefined : freewayBox.key;
}

/** Whether the key of Freeway's own isn't there and is the default one too. */
export const missesShared = ({ main, freewayBox }: KeyList): boolean =>
  freewayBox?.key === main &&
  !isSavedKey(main) &&
  !freewayBox.isOwnChoice &&
  freewayBox.says !== 'switched-off';

/** Whether the box about Freeway has room for a new key. */
export const takesNewKey = (entry: KeyList): boolean =>
  entry.freewayBox?.says === 'uses-default' ||
  entry.freewayBox?.says === 'choice-gone' ||
  (entry.freewayBox?.says === 'needs-free' && !entry.freewayBox.isOwnChoice) ||
  missesShared(entry);

/** How many saved keys Simple doesn't show. One that Freeway only uses by itself isn't shown. */
export function furtherKeys({ provider, keys, main, freewayBox }: KeyList): number {
  const saved = keys.filter(isSavedKey);
  if (!provider.isInSimple) return saved.length;
  const inBox = freewayBox?.says === 'uses-default' ? undefined : freewayBox?.key;
  return saved.filter((key) => key !== main && key !== inBox).length;
}

/** The mark that decides whether Freeway leaves a key alone, where it would use it otherwise. */
export function isLeftAlone(vaultKey: string, tier: KeyTier | undefined): boolean {
  const { ask, freeWithAnyKey } = keyFacts(vaultKey);
  return tier === 'billed' && (ask === 'required' || ask === 'from-key') && !freeWithAnyKey;
}
