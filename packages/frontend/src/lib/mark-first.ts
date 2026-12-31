/**
 * Asks whether a saved key is billed before something begins to use it. NARN Freeway takes
 * a key as long as nobody says that it is billed, so whatever gives it one it didn't use
 * before goes through here: an instance made, switched on or put on another key, a choice
 * for Freeway, and an instance that goes away so that Freeway moves on to the next one.
 */
import { create } from 'zustand';
import {
  freewayMayUse,
  isKeyOf,
  type FreewayStatusProvider,
  type KeyInfoMap,
} from '@zercade-dev/narn-shared';
import { sentence, type Sentence } from '../components/vault/sentence.js';
import { apiRequest } from '../hooks/use-api.js';
import { isSwitchedOn, useModuleNamesStore } from '../stores/module-names-store.js';
import { useVaultStore } from '../stores/vault-store.js';
import { couldCostMoney, isOnlyUsedIfChosen, onAutomatic } from './freeway-automatic.js';
import { openKey } from './freeway-left-out.js';
import { keyFacts } from './key-facts.js';
import { keysOf, namesOf, type KeyInstance } from './key-names.js';
import { openVault } from './open-vault.js';
import { keyOfModule, providerKeyFor, providerName, type KeyUser } from './provider-keys.js';
import { isFreeKeyProvider, providerInstanceId } from './simple-provider.js';
import { areKeysKnown } from './vault-state.js';

interface Question {
  vaultKey: string;
  why: Sentence;
  /** What was begun is lost on the way to the vault page, so it has to be done again. */
  isLost: boolean;
  /** Somebody goes to the vault page. */
  onLeave: () => void;
  onCancel: () => void;
}

/** What `MarkFirstDialog` asks in the web version, before the way out of the app. */
export const useMarkQuestion = create<{ question?: Question }>(() => ({}));

interface KnownKeys {
  keys: readonly string[];
  keyInfo: KeyInfoMap;
}

interface Asking {
  /** For what the key is wanted. */
  wantedFor?: 'instance' | 'freeway';
  /** The module list, for the name of the key. */
  modules?: readonly KeyInstance[];
  /** In the web version: somebody goes to the vault page. */
  onLeave?: () => void;
  /** What was begun goes on by itself when they come back, so they needn't do it again. */
  goesOn?: boolean;
}

/** Whether Freeway could spend money with a key of this provider that has no mark. */
const needsMarks = (base: string | undefined): boolean => {
  const defaultKey = base && providerKeyFor(base);
  return !!defaultKey && isFreeKeyProvider(base) && couldCostMoney(defaultKey, undefined);
};

/** Whether nobody said if this saved key is billed, and Freeway could spend money with it. */
export function isUnmarked(
  vaultKey: string,
  { keys, keyInfo }: KnownKeys = useVaultStore.getState(),
): boolean {
  return (
    keys.includes(vaultKey) &&
    keyInfo[vaultKey]?.tier === undefined &&
    needsMarks(keyFacts(vaultKey).base)
  );
}

/** What a saved key is called. */
export function savedKeyName(vaultKey: string, modules: readonly KeyInstance[] = []): string {
  const { base } = keyFacts(vaultKey);
  const defaultKey = base && providerKeyFor(base);
  if (!base || !defaultKey) return vaultKey;
  const provider = { id: base, name: providerName(base), vaultKey: defaultKey };
  const keys = keysOf(provider, useVaultStore.getState(), modules);
  return namesOf(provider, keys).get(vaultKey) ?? vaultKey;
}

const areKeysKnownNow = () => areKeysKnown(useVaultStore.getState());

let asking: Promise<void> = Promise.resolve();

/**
 * Says whether `vaultKey` can be used now. If its mark is missing, somebody is asked for it
 * first. `false` if they don't choose one or don't open a locked vault, and in the web
 * version always, since they leave the app for it.
 */
export async function markFirst(
  vaultKey: string,
  { wantedFor = 'instance', ...asked }: Asking = {},
): Promise<boolean> {
  if (!needsMarks(keyFacts(vaultKey).base)) return true;
  if (!areKeysKnownNow() && !(await openVault({ ifThereIsOne: true }))) return false;
  if (!isUnmarked(vaultKey)) return true;
  // One question at a time: a second one would take the place of the first.
  const before = asking;
  let isDone = () => {};
  asking = new Promise((resolve) => (isDone = resolve));
  await before;
  try {
    // It can have been locked meanwhile.
    if (!areKeysKnownNow()) return false;
    return !isUnmarked(vaultKey) || (await ask(vaultKey, { wantedFor, ...asked }));
  } finally {
    isDone();
  }
}

function ask(vaultKey: string, { wantedFor, modules, onLeave, goesOn }: Asking): Promise<boolean> {
  const why = sentence(wantedFor === 'freeway' ? 'freeway.thenUnmarked' : 'tier.beforeInstance', {
    key: savedKeyName(vaultKey, modules),
  });
  return new Promise((resolve) => {
    if (useVaultStore.getState().cloudManaged) {
      const close = () => {
        useMarkQuestion.setState({ question: undefined });
        resolve(false);
      };
      useMarkQuestion.setState({
        question: {
          vaultKey,
          why,
          isLost: !goesOn,
          onLeave: () => {
            onLeave?.();
            close();
            openKey(vaultKey, true);
          },
          onCancel: close,
        },
      });
      return;
    }
    openKey(vaultKey, false, {
      showSaved: true,
      why,
      // Somebody can also have removed it there.
      onClosed: () =>
        resolve(useVaultStore.getState().keys.includes(vaultKey) && !isUnmarked(vaultKey)),
    });
  });
}

/**
 * {@link markFirst} for the key that a module runs on, before that is switched on. Also if
 * Freeway would use another key first: it goes on with this one if that is refused.
 */
export async function markFirstFor(module: KeyUser, asking?: Asking): Promise<boolean> {
  const base = module.id.split(':')[0];
  const defaultKey = providerKeyFor(base);
  if (defaultKey === undefined || !needsMarks(base)) return true;
  if (!areKeysKnownNow() && !(await openVault({ ifThereIsOne: true }))) return false;
  const vaultKey = keyOfModule(module, defaultKey, useVaultStore.getState().keys);
  if (!isUnmarked(vaultKey)) return true;
  // Without an answer it could be new to Freeway.
  if (!(await isNewToFreeway(base, defaultKey, module.id, vaultKey).catch(() => true))) return true;
  return markFirst(vaultKey, asking);
}

/**
 * Whether the default instance of a provider would be switched on with a key that has no
 * mark. One that is on goes on with its key.
 */
export function startsUnmarked(base: string, vaultKey: string | undefined): boolean {
  const { switchedOn } = useModuleNamesStore.getState();
  const isOn = switchedOn.includes(providerInstanceId(base));
  return !isOn && vaultKey !== undefined && isUnmarked(vaultKey);
}

export interface FreewayModule extends KeyInstance {
  enabled?: boolean;
  active?: boolean;
}

/** What decides which key Freeway uses at a provider. */
export interface FreewaySetup {
  modules: readonly FreewayModule[];
  /** The instance somebody chose. Without one it is on "Automatic". */
  chosenId?: string;
  isDisabled: boolean;
}

/**
 * The key that Freeway uses then, whether or not it has its mark. While the instance that
 * somebody chose is off, that is none, unless `alsoIfOff`.
 */
function freewayKeyThen(
  base: string,
  defaultKey: string,
  { modules, chosenId, isDisabled }: FreewaySetup,
  rejectedKeys: readonly string[],
  { alsoIfOff = false } = {},
): string | undefined {
  if (isDisabled) return undefined;
  const { keys, keyInfo } = useVaultStore.getState();
  const candidates = modules
    .filter(({ id, baseModuleId }) => id === base || baseModuleId === base)
    .map((module) => {
      const vaultKey = keyOfModule(module, defaultKey, keys);
      return {
        id: module.id,
        madeFor: module.madeFor,
        vaultKey,
        hasKey: keys.includes(vaultKey),
        namesKey: module.linkedKey !== undefined,
        isOn: isSwitchedOn(module),
        tier: keyInfo[vaultKey]?.tier,
        isRejected: rejectedKeys.includes(vaultKey),
      };
    });
  if (chosenId !== undefined) {
    const chosen = candidates.find(({ id }) => id === chosenId);
    // Also if it was rejected: nobody is asked when that changes.
    const isUsed =
      chosen?.hasKey &&
      (chosen.isOn || alsoIfOff) &&
      freewayMayUse(keyFacts(defaultKey), chosen.tier);
    return isUsed ? chosen.vaultKey : undefined;
  }
  const { leftOut, vaultKey } = onAutomatic(
    { id: base, vaultKey: defaultKey },
    candidates.filter(({ madeFor }) => madeFor !== 'freeway'),
  );
  return leftOut === undefined ? vaultKey : undefined;
}

/** How things are now at a provider. Throws if there is no answer. */
async function freewayNow(
  base: string,
): Promise<{ now: FreewaySetup; rejectedKeys: readonly string[] }> {
  const [list, status] = await Promise.all([
    apiRequest<{ modules: FreewayModule[] }>('/modules'),
    apiRequest<{ providers?: FreewayStatusProvider[] }>('/freeway/status'),
  ]);
  const provider = status.providers?.find(({ moduleId }) => moduleId === base);
  return {
    now: {
      modules: list.modules,
      chosenId: provider?.chosenId,
      isDisabled: provider?.disabled === true,
    },
    rejectedKeys: provider?.rejectedKeys ?? [],
  };
}

/** Whether Freeway could begin to use this key once the module `id` is on. */
async function isNewToFreeway(
  base: string,
  defaultKey: string,
  id: string,
  vaultKey: string,
): Promise<boolean> {
  const { now, rejectedKeys } = await freewayNow(base);
  const isOwnKey = isOnlyUsedIfChosen({ id: base, vaultKey: defaultKey }, { id, vaultKey });
  if (isOwnKey && now.chosenId !== id) return false;
  return freewayKeyThen(base, defaultKey, now, rejectedKeys) !== vaultKey;
}

/** Whether a change at this provider could lead Freeway to a key without a mark. */
export function mayMeetUnmarked(base: string): boolean {
  const defaultKey = providerKeyFor(base);
  if (defaultKey === undefined || !needsMarks(base)) return false;
  const vault = useVaultStore.getState();
  if (!areKeysKnown(vault)) return true;
  return vault.keys.some((key) => isKeyOf(defaultKey, key) && isUnmarked(key));
}

/**
 * Says whether a change may be made. If Freeway would go on with another key after it, and
 * that one has no mark, somebody is asked for it first. What Freeway uses already it may
 * go on using. Throws if there is no answer to how things are now.
 *
 * A locked vault is opened before anything else. Until then nobody knows which key an older
 * instance runs on, nor does the server say which keys were rejected.
 *
 * A project can have switches of its own. `inProject` puts them in place of the global ones.
 */
export async function markFirstForFreeway(
  base: string,
  change: (now: FreewaySetup) => FreewaySetup,
  inProject: (module: FreewayModule) => FreewayModule = (module) => module,
): Promise<boolean> {
  const defaultKey = providerKeyFor(base);
  if (defaultKey === undefined || !mayMeetUnmarked(base)) return true;
  // It asks for the status, too: the vault can be locked without the app having heard of it.
  if (!(await openVault({ ifThereIsOne: true }))) return false;
  if (!mayMeetUnmarked(base)) return true;
  const { now: everywhere, rejectedKeys } = await freewayNow(base);
  const now = { ...everywhere, modules: everywhere.modules.map(inProject) };
  const nextKey = (): string | undefined => {
    const then = change(now);
    // Somebody who chooses an instance that is off is asked right away: it can be on in
    // a project.
    const alsoIfOff = now.isDisabled || then.chosenId !== now.chosenId;
    const next = freewayKeyThen(base, defaultKey, then, rejectedKeys, { alsoIfOff });
    return next === freewayKeyThen(base, defaultKey, now, rejectedKeys) ? undefined : next;
  };
  // Once one is marked as billed, Freeway would go on to the one after it.
  for (let next = nextKey(); next !== undefined && isUnmarked(next); next = nextKey()) {
    const asking = { wantedFor: 'freeway', modules: now.modules } as const;
    if (!(await markFirst(next, asking))) return false;
  }
  // Locked again meanwhile, it looks as if there were no keys.
  return areKeysKnownNow() || markFirstForFreeway(base, change, inProject);
}
