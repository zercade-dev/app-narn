/**
 * What is typed or marked for removal in the vault dialog and isn't saved yet: what it
 * would change, what is missing before it can be saved, and what is left of it once the
 * keys were changed somewhere else.
 */
import type { KeyInfo, KeyInfoPatch, KeyTier } from '@zercade-dev/narn-shared';
import { keyFacts, tierFromKey } from '../../lib/key-facts.js';
import { defaultName, isNameTaken, nameToSave, namesOf } from '../../lib/key-names.js';
import {
  isSavedKey,
  onlyUserKnows,
  placeOf,
  type KeyList,
  type VaultKey,
  type VaultOverview,
} from './overview.js';

export interface Draft {
  value: string;
  name: string;
  /** The name that the field began with, saved or only filled in. */
  start: string;
  /** Only if somebody chose it in these fields. */
  tier?: KeyTier;
  /** A key for NARN Freeway, so it's free tier and nobody is asked. */
  forFreeway?: boolean;
}

export type Drafts = ReadonlyMap<string, Draft>;
export type Removed = ReadonlySet<string>;

/** Everything that isn't saved. */
export interface Changes {
  drafts: Drafts;
  removed: Removed;
}

export const NO_CHANGES: Changes = { drafts: new Map(), removed: new Set() };

/** How a save leaves a key. */
export interface SentKey extends KeyInfo {
  isSaved: boolean;
  /** A typed key went along. */
  hasNewValue?: boolean;
}

export type SentKeys = ReadonlyMap<string, SentKey>;

const withPurpose = (key: VaultKey, draft: Draft | undefined): VaultKey =>
  draft?.forFreeway ? { ...key, forFreeway: true } : key;

/** The server cuts off the spaces around a name. */
const isSameName = (one = '', other = '') => one.trim() === other.trim();

/**
 * The keys of a provider with the names that are typed in the open fields, each as if it
 * were saved. `except` is the key whose own fields it is about.
 */
function keysAsTyped(entry: KeyList, overview: VaultOverview, drafts: Drafts, except: string) {
  const typed = new Map(
    [...drafts].filter(
      ([vaultKey]) => vaultKey !== except && placeOf(overview, vaultKey).entry === entry,
    ),
  );
  const known = entry.keys.map((key): VaultKey => {
    const draft = typed.get(key.vaultKey);
    typed.delete(key.vaultKey);
    // A number that is only filled in can still go to another key, unless it's saved with this one.
    if (!draft || (isSavedKey(key) && isSameName(draft.name, draft.start))) return key;
    return { ...key, isSaved: true, state: 'saved', name: draft.name };
  });
  const added = [...typed].map(([vaultKey, { name, forFreeway = false }]): VaultKey => ({
    vaultKey,
    isSaved: true,
    state: 'saved',
    name,
    users: [],
    isDefault: false,
    forFreeway,
  }));
  return [...known, ...added];
}

/** The fields about a key as they open, with its name or the one that is filled in. */
export function startDraft(
  overview: VaultOverview,
  vaultKey: string,
  drafts: Drafts,
  { forFreeway = false }: Pick<Draft, 'forFreeway'> = {},
): Draft {
  const { entry, key } = placeOf(overview, vaultKey);
  const draft: Draft = { value: '', name: '', start: '', ...(forFreeway && { forFreeway }) };
  const saved = entry
    ? isSavedKey(key) && namesOf(entry.provider, entry.keys).get(vaultKey)
    : key.name;
  const name = saved || nameIfEmpty(overview, vaultKey, new Map(drafts).set(vaultKey, draft));
  return { ...draft, name, start: name };
}

/** What a key is called if the field for its name stays empty. */
export function nameIfEmpty(overview: VaultOverview, vaultKey: string, drafts: Drafts): string {
  const { entry, key } = placeOf(overview, vaultKey);
  if (!entry) return '';
  const typed = keysAsTyped(entry, overview, drafts, vaultKey);
  return defaultName(entry.provider, withPurpose(key, drafts.get(vaultKey)), typed);
}

/** The mark that a save would write. */
export function tierOf(key: VaultKey, draft: Draft): KeyTier | undefined {
  const value = draft.value.trim();
  const facts = keyFacts(key.vaultKey);
  if (facts.ask === 'from-key') return value ? tierFromKey(facts, value) : key.tier;
  if (draft.forFreeway) return value ? 'free' : key.tier;
  if (draft.tier) return draft.tier;
  switch (facts.ask) {
    // The mark of the old key says nothing about a new one.
    case 'required':
      return value ? undefined : key.tier;
    // No free keys here, so a new key is billed unless somebody says otherwise. A saved one
    // without a mark stays so until its key is replaced.
    case 'preset-billed':
      return key.tier ?? (value || !isSavedKey(key) ? 'billed' : undefined);
    // Nobody is asked here, so "Billed" stays until somebody changes it.
    default:
      return value && key.tier === 'free' ? undefined : key.tier;
  }
}

/** Whether a typed key can't be saved yet, because only the user can say what kind it is. */
export const waitsForTier = (key: VaultKey, draft: Draft): boolean =>
  draft.value.trim() !== '' && onlyUserKnows(key.vaultKey) && !tierOf(key, draft);

/** A name as the server takes it: with a space for each kind of line break. */
export const withoutBreaks = (name: string) =>
  name.replaceAll(/[\n\v\f\r\u0085\u2028\u2029]/g, ' ');

interface Edit {
  vaultKey: string;
  entry?: KeyList;
  value: string;
  isNew: boolean;
  isNamed: boolean;
  name?: string;
  tier?: KeyTier;
  waits: boolean;
}

/**
 * The drafts that change something. One about a key that is gone by now has nothing to
 * change, unless a key was typed.
 */
function edits(overview: VaultOverview, { drafts, removed }: Changes): Edit[] {
  return [...drafts].flatMap(([vaultKey, draft]): Edit[] => {
    if (removed.has(vaultKey)) return [];
    const { entry, key } = placeOf(overview, vaultKey);
    const value = draft.value.trim();
    const isNew = !isSavedKey(key);
    const name = entry
      ? nameToSave(
          entry.provider,
          withPurpose(key, draft),
          keysAsTyped(entry, overview, drafts, vaultKey),
          draft.name,
        )
      : draft.name.trim() || undefined;
    // An emptied field stands for the name that is filled in.
    const isNamed = entry
      ? !isSameName(draft.name.trim() || (name ?? 'Default'), draft.start)
      : !isSameName(draft.name, draft.start);
    const tier = tierOf(key, draft);
    if (!value && (isNew || (!isNamed && tier === key.tier))) return [];
    return [
      { vaultKey, entry, value, isNew, isNamed, name, tier, waits: waitsForTier(key, draft) },
    ];
  });
}

/**
 * Whether somebody typed or chose something in the open fields, also if a save wouldn't
 * take it yet, such as the name of a key that isn't there.
 */
export const hasTyped = (overview: VaultOverview, drafts: Drafts): boolean =>
  [...drafts].some(([vaultKey, draft]) => {
    const { key } = placeOf(overview, vaultKey);
    const isMarked = draft.tier && draft.tier !== tierOf(key, { ...draft, tier: undefined });
    // An emptied field stands for the name that is filled in.
    const isNamed = draft.name.trim() !== '' && !isSameName(draft.name, draft.start);
    return draft.value !== '' || isNamed || Boolean(isMarked);
  });

const removals = (overview: VaultOverview, removed: Removed) =>
  [...removed].filter((vaultKey) => isSavedKey(placeOf(overview, vaultKey).key));

/**
 * How many keys a save adds, changes and removes. After a save without an answer (`sent`),
 * what was set back by hand looks like no change, but it is one if that save worked.
 */
export function pending(overview: VaultOverview, changes: Changes, sent: SentKeys = new Map()) {
  const all = edits(overview, changes);
  const added = all.filter(({ isNew }) => isNew).length;
  const next = afterSaving(overview, changes);
  const setBack = [...sent.keys()].filter((vaultKey) => !next.has(vaultKey)).length;
  return {
    added,
    changed: all.length - added + setBack,
    removed: removals(overview, changes.removed).length,
  };
}

/** The typed keys that can't be saved yet, see {@link waitsForTier}. */
export const withoutTier = (overview: VaultOverview, changes: Changes): string[] =>
  edits(overview, changes)
    .filter(({ waits }) => waits)
    .map(({ vaultKey }) => vaultKey);

/**
 * The keys that can't be saved because somebody typed the name of another one, which can
 * be in other open fields. A name that nobody typed is never one of them, and the name of
 * a key that goes away is free.
 */
export function withTakenName(overview: VaultOverview, changes: Changes): string[] {
  const { drafts, removed } = changes;
  return edits(overview, changes)
    .filter(({ vaultKey, entry, isNamed, name }) => {
      if (!entry || !isNamed || !drafts.get(vaultKey)?.name.trim()) return false;
      const staying = keysAsTyped(entry, overview, drafts, vaultKey).filter(
        (key) => !removed.has(key.vaultKey),
      );
      return isNameTaken(entry.provider, staying, name ?? 'Default', vaultKey);
    })
    .map(({ vaultKey }) => vaultKey);
}

/**
 * What the request that saves carries. `null` removes a key. An entry of `keyInfo`
 * replaces the saved one as a whole, so it has name and mark, also if only one changed.
 */
export function toSave(
  overview: VaultOverview,
  changes: Changes,
): { updates: Record<string, string | null>; keyInfo: KeyInfoPatch } {
  const all = edits(overview, changes);
  return {
    updates: Object.fromEntries<string | null>([
      ...all.filter(({ value }) => value).map(({ vaultKey, value }) => [vaultKey, value] as const),
      ...removals(overview, changes.removed).map((vaultKey) => [vaultKey, null] as const),
    ]),
    keyInfo: Object.fromEntries(
      all.map(({ vaultKey, name, tier }) => [
        vaultKey,
        {
          ...(name && { name }),
          // The server reads this kind of mark from the key itself.
          ...(tier && keyFacts(vaultKey).ask !== 'from-key' && { tier }),
        },
      ]),
    ),
  };
}

/** How the changed and removed keys are once all of it is saved. */
export function afterSaving(overview: VaultOverview, changes: Changes): Map<string, SentKey> {
  return new Map<string, SentKey>([
    ...edits(overview, changes).map(
      ({ vaultKey, value, name, tier }) =>
        [
          vaultKey,
          {
            isSaved: true,
            ...(name && { name }),
            ...(tier && { tier }),
            ...(value && { hasNewValue: true }),
          },
        ] as const,
    ),
    ...removals(overview, changes.removed).map(
      (vaultKey) => [vaultKey, { isSaved: false }] as const,
    ),
  ]);
}

/**
 * Whether a key is still as it was, as far as the server tells: it never says that a key
 * was replaced by one with the same name and mark.
 */
const isSameKey = (before: SentKey, now: SentKey) =>
  before.isSaved === now.isSaved && before.name === now.name && before.tier === now.tier;

/**
 * Whether a typed key that was sent may be there now, after a save without an answer. Then
 * nobody can tell which key it is, also if its name and its mark are those of the old one.
 */
export function mayHaveArrived(
  before: VaultOverview,
  now: VaultOverview,
  sent: SentKeys,
  vaultKey: string,
): boolean {
  const went = sent.get(vaultKey);
  if (!went?.hasNewValue) return false;
  const current = placeOf(now, vaultKey).key;
  return isSameKey(went, current) || !isSameKey(placeOf(before, vaultKey).key, current);
}

export interface Merged extends Changes {
  /** Somebody has to look at it again before it's saved. */
  isChanged: boolean;
}

/**
 * What is left of the changes once the server said how the keys are now. What was typed
 * stays, and what nobody touched here follows along, or saving would undo what another tab
 * did. `sent`: after a save without an answer, how the keys are if it worked.
 */
export function goOnFrom(
  before: VaultOverview,
  now: VaultOverview,
  { drafts, removed }: Changes,
  sent: SentKeys = new Map(),
): Merged {
  const at = (overview: VaultOverview, vaultKey: string) => placeOf(overview, vaultKey).key;
  const isAsSent = (vaultKey: string) => {
    const went = sent.get(vaultKey);
    return went !== undefined && isSameKey(went, at(now, vaultKey));
  };
  // Also fields that change nothing yet: with another key below them they could.
  let isChanged = [...drafts.keys(), ...removed].some(
    (vaultKey) => !isAsSent(vaultKey) && !isSameKey(at(before, vaultKey), at(now, vaultKey)),
  );

  const nextDrafts = new Map(drafts);
  for (const [vaultKey, draft] of drafts) {
    const [old, current] = [at(before, vaultKey), at(now, vaultKey)];
    const isNewKey = draft.value.trim() !== '';
    if (isSavedKey(old) && !isSavedKey(current) && !isNewKey) {
      isChanged = true;
      nextDrafts.delete(vaultKey);
      continue;
    }
    // Its field may be empty again by now.
    const hasArrived = mayHaveArrived(before, now, sent, vaultKey);
    if (hasArrived && !isNewKey) isChanged = true;
    // As it was at first, but not as it was sent: then somebody set it back.
    const went = sent.get(vaultKey);
    const last = went ?? old;
    const wentName = went?.isSaved ? (went.name ?? 'Default') : undefined;
    const isNameUntouched =
      isSameName(draft.name, draft.start) && (!went || isSameName(wentName, draft.start));
    const isTierUntouched = draft.tier === old.tier && last.tier === old.tier;
    // A mark for a key that was never typed says nothing about the one that is there now.
    const isForAnother = isSavedKey(current) && (!isSavedKey(old) || hasArrived);
    const { start } = startDraft(now, vaultKey, nextDrafts, draft);
    nextDrafts.set(vaultKey, {
      ...draft,
      name: isNameUntouched ? start : draft.name,
      start,
      tier: !isNewKey && (isTierUntouched || isForAnother) ? undefined : draft.tier,
    });
  }
  const nextRemoved = new Set([...removed].filter((vaultKey) => isSavedKey(at(now, vaultKey))));

  // Never more than what counted as a change before.
  const counted = afterSaving(before, { drafts, removed });
  const next = afterSaving(now, { drafts: nextDrafts, removed: nextRemoved });
  for (const vaultKey of next.keys()) {
    if (!counted.has(vaultKey) && !sent.has(vaultKey)) isChanged = true;
  }
  return { drafts: nextDrafts, removed: nextRemoved, isChanged };
}
