/**
 * What NARN Freeway does with the keys in the vault dialog, before and after a save, and
 * what it has to hear then. The vault only keeps the keys: that Freeway has one of its own
 * is a setting, and that doesn't follow a change of the vault by itself.
 */
import {
  couldCostMoney,
  onAutomatic,
  sayNow,
  sayThen,
  type Automatic,
  type FreewayCandidate,
} from '../../lib/freeway-automatic.js';
import { afterSaving, NO_CHANGES, type Changes, type Drafts, type SentKeys } from './drafts.js';
import {
  asksForTier,
  isLeftAlone,
  isSavedKey,
  nameOf,
  placeOf,
  type FreewayBox,
  type KeyList,
  type VaultKey,
  type VaultOverview,
  type VaultProvider,
} from './overview.js';
import { sentence, type Sentence } from './sentence.js';

/** What Freeway uses at a provider without a key of its own, once this is saved. */
export function automaticAfter(
  overview: VaultOverview,
  entry: KeyList,
  changes: Changes = NO_CHANGES,
): Automatic {
  const { provider, keys, instances, isBaseOn } = entry;
  const next = afterSaving(overview, changes);
  const isThere = (vaultKey: string) =>
    next.get(vaultKey)?.isSaved ?? keys.some((key) => key.vaultKey === vaultKey && isSavedKey(key));
  const candidate = (
    one: Pick<FreewayCandidate, 'id' | 'vaultKey' | 'namesKey' | 'isOn'>,
  ): FreewayCandidate => {
    const now = next.get(one.vaultKey);
    const key = keys.find(({ vaultKey }) => vaultKey === one.vaultKey);
    return {
      ...one,
      hasKey: isThere(one.vaultKey),
      tier: (now ?? key)?.tier,
      isRejected: key?.state === 'rejected' && !now?.hasNewValue,
    };
  };
  return onAutomatic(provider, [
    ...instances
      // It goes away together with the key.
      .filter(({ forFreeway }) => !forFreeway)
      .map(({ id, vaultKey, own, isLinked, isOn }) => {
        if (own === undefined) return candidate({ id, vaultKey, namesKey: isLinked, isOn });
        // The server has it name its own key before that goes away.
        const goes = next.has(own) && !isThere(own);
        const runsOn = goes || isThere(own) ? own : provider.vaultKey;
        return candidate({ id, vaultKey: runsOn, namesKey: goes, isOn });
      }),
    candidate({
      id: provider.id,
      vaultKey: provider.vaultKey,
      namesKey: false,
      isOn: isBaseOn,
    }),
  ]);
}

/** The key that Freeway uses on "Automatic". While it leaves the provider out, that is none. */
const usedOf = ({ leftOut, vaultKey }: Automatic) => (leftOut === undefined ? vaultKey : undefined);

/** The key that Freeway only uses on "Automatic" once this is saved, whatever it is set to. */
function newOnAutomatic(
  overview: VaultOverview,
  entry: KeyList,
  changes: Changes,
): string | undefined {
  const next = usedOf(automaticAfter(overview, entry, changes));
  return next === usedOf(automaticAfter(overview, entry)) ? undefined : next;
}

/**
 * The key that Freeway goes on with on "Automatic" after this save, if it doesn't use that
 * one now. The one it uses can be removed or marked as billed. Or it uses none, and the save
 * ends that: the default instance missed the key picked for it, and gets a billed one.
 */
export function movesTo(
  overview: VaultOverview,
  entry: KeyList,
  changes: Changes,
): string | undefined {
  if (!overview.complete || !entry.isOnAutomatic) return undefined;
  return newOnAutomatic(overview, entry, changes);
}

const tierAfter = (overview: VaultOverview, changes: Changes, vaultKey: string) =>
  (afterSaving(overview, changes).get(vaultKey) ?? placeOf(overview, vaultKey).key).tier;

/** The keys that Freeway could go on with although nobody said whether they are billed. */
export function withoutMarkForFreeway(overview: VaultOverview, changes: Changes): string[] {
  return overview.providers.flatMap((entry) => {
    if (entry.freewayBox?.isOwnChoice) return [];
    // A default key that isn't there is in no list, and Freeway can be set to it too.
    const losesOwn = [...entry.keys, entry.main].some(
      (key) => key.forFreeway && changes.removed.has(key.vaultKey),
    );
    if (losesOwn) return automaticAfter(overview, entry, changes).unmarked;
    const next = movesTo(overview, entry, changes);
    const isOpen = next !== undefined && couldCostMoney(next, tierAfter(overview, changes, next));
    return isOpen ? [next] : [];
  });
}

/**
 * The keys without a mark that Freeway could go on with, as long as the instances aren't
 * known or Freeway couldn't be asked. Those that `withoutMarkForFreeway` names have to get
 * their mark anyway.
 *
 * Without the instances that is each one at a provider where a key becomes a billed one, or
 * a billed one is added: a default instance may have missed just that key. A removal needs
 * none of this: a default instance keeps the name of its key, and Freeway only hears that
 * its own is gone once the instances are known.
 */
export function unmarkedUnseen(overview: VaultOverview, changes: Changes): string[] {
  if (overview.complete && overview.freewayKnown) return [];
  const next = afterSaving(overview, changes);
  const named = withoutMarkForFreeway(overview, changes);
  const isOpen = (vaultKey: string) =>
    !named.includes(vaultKey) && couldCostMoney(vaultKey, tierAfter(overview, changes, vaultKey));
  return overview.providers.flatMap((entry) => {
    if (overview.complete) {
      // An instance made for Freeway doesn't mean that Freeway is still set to it.
      const vaultKey = newOnAutomatic(overview, entry, changes);
      return vaultKey !== undefined && isOpen(vaultKey) ? [vaultKey] : [];
    }
    const isBilledNow = [...next].some(([vaultKey, { tier }]) => {
      const { entry: owner, key } = placeOf(overview, vaultKey);
      const wasBilled = isSavedKey(key) && isLeftAlone(vaultKey, key.tier);
      return owner === entry && isLeftAlone(vaultKey, tier) && !wasBilled;
    });
    if (!isBilledNow) return [];
    return entry.keys
      .filter((key) => isSavedKey(key) && next.get(key.vaultKey)?.isSaved !== false)
      .map(({ vaultKey }) => vaultKey)
      .filter(isOpen);
  });
}

// ---- what to say about it

/** What a key is called once this is saved. */
function nameAfter(overview: VaultOverview, changes: Changes, vaultKey: string): string {
  const { entry, key } = placeOf(overview, vaultKey);
  const next = afterSaving(overview, changes).get(vaultKey);
  return next ? (next.name ?? 'Default') : nameOf(entry, key);
}

const titleOf = ({ instances }: KeyList, instance: string | undefined) =>
  sentence('users.name', {
    instance: instances.find(({ id }) => id === instance)?.title ?? instance ?? '',
  });

function thenSentences(
  overview: VaultOverview,
  changes: Changes,
  entry: KeyList,
  { says, keys, instance }: ReturnType<typeof sayThen>,
): Sentence[] {
  const { provider, freewayBox } = entry;
  const values = (vaultKey = '') => ({
    provider: provider.name,
    key: vaultKey && nameAfter(overview, changes, vaultKey),
  });
  // Also if Freeway couldn't be asked, or is switched off here: later it would take them.
  if (says === 'unmarked') {
    return keys.map((vaultKey) => sentence('freeway.thenUnmarked', values(vaultKey)));
  }
  if (!freewayBox) return [];
  if (freewayBox.says === 'switched-off') return [sentence('freeway.switchedOff', values())];
  switch (says) {
    case 'uses':
      return [sentence('freeway.thenUses', values(keys[0]))];
    case 'billed':
      return [sentence('freeway.thenBilled', values(keys[0]))];
    case 'rejected':
      return [sentence('freeway.thenRejected', values(keys[0]))];
    case 'off':
      return [sentence('freeway.thenOff', values())];
    case 'instance-off':
      return [
        sentence('freeway.thenInstanceOff', {
          ...values(keys[0]),
          instance: titleOf(entry, instance),
        }),
      ];
    default:
      return [sentence('freeway.thenNothing', values())];
  }
}

/** What Freeway does at a provider once the key of its own is removed. Nothing if that changes nothing. */
export function withoutOwnKey(
  overview: VaultOverview,
  entry: KeyList,
  changes: Changes,
): Sentence[] {
  if (entry.freewayBox?.isOwnChoice) return [];
  const then = sayThen(automaticAfter(overview, entry, changes));
  return thenSentences(overview, changes, entry, then);
}

/**
 * What Freeway goes on with on "Automatic" if the key it uses is removed or marked as billed.
 * If it uses none now, only a key without a mark is worth a word: a free one costs nothing.
 */
export function goesOn(overview: VaultOverview, entry: KeyList, changes: Changes): Sentence[] {
  const next = movesTo(overview, entry, changes);
  if (next === undefined) return [];
  const isOpen = couldCostMoney(next, tierAfter(overview, changes, next));
  const usesNone =
    ['switched-off', 'choice-gone'].includes(entry.freewayBox?.says ?? '') ||
    usedOf(automaticAfter(overview, entry)) === undefined;
  if (!isOpen && usesNone) return [];
  return thenSentences(overview, changes, entry, {
    says: isOpen ? 'unmarked' : 'uses',
    keys: [next],
  });
}

export interface BoxSays {
  sentences: Sentence[];
  /** The key that Freeway uses now although nobody said whether it is billed. */
  asksAbout?: string;
}

/** What the box about Freeway says at a provider, and which key it asks about. */
export function boxSays(
  overview: VaultOverview,
  entry: KeyList,
  box: FreewayBox,
  changes: Changes,
): BoxSays {
  const sentences = boxSentences(overview, entry, box, changes);
  const asks = sentences.some(({ key }) => key === 'freeway.usesUnmarked');
  return { sentences, ...(asks && box.key && { asksAbout: box.key.vaultKey }) };
}

/** What Freeway does at a provider, or will do once the key it uses there is removed. */
function boxSentences(
  overview: VaultOverview,
  entry: KeyList,
  { says, key, isOwnChoice }: FreewayBox,
  changes: Changes,
): Sentence[] {
  const { provider, main, isOnAutomatic } = entry;
  const goes = key !== undefined && changes.removed.has(key.vaultKey);
  if (goes && key.forFreeway) {
    const next = withoutOwnKey(overview, entry, changes);
    if (next.length > 0) return next;
  }
  // An instance never moves on to another key by itself.
  if (goes && isOwnChoice) return [sentence('freeway.choiceHasNoKey')];
  const onlyRemoved: Changes = { ...NO_CHANGES, removed: changes.removed };
  const nameNow = (vaultKey: string) => nameOf(entry, placeOf(overview, vaultKey).key);
  /** What is missing, or was if this is saved. */
  const missing = (): Sentence[] => {
    const now = automaticAfter(overview, entry);
    const after = automaticAfter(overview, entry, onlyRemoved);
    const {
      says: what,
      keys,
      instance,
    } = sayNow(after, main.vaultKey, entry.keys.some(isSavedKey));
    const values = { provider: provider.name, key: nameNow(keys[0] ?? main.vaultKey) };
    switch (what) {
      case 'needs-mark':
        return [sentence('freeway.needsMark', values)];
      case 'switch-on':
        return [sentence('freeway.switchOn', values)];
      case 'switch-on-instance':
        return [
          sentence('freeway.switchOnInstance', { ...values, instance: titleOf(entry, instance) }),
        ];
      case 'rejected':
        return [sentence('freeway.isRejected', values)];
      case 'instance-no-key': {
        // It still has it until this is saved, also if Freeway doesn't use it.
        const isMissingNow = now.leftOut === what && now.moduleId === after.moduleId;
        if (goes || !isMissingNow) return [sentence('freeway.thenNothing', values)];
        return [
          sentence('freeway.instanceHasNoKey', { ...values, instance: titleOf(entry, instance) }),
        ];
      }
      default:
        return [sentence('freeway.needsFree')];
    }
  };
  if (says === 'uses-default') {
    const next = goesOn(overview, entry, changes);
    if (next.length > 0) return next;
    if (goes) return missing();
  }
  if (key && !isSavedKey(key) && says !== 'switched-off') {
    return [
      isOwnChoice
        ? sentence('freeway.choiceHasNoKey')
        : sentence('freeway.ownMissing', { provider: provider.name }),
    ];
  }
  switch (says) {
    case 'only-this':
      return [
        sentence('freeway.onlyThis'),
        ...(key && asksForTier(key)
          ? [sentence('freeway.needsMark', { key: nameOf(entry, key) })]
          : []),
      ];
    case 'not-used':
      return [sentence('freeway.notUsed')];
    case 'choice-gone':
      return [sentence('freeway.choiceGone')];
    case 'switched-off': {
      const off = sentence('freeway.switchedOff', { provider: provider.name });
      // Whoever switches it on there isn't asked for the mark any more.
      const { unmarked } = automaticAfter(overview, entry, onlyRemoved);
      if (!isOnAutomatic || !unmarked.includes(main.vaultKey)) return [off];
      return [off, sentence('freeway.needsMark', { key: nameNow(main.vaultKey) })];
    }
    case 'uses-default': {
      if (!key) return missing();
      const tier = tierAfter(overview, changes, key.vaultKey);
      // Just marked, and nothing else is there that Freeway would go on with.
      if (tier === 'billed') return [sentence('freeway.needsFree')];
      return [
        sentence(tier === 'free' ? 'freeway.usesFree' : 'freeway.usesUnmarked', {
          key: nameOf(entry, key),
        }),
      ];
    }
    default:
      return isOwnChoice ? [sentence('freeway.choiceHasNoKey')] : missing();
  }
}

const namesOfInstances = (users: VaultKey['users']) =>
  users.flatMap((user) =>
    user.kind === 'instance' ? [sentence('users.name', { instance: user.title })] : [],
  );

/** Who misses a key that isn't there, in a few words, and what that means. */
export function whoMisses(
  { name }: VaultProvider,
  { users, forFreeway }: Pick<VaultKey, 'users' | 'forFreeway'>,
): { who: Sentence[]; text: Sentence[] } {
  const names = namesOfInstances(users);
  const isOfInstances = names.length > 0;
  return {
    who: [...names, ...(forFreeway ? [sentence('simple.freewayKey')] : [])],
    text: [
      ...(isOfInstances
        ? [sentence('missing.instances', { count: names.length, instances: names })]
        : []),
      ...(forFreeway ? [sentence('freeway.ownMissing', { provider: name })] : []),
    ],
  };
}

/** Who uses a key, as a sentence. */
export function usersSentence(
  { users, forFreeway }: Pick<VaultKey, 'users' | 'forFreeway'>,
  { complete, freewayKnown }: Pick<VaultOverview, 'complete' | 'freewayKnown'>,
): Sentence {
  if (!complete) return sentence('users.unknown');
  const withFreeway = users.some(({ kind }) => kind === 'freeway');
  if (users.some(({ kind }) => kind === 'others')) {
    return sentence(withFreeway ? 'users.othersAndFreeway' : 'users.others');
  }
  const names = namesOfInstances(users);
  if (names.length === 0) {
    if (withFreeway) return sentence('users.onlyFreeway');
    if (!forFreeway) return sentence('users.nobody');
    return sentence(freewayKnown ? 'users.notFreeway' : 'users.unknown');
  }
  if (names.length === 1) {
    return sentence(withFreeway ? 'users.instanceAndFreeway' : 'users.onlyInstance', {
      instance: names[0],
    });
  }
  return sentence(withFreeway ? 'users.instancesAndFreeway' : 'users.instances', {
    instances: names,
  });
}

/**
 * For each key that goes away although something uses it, what that is, and for the one of
 * Freeway what Freeway does then. On "Automatic" also which key Freeway goes on with if it
 * loses the one it uses.
 */
export function beforeSaving(overview: VaultOverview, changes: Changes): Sentence[] {
  const goingOn = overview.providers.flatMap((entry) => goesOn(overview, entry, changes));
  const used = [...changes.removed].flatMap((vaultKey) => {
    const { entry, key } = placeOf(overview, vaultKey);
    if (!entry || !overview.complete) return [];
    const sentences: Sentence[] = [];
    if (key.users.some(({ kind }) => !key.forFreeway || kind !== 'freeway')) {
      sentences.push(
        sentence('changes.inUse', {
          provider: entry.provider.name,
          key: nameOf(entry, key),
          users: usersSentence(key, overview),
        }),
      );
    }
    if (key.forFreeway) {
      sentences.push(
        sentence('changes.freewayKeyGoes', { provider: entry.provider.name }),
        ...withoutOwnKey(overview, entry, changes),
      );
    }
    return sentences;
  });
  const isAnyWithout = [...changes.removed].some((vaultKey) =>
    placeOf(overview, vaultKey).key.users.some(({ kind }) => kind !== 'freeway'),
  );
  return [
    ...used,
    ...(isAnyWithout && overview.complete ? [sentence('changes.instanceKeyGone')] : []),
    ...goingOn,
  ];
}

/** Who uses each key that is about to go away, and what Freeway does without it, to compare. */
export function usersOfRemoved(overview: VaultOverview, changes: Changes): Map<string, string> {
  return new Map(
    [...changes.removed].map((vaultKey) => {
      const { entry, key } = placeOf(overview, vaultKey);
      const next = entry && (key.forFreeway ? withoutOwnKey : goesOn)(overview, entry, changes);
      return [vaultKey, JSON.stringify([usersSentence(key, overview), next])];
    }),
  );
}

// ---- what Freeway has to hear after a save

export interface FreewayTask {
  provider: VaultProvider;
  /** The key that Freeway is to use. */
  vaultKey: string;
  /** The other way round: this key is gone, and Freeway is to have none of its own any more. */
  isRemoval?: true;
}

/** By the ID of the provider. */
export type FreewayTasks = ReadonlyMap<string, FreewayTask>;

/**
 * What follows from a save. `overview` is how the keys were, with who uses them, and
 * `saved` how the changed and removed ones are now.
 */
export function tasksAfter(overview: VaultOverview, drafts: Drafts, saved: SentKeys): FreewayTasks {
  const tasks = new Map<string, FreewayTask>();
  // A new key comes last: with it nothing has to be taken away before.
  for (const isNew of [false, true]) {
    for (const [vaultKey, now] of saved) {
      const { entry, key } = placeOf(overview, vaultKey);
      if (!entry) continue;
      const { provider, main } = entry;
      const isDefault = [provider.vaultKey, main.vaultKey].includes(vaultKey);
      const isForFreeway =
        now.hasNewValue && drafts.get(vaultKey)?.forFreeway && now.tier !== 'billed' && !isDefault;
      if (isNew && isForFreeway) tasks.set(provider.id, { provider, vaultKey });
      if (!isNew && !now.isSaved && key.forFreeway) {
        tasks.set(provider.id, { provider, vaultKey, isRemoval: true });
      }
    }
  }
  return tasks;
}

/**
 * The tasks without the new keys that Freeway can't use any more: one that is gone, or
 * marked as billed. That only takes the keys, and not who uses them.
 */
export const tasksWithKey = (overview: VaultOverview, tasks: FreewayTasks): FreewayTasks =>
  new Map(
    [...tasks].filter(([, { vaultKey, isRemoval }]) => {
      const { key } = placeOf(overview, vaultKey);
      return isRemoval || (isSavedKey(key) && key.tier !== 'billed');
    }),
  );

/**
 * The tasks that still make sense with the keys as they are now: another tab may have
 * removed the key, or given Freeway another one.
 */
export function tasksThatApply(overview: VaultOverview, tasks: FreewayTasks): FreewayTasks {
  const usable = tasksWithKey(overview, tasks);
  if (!overview.complete) return usable;
  return new Map(
    [...usable].filter(([id, { vaultKey, isRemoval }]) => {
      const entry = overview.providers.find(({ provider }) => provider.id === id);
      // A default key that isn't there is in no list, and Freeway can be set to it too.
      const own = entry ? [...entry.keys, entry.main].filter((key) => key.forFreeway) : [];
      if (isRemoval) return own.some((key) => key.vaultKey === vaultKey && !isSavedKey(key));
      return !own.some((key) => key.vaultKey !== vaultKey && isSavedKey(key));
    }),
  );
}

/** The tasks that nobody has done by now. Only the answer may have got lost. */
export function tasksNotDone(overview: VaultOverview, tasks: FreewayTasks): FreewayTasks {
  return new Map(
    [...tasksThatApply(overview, tasks)].filter(([id, { vaultKey, isRemoval }]) => {
      const box = overview.providers.find(({ provider }) => provider.id === id)?.freewayBox;
      const isSet = box?.says === 'only-this' && !box.isOwnChoice && box.key?.vaultKey === vaultKey;
      return isRemoval || !isSet;
    }),
  );
}

/** The removals that have to wait: by now Freeway could go on with a key that nobody marked. */
export function tasksToAskAbout(overview: VaultOverview, tasks: FreewayTasks) {
  const ready = new Map(tasks);
  const waiting = new Map<string, FreewayTask>();
  const unmarked: string[] = [];
  for (const [id, task] of tasks) {
    if (!task.isRemoval) continue;
    const keys = withoutMarkForFreeway(overview, {
      ...NO_CHANGES,
      removed: new Set([task.vaultKey]),
    });
    if (keys.length === 0) continue;
    ready.delete(id);
    waiting.set(id, task);
    unmarked.push(...keys);
  }
  return { ready, waiting, unmarked };
}
