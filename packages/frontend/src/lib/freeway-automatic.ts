/**
 * What NARN Freeway does at a provider while nobody chose an instance for it: it's on
 * "Automatic" then. The server decides that (`resolveDispatchModuleId`), but the app has
 * to know it before something is saved, and where it hasn't asked. So this is the same
 * rule once more, and a test compares the two over many setups. Whoever says something
 * about it in the app asks here.
 */
import {
  buildModuleInstanceId,
  DEFAULT_INSTANCE_SLUG,
  freewayMayUse,
  type FreewayLeftOutReason,
  type KeyTier,
} from '@zercade-dev/narn-shared';
import { keyFacts } from './key-facts.js';
import type { KeyProvider } from './key-names.js';

type Provider = Pick<KeyProvider, 'id' | 'vaultKey'>;

/** An instance, or the provider itself, with the key that it runs on. */
export interface FreewayCandidate {
  id: string;
  vaultKey: string;
  hasKey: boolean;
  /** Somebody picked that key for the instance, so it takes no other. */
  namesKey: boolean;
  isOn: boolean;
  tier?: KeyTier;
  isRejected: boolean;
}

export interface Automatic {
  /** The instance or provider whose key Freeway uses, or that `leftOut` is about. */
  moduleId?: string;
  leftOut?: FreewayLeftOutReason;
  /** The key that `moduleId` runs on, if it's there. */
  vaultKey?: string;
  /**
   * Nothing at the provider is switched on, and it could all be switched on: a default
   * instance without the key somebody picked for it would keep Freeway out then.
   */
  isAllOff: boolean;
  /** What has a free key and would be used if somebody switched on only that. */
  switchedOff?: { id: string; vaultKey: string };
  /**
   * The keys that Freeway could take, now or once something is switched on, although
   * nobody said whether they are billed.
   */
  unmarked: string[];
}

/** Whether nobody said if a saved key is billed, and Freeway would spend money with one that is. */
export function couldCostMoney(vaultKey: string, tier: KeyTier | undefined): boolean {
  const { ask, freeWithAnyKey } = keyFacts(vaultKey);
  return tier === undefined && ask === 'required' && !freeWithAnyKey;
}

/**
 * Whether it's an instance with a key of its own. Freeway only takes such a one if
 * somebody chose it.
 */
export function isOnlyUsedIfChosen(
  provider: Provider,
  { id, vaultKey }: Pick<FreewayCandidate, 'id' | 'vaultKey'>,
): boolean {
  const defaultId = buildModuleInstanceId(provider.id, DEFAULT_INSTANCE_SLUG);
  return id !== defaultId && id !== provider.id && vaultKey !== provider.vaultKey;
}

/**
 * `candidates` are the instances of the provider and the provider itself. The instance
 * made for Freeway isn't one of them: it goes away together with its key.
 */
export function onAutomatic(
  provider: Provider,
  candidates: readonly FreewayCandidate[],
): Automatic {
  const defaultId = buildModuleInstanceId(provider.id, DEFAULT_INSTANCE_SLUG);
  const instances = candidates.filter(({ id }) => id !== provider.id);
  const all = [
    ...instances.filter(({ id }) => id === defaultId),
    ...instances.filter(({ id }) => id !== defaultId).sort((a, b) => a.id.localeCompare(b.id)),
    ...candidates.filter(({ id }) => id === provider.id),
  ];
  const facts = keyFacts(provider.vaultKey);
  const isBilled = ({ tier }: FreewayCandidate) => !freewayMayUse(facts, tier);
  const isOwn = (one: FreewayCandidate) => isOnlyUsedIfChosen(provider, one);

  const picked = instances.find(({ id, namesKey }) => id === defaultId && namesKey);
  const missing = picked?.hasKey === false ? picked : undefined;
  // Once somebody picked a key for the default instance, nothing goes on with the
  // default key through the provider itself.
  const withKey = all.filter(({ id, hasKey }) => hasKey && !(picked && id === provider.id));
  const allowed = withKey.filter(
    (one) => !isOwn(one) && (one.id !== provider.id || one.isOn || instances.length === 0),
  );
  const on = allowed.filter(({ isOn }) => isOn);

  // Also what is off now: nobody is asked again when it's switched on. Without instances
  // that is the provider itself, and with them its own switch isn't shown any more. The same
  // for what only counts while the default instance is off, as it can be in a single project.
  const unmarked = allowed.filter(
    ({ vaultKey, tier, isRejected }) => !isRejected && couldCostMoney(vaultKey, tier),
  );
  const known = {
    isAllOff:
      !missing &&
      !all.some(({ id, isOn }) => isOn && (id !== provider.id || instances.length === 0)),
    unmarked: [...new Set(unmarked.map(({ vaultKey }) => vaultKey))],
  };

  // Nobody said to go on with the default key through another instance then.
  const usable = missing?.isOn ? undefined : on.find((one) => !isBilled(one) && !one.isRejected);
  if (usable) return { moduleId: usable.id, vaultKey: usable.vaultKey, ...known };

  const elsewhere = withKey.filter(isOwn);
  const freeElsewhere = elsewhere.filter((one) => !isBilled(one));
  const reasons: [FreewayLeftOutReason, FreewayCandidate | undefined][] = [
    ['instance-no-key', missing?.isOn ? missing : undefined],
    ['rejected', on.find(({ isRejected }) => isRejected)],
    ['billed', on.find(isBilled)],
    ['rejected', allowed.find(({ isRejected }) => isRejected)],
    ['billed', allowed.find(isBilled)],
    [
      'own-key-elsewhere',
      freeElsewhere.find(({ isOn, isRejected }) => isOn && !isRejected) ?? freeElsewhere[0],
    ],
    ['off', allowed.find(({ isOn }) => !isOn)],
    ['billed', elsewhere.find(isBilled)],
    ['instance-no-key', missing],
  ];
  const [leftOut, about] = reasons.find(([, one]) => one) ?? (['no-key', undefined] as const);
  // The default instance comes first, so its key is used whatever is wrong with the others.
  // For another one, a billed or rejected key is the better reason.
  const isOnlyOff = leftOut === 'off' || leftOut === 'own-key-elsewhere';
  const switchedOff = allowed.find(
    (one) =>
      (one.id === defaultId || isOnlyOff) &&
      !(one.isOn || isBilled(one) || one.isRejected || couldCostMoney(one.vaultKey, one.tier)),
  );
  return {
    leftOut,
    ...known,
    ...(switchedOff && { switchedOff: { id: switchedOff.id, vaultKey: switchedOff.vaultKey } }),
    ...(about && { moduleId: about.id }),
    ...(about?.hasKey && { vaultKey: about.vaultKey }),
  };
}

/** What to say about it. `keys` and `instance` are the ones that the sentence names. */
export interface FreewaySays<Says extends string> {
  says: Says;
  keys: string[];
  instance?: string;
}

/**
 * What Freeway does once the key of its own is gone. As long as it could take a key
 * without a mark, now or later, that comes before everything else.
 */
export function sayThen({
  leftOut,
  vaultKey,
  isAllOff,
  switchedOff,
  unmarked,
}: Automatic): FreewaySays<
  'unmarked' | 'uses' | 'billed' | 'rejected' | 'off' | 'instance-off' | 'nothing'
> {
  if (unmarked.length > 0) return { says: 'unmarked', keys: unmarked };
  if (vaultKey !== undefined && leftOut === undefined) return { says: 'uses', keys: [vaultKey] };
  if (switchedOff) {
    const keys = [switchedOff.vaultKey];
    return isAllOff
      ? { says: 'off', keys }
      : { says: 'instance-off', keys, instance: switchedOff.id };
  }
  if (vaultKey !== undefined && (leftOut === 'billed' || leftOut === 'rejected')) {
    return { says: leftOut, keys: [vaultKey] };
  }
  return { says: 'nothing', keys: [] };
}

/**
 * What is missing while Freeway uses no key at a provider. Somebody is only told to switch
 * something on if nothing else is in the way: the provider if every key that could be used
 * then is free, and else the one instance whose key is. `shownKey` is the one where one can
 * say what kind it is. Without `isAnySaved` nobody wonders why Freeway has no key, and it
 * doesn't matter whose is missing.
 */
export function sayNow(
  { leftOut, moduleId, vaultKey, isAllOff, switchedOff, unmarked }: Automatic,
  shownKey: string,
  isAnySaved: boolean,
): FreewaySays<
  'needs-mark' | 'switch-on' | 'switch-on-instance' | 'rejected' | 'instance-no-key' | 'needs-free'
> {
  const isOnlyOff = leftOut === 'off' || leftOut === 'own-key-elsewhere';
  if (isOnlyOff && unmarked.includes(shownKey)) return { says: 'needs-mark', keys: [shownKey] };
  if (switchedOff) {
    const keys = [switchedOff.vaultKey];
    return isAllOff && unmarked.length === 0
      ? { says: 'switch-on', keys }
      : { says: 'switch-on-instance', keys, instance: switchedOff.id };
  }
  if (vaultKey !== undefined && leftOut === 'rejected') {
    return { says: 'rejected', keys: [vaultKey] };
  }
  if (leftOut === 'instance-no-key' && isAnySaved) {
    return { says: 'instance-no-key', keys: [], instance: moduleId };
  }
  return { says: 'needs-free', keys: [] };
}
