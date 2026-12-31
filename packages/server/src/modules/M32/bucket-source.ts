/**
 * Assembles live BucketViews by joining the bundled free-tier snapshot against
 * the quota ledger and the module registry's credential/enable state, plus the
 * write-discipline helpers that keep the ledger current (dispatch recording,
 * cooldown, gate-outcome stats). Nothing else in M32 reads storage directly —
 * this is the one seam between the pure decision core and persistence.
 */
import type { FreeTierModel, FreeTierProvider, FreewayWindowKind } from '@zercade-dev/narn-shared';
import {
  buildModuleInstanceId,
  DEFAULT_INSTANCE_SLUG,
  freeTierModel,
  freeTierProvider,
  freewayMayUse,
  getFreeTierSnapshot,
  hasSharedPool,
  nextReset,
  parseModuleInstanceId,
  toErrorMessage,
  windowStart,
} from '@zercade-dev/narn-shared';
import type {
  FreewayBucketState,
  FreewayLedgerStore,
  FreewayCooldownReason,
  FreewayWindowRef,
  FreewayWindowUsage,
} from '../../storage/types.js';
import { getFreewayLedgerStore, getGlobalConfigStore } from '../../storage/registry.js';
import { isCloudMode } from '../../identity/registry.js';
import {
  findModuleKey,
  moduleRegistry,
  neededModuleKey,
  type ModuleMetadata,
} from '../M6-module-registry.js';
import { credentialStore } from '../M16-credential-store.js';
import { withoutReplacedProviders } from '../unchosen-module.js';
import { logger } from '../M15-console-logger.js';
import { COPILOT_MODULE_ID } from '../../utils/copilot-config.js';
import { KeyedAsyncLock } from '../../utils/keyed-lock.js';
import type { RateGovernor } from '../M9/rate-governor.js';
import {
  FREEWAY_BAD_CREDENTIALS_REASON,
  type BucketView,
  type FreewayLeftOutReason,
  type FreewayModuleStatus,
  type FreewayPick,
} from './types.js';
import { decayStats, recordGatePass, recordJudgeScore, recordSpeed } from './stats.js';

const FLAP_WINDOW_MS = 5 * 60_000;
/** Cooldowns for strikes 1, 2, … of a passing fault; past the end, the day reset. */
const TRANSIENT_LADDER_MS: readonly number[] = [5, 15, 60, 240].map((minutes) => minutes * 60_000);

/**
 * Upper bound on how long a shared-pool cooldown may sideline the buckets that
 * were NOT struck. Their exhaustion is inferred from a sibling's 429, never
 * observed, so the blast radius stays bounded: if the pool really is drained
 * for the day, each sibling re-cools itself on its own next 429, at a cost of
 * at most one request; if the limit was minute-scale or model-specific, the
 * siblings are back within the minute instead of parked until the daily reset.
 */
export const POOL_SIBLING_COOLDOWN_CAP_MS = 70_000;

/**
 * Cooldown for an untimed 429 on a bucket whose only day-scale window is
 * `monthly_chars` (DeepL). Falling back to that window's next reset is right
 * for an `rpd` bucket — back tomorrow — but here it is the first of NEXT
 * MONTH, so one transient burst would sideline the provider for weeks and
 * nothing clears a cooldown early. A used-up allowance arrives as a different
 * signal (DeepL reports it as an auth-shaped quota error, never a 429), so the
 * bounded window costs at most one wasted request per interval.
 */
export const MONTHLY_CHARS_COOLDOWN_MS = 15 * 60_000;

export function freewayBucketKey(moduleId: string, modelId: string): string {
  return `${moduleId}::${modelId}`;
}

/**
 * Ledger key holding a candidate module's bad-credential mark. A credential is
 * a fact about a module id, not about one bucket: marking the shared
 * `<base>::<model>` bucket key would disable every sibling instance that could
 * still serve it. `credential::` is a reserved namespace — a bucket key is
 * `<moduleId>::<modelId>` and no module id is the literal `credential`.
 */
export function freewayCredentialKey(moduleId: string): string {
  return `credential::${moduleId}`;
}

/**
 * Recovers the snapshot's base module id from a bucket key — the inverse of
 * the `moduleId` half of {@link freewayBucketKey}. `bucketKey` always keys on
 * the base id even when a bucket's `dispatchModuleId` is a named instance, so
 * callers that only have a bucket key in hand (not the BucketView) use this to
 * get back to the id `freewayModuleOverrides` and the snapshot lookups expect.
 */
export function freewayBucketBaseModuleId(bucketKey: string): string {
  const sep = bucketKey.indexOf('::');
  return sep === -1 ? bucketKey : bucketKey.slice(0, sep);
}

/**
 * Recovers the model id from a bucket key — the `modelId` half of
 * {@link freewayBucketKey}, i.e. the model a Freeway batch bound to that bucket
 * is dispatched with. Undefined for a key with no model half.
 */
export function freewayBucketModelId(bucketKey: string): string | undefined {
  const sep = bucketKey.indexOf('::');
  return sep === -1 ? undefined : bucketKey.slice(sep + 2) || undefined;
}

/** The module settings that held a key before there was a vault. */
const KEY_SETTINGS: readonly string[] = ['apiKey', 'githubToken'];

/**
 * Module-config values Freeway imposes on the instance serving a bucket, over
 * and above the model id — dispatch-time facts about the model, not user
 * preferences, so they are applied LAST and win over the effective
 * global/project config in BOTH directions (forcing a setting on and forcing
 * it off). Keys absent from the snapshot are absent here too, leaving the
 * user's config (and the module's own default) untouched.
 *
 * Freeway-routed jobs only: direct routing to the same module stays governed
 * by the user's configuration, which is why this is applied at the Freeway
 * dispatch sites rather than inside the shared config resolution.
 */
export function freewayModuleOverrides(moduleId: string, modelId: string): Record<string, unknown> {
  const model = freeTierModel(moduleId, modelId);
  // The engine owns retry/failover policy for a Freeway dispatch (bucket cool
  // + revalidate + single failover hop): the AI SDK's own internal retry loop
  // (default maxRetries: 2, i.e. 3 attempts) only burns free-tier quota and
  // hides the terminal error the engine's failover needs to see. Set
  // unconditionally, independent of the snapshot's per-model data.
  const overrides: Record<string, unknown> = { maxRetries: 0, indexedBatchReplies: true };
  if (model?.useStructuredOutput !== undefined) {
    // Structured-output support is upstream-dependent and measured per model: a
    // model that mis-parses under a schema constraint (or pays a quality tax for
    // it) must run without it however the workspace has the module configured.
    overrides.useStructuredOutput = model.useStructuredOutput;
  }
  // A module takes a key in its own settings over the one in the vault. Very old
  // projects can still hold one, and whether that one is billed is not known.
  for (const name of KEY_SETTINGS) overrides[name] = undefined;
  return overrides;
}

export interface BucketSourceDeps {
  ledger?: FreewayLedgerStore;
  /** What is known about a module's key and switch; default derives from the registry. */
  moduleStatus?: (moduleId: string) => FreewayModuleStatus | undefined;
  /** Only for {@link freewayVerdict}, to notice that a key was replaced. */
  keyOf?: FreewayKeyReader;
  /** Test seam: instance ids of a base module; default reads the registry. */
  instanceIdsFor?: (baseModuleId: string) => string[];
  /**
   * Base module id -> the instance somebody chose for it. Freeway then uses
   * that one and no other, see {@link resolveDispatchModuleId}. Default: the
   * workspace's saved `freewayInstanceOverrides`.
   */
  freewayInstanceOverrides?: Record<string, string>;
  /**
   * Test seam: base module ids excluded from Freeway's automatic pool
   * entirely. Default reads `WorkspaceSettings.freewayDisabledProviders` from
   * the global config store. A caller that wants every provider visible
   * regardless of this setting (the status route's permissive "all buckets"
   * pass) passes an explicit empty set rather than relying on the default.
   */
  freewayDisabledProviders?: ReadonlySet<string>;
  cloudMode?: boolean;
  /**
   * Bucket states the caller already read. With them, asking several questions
   * at once costs one `listBuckets()`, and the answers can't disagree.
   */
  bucketStates?: readonly FreewayBucketState[];
  /**
   * {@link clearFreewayCredentialMarks} only: every vault key that exists for
   * the session AFTER the credential write that triggered the clear. Used to
   * tell whether an instance candidate has a derived key of its own — the
   * caller (`routes/vault.ts`) already reads this list via
   * `credentialStore.listKeys(sid)` for its response, so it is passed in
   * rather than re-derived. Absent is treated as "no derived keys exist": an
   * instance that names no key is assumed to inherit the base credential.
   */
  existingVaultKeys?: readonly string[];
  /**
   * Test seam: the rate governor M9 seeds per-run and consults at dispatch
   * time. Default is the process-wide singleton (`rateGovernor` in
   * `../M9/rate-governor.js`); a test injects its own instance here to
   * observe or control admission.
   */
  governor?: RateGovernor;
}

/** What Freeway has to know about a module, out of the registry's metadata. */
export function freewayModuleStatusOf(meta: ModuleMetadata, enabled: boolean): FreewayModuleStatus {
  return {
    credentialed: meta.credentialStatus === 'ok',
    enabled,
    ...(meta.keySource ? { keySource: meta.keySource } : {}),
    ...(meta.vaultKey ? { vaultKey: meta.vaultKey } : {}),
    ...(meta.linkedKey !== undefined ? { namesKey: true } : {}),
    ...(meta.keyTier ? { keyTier: meta.keyTier } : {}),
    ...(meta.credentialStatus === 'vault-locked' ? { locked: true } : {}),
  };
}

/**
 * Default `moduleStatus`: the registry's view without a session, which knows no
 * key and no switch. Whoever has a session passes a `moduleStatus` of their own.
 */
function defaultModuleStatus(moduleId: string): FreewayModuleStatus | undefined {
  const meta = moduleRegistry.getMetadata(moduleId, undefined, true);
  return meta && freewayModuleStatusOf(meta, meta.enabled);
}

/** Default `instanceIdsFor`: every registered instance of a base module, tenant-scoped. */
export function defaultInstanceIdsFor(baseModuleId: string): string[] {
  return moduleRegistry
    .listInstances()
    .filter((i) => i.baseModuleId === baseModuleId)
    .map((i) => i.instanceId);
}

/**
 * Default `freewayInstanceOverrides`: the workspace's saved map, read once
 * per {@link loadFreewayPicks} call (never per-provider) via the same
 * per-tenant-cached `getSettings()` every other settings read already uses.
 */
async function defaultFreewayInstanceOverrides(): Promise<Record<string, string>> {
  const settings = await getGlobalConfigStore().getSettings();
  return settings.freewayInstanceOverrides ?? {};
}

/**
 * Default `freewayDisabledProviders`: the workspace's saved list, read once
 * per {@link loadFreewayPicks} call (never per-provider) via the same
 * per-tenant-cached `getSettings()` every other settings read already uses.
 */
async function defaultFreewayDisabledProviders(): Promise<ReadonlySet<string>> {
  const settings = await getGlobalConfigStore().getSettings();
  return new Set(settings.freewayDisabledProviders ?? []);
}

/**
 * Every module id that can carry the note that a provider rejected its key:
 * `<base>:default`, the other instances by id, and the provider itself. The
 * provider itself comes last because its switch isn't shown once it has
 * instances. Whose key may be used is for {@link resolveDispatchModuleId} to say.
 */
export function freewayCandidateIds(
  baseModuleId: string,
  instanceIds: readonly string[],
): string[] {
  const preferred = buildModuleInstanceId(baseModuleId, DEFAULT_INSTANCE_SLUG);
  const rest = instanceIds.filter((id) => id !== preferred).sort((a, b) => a.localeCompare(b));
  return [...(instanceIds.includes(preferred) ? [preferred] : []), ...rest, baseModuleId];
}

/**
 * The one rule for whose key Freeway uses at a provider, and why it leaves the
 * provider out. The runs, the check of the used quota and the panel all ask
 * here, so what the panel says is what a run does.
 *
 * Going on with a key nobody chose could cost its owner money. So a chosen
 * instance is used or nothing is, and without a choice the key of an instance
 * stays with that instance: only the provider's default one is used with a key
 * of its own, the others only while they run on the global key. If somebody picked
 * a key for the default instance and it isn't there, nothing is used while that
 * instance is on.
 *
 * The provider itself stands in for a default instance without a key, unless
 * somebody has picked one for that instance ({@link withoutReplacedProviders}).
 */
export function resolveDispatchModuleId(
  baseModuleId: string,
  instanceIds: readonly string[],
  moduleStatus: (moduleId: string) => FreewayModuleStatus | undefined,
  credentialBad: (moduleId: string) => boolean,
  chosenId?: string,
): FreewayPick {
  const provider = freeTierProvider(baseModuleId);
  const factsOf = (id: string) => {
    const status = moduleStatus(id);
    return {
      id,
      locked: status?.locked === true,
      on: status?.enabled === true,
      hasKey: status?.credentialed === true,
      namesKey: status?.namesKey === true,
      onGlobalKey: status?.keySource === 'global',
      billed: !provider || !freewayMayUse(provider, status?.keyTier),
      rejected: credentialBad(id),
    };
  };

  if (chosenId !== undefined) {
    if (!instanceIds.includes(chosenId)) return { moduleId: chosenId, leftOut: 'instance-gone' };
    const chosen = factsOf(chosenId);
    if (chosen.locked) return { leftOut: 'locked' };
    // Before the switch: turning on an instance with a billed key wouldn't bring
    // Freeway back. It would only let reviews and other runs spend money with it.
    if (chosen.hasKey && chosen.billed) return { moduleId: chosenId, leftOut: 'billed' };
    if (!chosen.on) return { moduleId: chosenId, leftOut: 'instance-off' };
    if (!chosen.hasKey) return { moduleId: chosenId, leftOut: 'instance-no-key' };
    if (chosen.rejected) return { moduleId: chosenId, leftOut: 'rejected' };
    return { moduleId: chosenId };
  }

  const defaultId = buildModuleInstanceId(baseModuleId, DEFAULT_INSTANCE_SLUG);
  const candidates = freewayCandidateIds(baseModuleId, instanceIds).map(factsOf);
  const picked = candidates.find((c) => c.id === defaultId && c.namesKey);
  const all = withoutReplacedProviders(candidates, (id) => id === picked?.id);
  if (all.some((c) => c.locked)) return { leftOut: 'locked' };
  const isOwn = (c: (typeof all)[number]): boolean =>
    c.id !== defaultId && c.id !== baseModuleId && !c.onGlobalKey;
  const withKey = all.filter((c) => c.hasKey);
  // A provider that has instances is switched on through them. Its own switch
  // is only left over from old workspaces, so nobody is told to turn it on.
  const allowed = withKey.filter(
    (c) => !isOwn(c) && (c.id !== baseModuleId || c.on || instanceIds.length === 0),
  );
  const switchedOn = allowed.filter((c) => c.on);
  const pickedMissing = picked?.hasKey === false ? picked : undefined;
  // Another instance on the default key is no way out: the key somebody picked
  // instead of that one is only missing here, and nobody said to go on without it.
  const usable = pickedMissing?.on ? undefined : switchedOn.find((c) => !c.billed && !c.rejected);
  if (usable) return { moduleId: usable.id };

  const elsewhere = withKey.filter(isOwn);
  const freeElsewhere = elsewhere.filter((c) => !c.billed);
  const reasons: [FreewayLeftOutReason, (typeof all)[number] | undefined][] = [
    // Its key is the one somebody wanted, and adding it brings the provider back.
    ['instance-no-key', pickedMissing?.on ? pickedMissing : undefined],
    // First what is switched on. Another key for an instance that is off
    // wouldn't bring the provider back.
    ['rejected', switchedOn.find((c) => c.rejected)],
    ['billed', switchedOn.find((c) => c.billed)],
    ['rejected', allowed.find((c) => c.rejected)],
    ['billed', allowed.find((c) => c.billed)],
    ['own-key-elsewhere', freeElsewhere.find((c) => c.on && !c.rejected) ?? freeElsewhere[0]],
    ['off', allowed.find((c) => !c.on)],
    ['billed', elsewhere.find((c) => c.billed)],
    ['instance-no-key', pickedMissing],
  ];
  for (const [leftOut, about] of reasons) {
    if (about) return { moduleId: about.id, leftOut };
  }
  return { leftOut: 'no-key' };
}

/** What {@link resolveDispatchModuleId} says about one provider in the list of free models. */
export interface FreewayProviderPick {
  providerKey: string;
  moduleId: string;
  /** The instance somebody chose, also if it no longer exists. */
  chosenId?: string;
  /** Switched off in the Freeway panel. Freeway then skips it, whatever `pick` says. */
  disabled: boolean;
  pick: FreewayPick;
}

/**
 * Whether a run gets to see the provider's models. With a rejected key it does,
 * out of play, so that it can say that the key is the reason.
 */
export function isFreewayProviderListed({ disabled, pick }: FreewayProviderPick): boolean {
  return !disabled && (pick.leftOut === undefined || pick.leftOut === 'rejected');
}

/** Which modules carry the note that a provider rejected their key. */
export function rejectedModulesIn(
  states: readonly FreewayBucketState[],
): (moduleId: string) => boolean {
  const noted = new Set(
    states.filter((s) => s.disabledReason !== undefined).map((s) => s.bucketKey),
  );
  return (moduleId) => noted.has(freewayCredentialKey(moduleId));
}

/** The rule for every provider, or for one, with everything read now. */
export async function loadFreewayPicks(
  deps: BucketSourceDeps = {},
  onlyModuleId?: string,
): Promise<FreewayProviderPick[]> {
  const moduleStatus = deps.moduleStatus ?? defaultModuleStatus;
  const instanceIdsFor = deps.instanceIdsFor ?? defaultInstanceIdsFor;
  const chosen = deps.freewayInstanceOverrides ?? (await defaultFreewayInstanceOverrides());
  const disabled = deps.freewayDisabledProviders ?? (await defaultFreewayDisabledProviders());
  const cloudMode = deps.cloudMode ?? isCloudMode();
  const isRejected = rejectedModulesIn(
    deps.bucketStates ?? (await (deps.ledger ?? getFreewayLedgerStore()).listBuckets()),
  );

  const picks: FreewayProviderPick[] = [];
  for (const [providerKey, { moduleId }] of Object.entries(getFreeTierSnapshot().providers)) {
    if (cloudMode && moduleId === COPILOT_MODULE_ID) continue;
    if (onlyModuleId !== undefined && moduleId !== onlyModuleId) continue;
    const chosenId = chosen[moduleId];
    picks.push({
      providerKey,
      moduleId,
      ...(chosenId !== undefined ? { chosenId } : {}),
      disabled: disabled.has(moduleId),
      pick: resolveDispatchModuleId(
        moduleId,
        instanceIdsFor(moduleId),
        moduleStatus,
        isRejected,
        chosenId,
      ),
    });
  }
  return picks;
}

/**
 * Why a run can't go on at a provider: what the rule says about it, or that it
 * is switched off in the Freeway panel, or no longer in the list of free models.
 */
export type FreewayNoInstanceReason = FreewayLeftOutReason | 'disabled' | 'provider-gone';

/**
 * The instance that Freeway uses at the provider of this bucket right now, or
 * why it leaves the provider out.
 */
export async function freewayInstanceNow(
  bucketKey: string,
  deps: BucketSourceDeps,
): Promise<{ moduleId: string } | { leftOut: FreewayNoInstanceReason }> {
  const [provider] = await loadFreewayPicks(deps, freewayBucketBaseModuleId(bucketKey));
  if (!provider) return { leftOut: 'provider-gone' };
  if (provider.disabled) return { leftOut: 'disabled' };
  const { moduleId, leftOut } = provider.pick;
  return leftOut === undefined && moduleId !== undefined
    ? { moduleId }
    : { leftOut: leftOut ?? 'no-key' };
}

/**
 * What is wrong with this very instance, whichever one Freeway uses at the
 * provider. Nothing if it could be used once somebody chooses it.
 */
export async function ownLeftOutReason(
  bucketKey: string,
  moduleId: string,
  deps: BucketSourceDeps,
): Promise<FreewayLeftOutReason | undefined> {
  const baseModuleId = freewayBucketBaseModuleId(bucketKey);
  const instanceIdsFor = deps.instanceIdsFor ?? defaultInstanceIdsFor;
  const [provider] = await loadFreewayPicks(
    {
      ...deps,
      freewayInstanceOverrides: { [baseModuleId]: moduleId },
      // Without instances the provider itself is what a run goes through.
      instanceIdsFor: (id) => [...instanceIdsFor(id), id],
    },
    baseModuleId,
  );
  return provider?.pick.leftOut;
}

/**
 * How long a look at the instance holds, as long as nothing was sent since. Any
 * longer counts as a wait, and the look is made again before the request.
 */
export const FREEWAY_LOOK_HOLDS_MS = 1_000;

/** The key a module runs on right now, or nothing while the vault is locked. */
export type FreewayKeyReader = (moduleId: string | null | undefined) => string | undefined;

/** `vaultKeyOf` says what the key of a module is called in the vault. */
export function freewayKeyReader(
  vaultKeyOf: (moduleId: string) => string | undefined,
  sessionId: string | undefined,
): FreewayKeyReader {
  return (moduleId) => {
    const vaultKey = moduleId ? vaultKeyOf(moduleId) : undefined;
    return vaultKey === undefined ? undefined : credentialStore.getOptional(vaultKey, sessionId);
  };
}

/** Compared in memory only. Without both keys there is nothing to compare. */
export const isKeyReplaced = (held: string | undefined, now: string | undefined): boolean =>
  held !== undefined && now !== undefined && held !== now;

/** What a look at the instance says, see {@link freewayVerdict}. */
export type FreewayVerdict =
  | { kind: 'send' }
  /** Takes no key back. What has begun decides for itself whether it goes on. */
  | { kind: 'locked' }
  | { kind: 'key-replaced' }
  | { kind: 'other-instance'; moduleId: string }
  | { kind: 'left-out'; reason: Exclude<FreewayNoInstanceReason, 'locked'> };

/**
 * Whether `sender` may send the next request on this bucket, and why not. Every
 * look of a run comes here. A module reads its key when a call begins and keeps
 * it until the call ends, so during a call `sender` has the key it began with.
 */
export async function freewayVerdict(
  bucketKey: string,
  sender: { moduleId: string | null | undefined; key?: string },
  deps: BucketSourceDeps,
  keyOf: FreewayKeyReader,
): Promise<FreewayVerdict> {
  const instance = await freewayInstanceNow(bucketKey, deps);
  if ('leftOut' in instance) {
    return instance.leftOut === 'locked'
      ? { kind: 'locked' }
      : { kind: 'left-out', reason: instance.leftOut };
  }
  const { moduleId } = instance;
  if (moduleId !== sender.moduleId) return { kind: 'other-instance', moduleId };
  return isKeyReplaced(sender.key, keyOf(moduleId)) ? { kind: 'key-replaced' } : { kind: 'send' };
}

/**
 * Base module id → its first declared manifest env var, read from the static
 * module index — imported LAZILY, inside the one function that needs it.
 *
 * `module-index.js` imports all ten module packages (each re-exporting its
 * `manifest.json`), so a static edge from this file would graft the entire
 * module registry onto every importer of bucket-source — M9, M25, M26,
 * M9/module-selection, routes/freeway, routes/vault — and through them onto
 * most of the server. So the import is paid only when called. The registry
 * (`moduleRegistry.getMetadata`) is NOT an alternative source here: it is
 * populated by `loadStatic` at boot, and this must also resolve manifest env
 * vars in contexts that never boot the registry.
 *
 * Exported (not just used internally) so a caller that needs the same
 * base-id -> env-var mapping (`routes/vault.ts`) gets it without re-deriving
 * it. The dynamic `import('../module-index.js')` inside stays lazy either way:
 * it only runs when this function is actually called, so exporting it adds no
 * static edge onto the module registry.
 */
export async function loadEnvVarLookup(): Promise<(baseModuleId: string) => string | undefined> {
  const { STATIC_MODULES } = await import('../module-index.js');
  const byBaseId = new Map(
    STATIC_MODULES.map((e) => [e.manifest.id, e.manifest.requiredEnvVars?.[0]] as const),
  );
  return (baseModuleId) => byBaseId.get(baseModuleId);
}

/**
 * Forgets that a key was rejected once it was saved again or removed, or Freeway
 * would never try the new one. A module's note goes if that happened to the key
 * it runs on now, and that of an instance which names no key also if it happened
 * to the one with its own ID. So the note of an instance with another key stays
 * when only the global one is saved.
 */
export async function clearFreewayCredentialMarks(
  updatedVaultKeys: readonly string[],
  deps: BucketSourceDeps = {},
): Promise<void> {
  const updated = new Set(updatedVaultKeys);
  if (updated.size === 0) return;
  const ledger = deps.ledger ?? getFreewayLedgerStore();
  const snapshot = getFreeTierSnapshot();
  const instanceIdsFor = deps.instanceIdsFor ?? defaultInstanceIdsFor;
  const existing = new Set(deps.existingVaultKeys ?? []);
  const lookup = (key: string): string | undefined => (existing.has(key) ? key : undefined);
  const envVarFor = await loadEnvVarLookup();

  const cleared = new Set<string>();
  for (const provider of Object.values(snapshot.providers)) {
    const envVar = envVarFor(provider.moduleId);
    if (envVar === undefined) continue;
    for (const candidateId of freewayCandidateIds(
      provider.moduleId,
      instanceIdsFor(provider.moduleId),
    )) {
      const own = moduleRegistry.instanceKeyOf(candidateId, envVar);
      // With no key left it ran on the one that is missing until that was removed.
      const runsOn = findModuleKey(envVar, own, lookup)?.vaultKey ?? neededModuleKey(envVar, own);
      const changed = updated.has(runsOn) || (own !== undefined && updated.has(own.vaultKey));
      if (!changed || cleared.has(candidateId)) continue;
      cleared.add(candidateId);
      await ledger.setDisabled(freewayCredentialKey(candidateId), null);
    }
  }
}

/** The key the pick runs on, or none if the provider is left out. */
export function freewayProbeCredential(
  pick: FreewayPick,
  envVar: string,
  lookup: (vaultKey: string) => string | undefined,
): string | undefined {
  if (pick.leftOut !== undefined || pick.moduleId === undefined) return undefined;
  return findModuleKey(envVar, moduleRegistry.instanceKeyOf(pick.moduleId, envVar), lookup)?.value;
}

/**
 * Every module of the provider that runs on the same key as `moduleId`. Without
 * an open vault, or if the key is missing, nobody knows which key it is, so then
 * it's only itself.
 *
 * This is for writing and clearing notes, not for reading them. A note belongs
 * to the account, but every device has a vault of its own: a note about the own
 * key of one instance must not shut out the global key on a device where that
 * instance has no key of its own.
 */
export function modulesOnSameKey(moduleId: string, deps: BucketSourceDeps = {}): string[] {
  const moduleStatus = deps.moduleStatus ?? defaultModuleStatus;
  const vaultKey = moduleStatus(moduleId)?.vaultKey;
  if (vaultKey === undefined) return [moduleId];
  const instanceIdsFor = deps.instanceIdsFor ?? defaultInstanceIdsFor;
  const baseModuleId = parseModuleInstanceId(moduleId)?.baseModuleId ?? moduleId;
  const all = freewayCandidateIds(baseModuleId, instanceIdsFor(baseModuleId));
  return [
    moduleId,
    ...all.filter((id) => id !== moduleId && moduleStatus(id)?.vaultKey === vaultKey),
  ];
}

/**
 * Notes that a provider rejected the key of `moduleId`, for every module that
 * runs on it: the next one would only send the same key again. The note belongs
 * to the modules and not to a bucket, so an instance with another key keeps
 * working. It goes when that key is saved again ({@link clearFreewayCredentialMarks}).
 * Never throws: a note that can't be written must not fail a run.
 */
export async function markFreewayCredentialBad(
  moduleId: string,
  deps: BucketSourceDeps = {},
): Promise<void> {
  try {
    const ledger = deps.ledger ?? getFreewayLedgerStore();
    for (const id of modulesOnSameKey(moduleId, deps)) {
      await ledger.setDisabled(freewayCredentialKey(id), FREEWAY_BAD_CREDENTIALS_REASON);
    }
    logger.warn('translation:freeway-credential-disabled', { moduleId });
  } catch (err) {
    logger.warn('translation:freeway-ledger-write-failed', {
      moduleId,
      error: toErrorMessage(err),
    });
  }
}

/** The window that governs day-scale headroom for one snapshot model. */
interface DayWindow {
  kind: FreewayWindowKind;
  limit: number;
}

/**
 * `rpd` governs when present; char-only providers (no `rpd`) are governed by
 * `monthly_chars` instead. `rpm`/`tpm` never govern here — day-scale stock is
 * a separate concern from minute pacing, resolved by {@link resolveMinuteWindows}.
 * Undefined when a model has neither.
 */
function resolveDayWindow(model: FreeTierModel): DayWindow | undefined {
  const rpd = model.limits.find((l) => l.window === 'rpd');
  if (rpd) return { kind: 'rpd', limit: rpd.limit };
  const monthly = model.limits.find((l) => l.window === 'monthly_chars');
  if (monthly) return { kind: 'monthly_chars', limit: monthly.limit };
  return undefined;
}

/** The per-minute ceilings governing one snapshot model, when declared. */
interface MinuteWindow {
  rpm?: number;
  tpm?: number;
}

/**
 * The declared rpm/tpm ceilings for one snapshot model — the minute-scale
 * sibling of {@link resolveDayWindow}. Unlike the day window, rpm and tpm are
 * independent pacing constraints rather than alternatives: a model may
 * declare both (neither field wins over the other), either one, or neither.
 */
function resolveMinuteWindows(model: FreeTierModel): MinuteWindow {
  return {
    rpm: model.limits.find((l) => l.window === 'rpm')?.limit,
    tpm: model.limits.find((l) => l.window === 'tpm')?.limit,
  };
}

interface ResolvedSnapshotBucket {
  provider: FreeTierProvider;
  model: FreeTierModel;
  dayWindow: DayWindow;
}

/** Reverses a `moduleId::modelId` bucket key back to its snapshot entry. */
function resolveSnapshotBucket(bucketKey: string): ResolvedSnapshotBucket | undefined {
  const sep = bucketKey.indexOf('::');
  if (sep === -1) return undefined;
  const moduleId = freewayBucketBaseModuleId(bucketKey);
  const modelId = bucketKey.slice(sep + 2);
  const provider = freeTierProvider(moduleId);
  if (!provider) return undefined;
  const model = provider.models.find((m) => m.id === modelId);
  if (!model) return undefined;
  const dayWindow = resolveDayWindow(model);
  if (!dayWindow) return undefined;
  return { provider, model, dayWindow };
}

/**
 * Snapshot rpm/rpd for one bucket key — the scale context M9's 429
 * classifier uses to read a provider's "limit: N" when the quota id names
 * no window (see rateLimitCooldownMs).
 */
export function bucketRateLimits(bucketKey: string): { rpm?: number; rpd?: number } | undefined {
  const resolved = resolveSnapshotBucket(bucketKey);
  if (!resolved) return undefined;
  return {
    rpm: resolved.model.limits.find((l) => l.window === 'rpm')?.limit,
    rpd: resolved.model.limits.find((l) => l.window === 'rpd')?.limit,
  };
}

/**
 * Whether any per-minute ceiling governs this bucket — its model's own rpm or
 * tpm, or a shared per-minute pool its provider declares. Composed from the
 * same two helpers {@link loadBucketViews} composes when it decides whether a
 * bucket has a `minuteResetAt` at all, so "has a minute window" cannot come to
 * mean two different things in two places.
 *
 * Snapshot-only, so a caller can ask whether a minute question is even askable
 * before paying for the live sweep {@link loadBucketViews} costs — which
 * matters for the pre-dispatch gate in `M9/run-engine.ts`, asked once per
 * batch and unable to act at all for a model with no minute window.
 */
export function bucketHasMinuteWindow(bucketKey: string): boolean {
  const resolved = resolveSnapshotBucket(bucketKey);
  if (!resolved) return false;
  const { rpm, tpm } = resolveMinuteWindows(resolved.model);
  return (
    rpm !== undefined || tpm !== undefined || sharedMinutePoolLimit(resolved.provider) !== undefined
  );
}

/** One model's day-scale and minute-scale windows, plus the usage already read for both. */
interface ModelUsage {
  model: FreeTierModel;
  dayWindow: DayWindow;
  bucketKey: string;
  usage: FreewayWindowUsage;
  minuteWindow: MinuteWindow;
  /** This minute's rpm cell, read only when the model declares rpm. */
  rpmUsage?: FreewayWindowUsage;
  /** This minute's tpm cell, read only when the model declares tpm. */
  tpmUsage?: FreewayWindowUsage;
}

/**
 * Day headroom of a provider's account-wide pool — its shared `rpd` limit minus
 * the requests every RPD-GOVERNED model spent in that window (OpenRouter counts
 * all `:free` models against one allowance). Pure: it folds the per-model usage
 * the caller has already read, so a pooled provider's cells are queried once,
 * not once for the pool sum and again for each model's own headroom. Undefined
 * for providers without a shared day budget, whose models are limited
 * individually only.
 */
function sharedPoolRemaining(
  provider: FreeTierProvider,
  models: readonly ModelUsage[],
): number | undefined {
  if (!hasSharedPool(provider)) return undefined;
  const sharedRpd = provider.sharedLimits?.find((l) => l.window === 'rpd')?.limit;
  if (sharedRpd === undefined) return undefined;
  let spent = 0;
  for (const entry of models) {
    // A char-governed model in a pooled provider has no rpd cell to fold in.
    if (entry.dayWindow.kind !== 'rpd') continue;
    spent += entry.usage.requests;
  }
  return Math.max(0, sharedRpd - spent);
}

/**
 * This provider's shared per-MINUTE request ceiling, when declared — the
 * single predicate both `recordDispatch` and `sharedPoolMinuteRemaining`
 * consult for "does a pool rpm apply to this bucket", so the write and read
 * paths can never drift into two subtly different notions of pooled. Unlike
 * `hasSharedPool` (rpd-only, gates a DAY-scale allowance), this is
 * minute-scale and independent of it: a provider can have a shared rpm
 * without a shared rpd, or vice versa.
 */
function sharedMinutePoolLimit(provider: FreeTierProvider): number | undefined {
  return provider.sharedLimits?.find((limit) => limit.window === 'rpm')?.limit;
}

/**
 * Minute headroom of a provider's account-wide pool — its shared `rpm` limit
 * minus the requests every bucket spent THIS MINUTE against it. Folds the
 * per-model minute usage the caller already read (`entry.rpmUsage`) wherever
 * present — no extra ledger call for those. But a bucket whose model declares
 * no rpm/tpm of its own is never queried in that main pass, even though the
 * pool still applies to it (`recordDispatch` writes its rpm cell exactly
 * when {@link sharedMinutePoolLimit} is defined — the same predicate this
 * function gates on) — so for those, this reads the cell directly rather
 * than silently dropping their spend from the pool sum. Undefined when the
 * provider declares no shared rpm.
 */
async function sharedPoolMinuteRemaining(
  provider: FreeTierProvider,
  models: readonly ModelUsage[],
  ledger: FreewayLedgerStore,
  minuteStart: number,
): Promise<number | undefined> {
  const sharedRpm = sharedMinutePoolLimit(provider);
  if (sharedRpm === undefined) return undefined;
  let spent = 0;
  for (const entry of models) {
    if (entry.rpmUsage !== undefined) {
      spent += entry.rpmUsage.requests;
      continue;
    }
    const [usage] = await ledger.usage(entry.bucketKey, [{ kind: 'rpm', start: minuteStart }]);
    spent += usage.requests;
  }
  return Math.max(0, sharedRpm - spent);
}

/** Narrowing options for {@link loadBucketViews}. */
export interface LoadBucketViewsOptions {
  /**
   * Assemble the view for THIS bucket only, instead of every snapshot bucket.
   *
   * Purely a read-volume narrowing — the one view it returns is built from
   * exactly the same live cells, read at the same instant, as the full sweep
   * would have built it from, so a caller gains no staleness by asking for
   * less. What it saves is the per-model `ledger.usage()` round trip for every
   * bucket it was never going to look at: the pre-dispatch minute gate asks
   * about ONE bucket once per batch, and the unscoped sweep charged it ~14
   * serial reads (one per snapshot model) to answer.
   *
   * Sibling models of the SAME provider are still read when that provider
   * declares an account-wide pool (`sharedLimits`), because the pool figures
   * are sums over its models and a partial sum would read high — i.e. would
   * let the gate dispatch into a pool minute that is already spent.
   */
  onlyBucketKey?: string;
}

/**
 * Assemble live BucketViews for every snapshot bucket usable RIGHT NOW-ish, or
 * for just one of them (see {@link LoadBucketViewsOptions.onlyBucketKey}).
 */
export async function loadBucketViews(
  now: number,
  deps?: BucketSourceDeps,
  options?: LoadBucketViewsOptions,
): Promise<BucketView[]> {
  const onlyBucketKey = options?.onlyBucketKey;
  const onlyModuleId =
    onlyBucketKey === undefined ? undefined : freewayBucketBaseModuleId(onlyBucketKey);
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  const snapshot = getFreeTierSnapshot();
  const states = deps?.bucketStates ?? (await ledger.listBuckets());
  const stateByKey = new Map(states.map((s) => [s.bucketKey, s]));

  const views: BucketView[] = [];
  // A narrowed sweep asks only about the provider that owns the bucket; every
  // other provider's models would be read for nothing.
  for (const picked of await loadFreewayPicks({ ...deps, bucketStates: states }, onlyModuleId)) {
    const { providerKey, pick } = picked;
    const dispatchModuleId = pick.moduleId;
    if (!isFreewayProviderListed(picked) || dispatchModuleId === undefined) continue;
    const provider = snapshot.providers[providerKey]!;
    // Whether this provider's siblings still have to be read: both pool
    // figures below are sums across its models, so a narrowed sweep may only
    // skip siblings when neither sum exists.
    const pooled = hasSharedPool(provider) || sharedMinutePoolLimit(provider) !== undefined;

    // ONE usage read per model, covering the day cell AND whichever minute
    // cells (rpm/tpm) that model declares in the same round trip — shared by
    // that model's own headroom and (for models that declare rpm) the
    // provider's pool sum. A model with no rpm of its own but under a
    // shared-rpm provider is still spent against by recordDispatch, so
    // sharedPoolMinuteRemaining reads that cell separately below — the one
    // deliberate exception to "no second ledger call per model" here.
    const models: ModelUsage[] = [];
    for (const model of provider.models) {
      const dayWindow = resolveDayWindow(model);
      if (!dayWindow) continue;
      const bucketKey = freewayBucketKey(provider.moduleId, model.id);
      if (onlyBucketKey !== undefined && bucketKey !== onlyBucketKey && !pooled) continue;
      const minuteWindow = resolveMinuteWindows(model);
      // rpm/tpm float to the same zone-independent minute regardless of the
      // provider's day-scale reset zone (windowStart ignores the zone
      // argument for these two kinds) — passed through only because the
      // shared signature takes one.
      const minuteStart = windowStart('rpm', now, provider.resetTimeZone);
      const windows: FreewayWindowRef[] = [
        { kind: dayWindow.kind, start: windowStart(dayWindow.kind, now, provider.resetTimeZone) },
      ];
      if (minuteWindow.rpm !== undefined) windows.push({ kind: 'rpm', start: minuteStart });
      if (minuteWindow.tpm !== undefined) windows.push({ kind: 'tpm', start: minuteStart });
      const usageResults = await ledger.usage(bucketKey, windows);
      const usageByKind = new Map(usageResults.map((u) => [u.kind, u] as const));
      const usage = usageByKind.get(dayWindow.kind)!;
      models.push({
        model,
        dayWindow,
        bucketKey,
        usage,
        minuteWindow,
        rpmUsage: usageByKind.get('rpm'),
        tpmUsage: usageByKind.get('tpm'),
      });
    }
    const poolRemainingRequests = sharedPoolRemaining(provider, models);
    const poolRemainingMinuteRequests = await sharedPoolMinuteRemaining(
      provider,
      models,
      ledger,
      windowStart('rpm', now, provider.resetTimeZone),
    );
    const poolRpm = sharedMinutePoolLimit(provider);

    for (const { model, dayWindow, bucketKey, usage, minuteWindow, rpmUsage, tpmUsage } of models) {
      // A pooled provider's siblings were read for their contribution to the
      // pool sums above, not to be returned: a narrowed sweep hands back the
      // one bucket it was asked for and nothing else.
      if (onlyBucketKey !== undefined && bucketKey !== onlyBucketKey) continue;
      const remainingRequests =
        dayWindow.kind === 'monthly_chars'
          ? Number.MAX_SAFE_INTEGER
          : Math.max(0, dayWindow.limit - usage.requests);
      const remainingChars =
        dayWindow.kind === 'monthly_chars' ? Math.max(0, dayWindow.limit - usage.chars) : undefined;
      const remainingMinuteRequests =
        minuteWindow.rpm === undefined
          ? undefined
          : Math.max(0, minuteWindow.rpm - (rpmUsage?.requests ?? 0));
      const remainingMinuteTokens =
        minuteWindow.tpm === undefined
          ? undefined
          : Math.max(
              0,
              minuteWindow.tpm - ((tpmUsage?.inputTokens ?? 0) + (tpmUsage?.outputTokens ?? 0)),
            );
      // A bucket can be capped by a shared rpm pool even when its OWN model
      // declares no rpm/tpm (an rpm-less model of an rpm-pooled provider), so
      // the reset time must follow whichever of "this model's own minute
      // window" or "a pool minute figure applies to it" is true — not just
      // the model's own declaration, or a drained pool would leave the
      // bucket ineligible with nowhere to resume to.
      const minuteResetAt =
        minuteWindow.rpm !== undefined ||
        minuteWindow.tpm !== undefined ||
        poolRemainingMinuteRequests !== undefined
          ? nextReset('rpm', now, provider.resetTimeZone)
          : undefined;
      const state = stateByKey.get(bucketKey);
      views.push({
        bucketKey,
        moduleId: provider.moduleId,
        dispatchModuleId,
        providerKey,
        modelId: model.id,
        qualityTier: model.qualityTier,
        maxBatch: model.maxBatch,
        charBudget: model.charBudget,
        batchCeiling: model.batchCeiling,
        weakLanguages: model.weakLanguages,
        langScores: model.langScores,
        speedMsPerString: model.speedMsPerString,
        langPassPriors: model.langPassPriors,
        blockedLanguages: model.blockedLanguages,
        mixedBatch: provider.supportsMixedBatch,
        remainingRequests,
        remainingChars,
        poolKey: poolRemainingRequests === undefined ? undefined : providerKey,
        poolRemainingRequests,
        remainingMinuteRequests,
        remainingMinuteTokens,
        minuteResetAt,
        poolRemainingMinuteRequests,
        rpm: minuteWindow.rpm,
        tpm: minuteWindow.tpm,
        poolRpm,
        nextResetAt: nextReset(dayWindow.kind, now, provider.resetTimeZone),
        dayInputTokens: usage.inputTokens,
        dayOutputTokens: usage.outputTokens,
        cooldownUntil: state?.cooldownUntil,
        cooldownReason: state?.cooldownReason,
        // Bucket-keyed disable rows written by pre-upgrade code are
        // deliberately no longer read here — a credential mark lives under
        // `freewayCredentialKey`, keyed on the module that actually failed,
        // not the shared bucket.
        disabledReason: pick.leftOut === 'rejected' ? FREEWAY_BAD_CREDENTIALS_REASON : undefined,
        // Aged to `now` for every consumer at once: this is the sole producer
        // of a BucketView, so scoring never needs a clock of its own. Read-only
        // — `t` is the age of the evidence, and reading does not refresh it.
        stats: decayStats(state?.stats ?? {}, now),
      });
    }
  }
  return views;
}

/**
 * Record one dispatch attempt (requests=1 + token/char tallies) against a
 * bucket's day-scale window, plus whichever minute-scale windows (rpm/tpm)
 * apply. One `recordAttempt` call carries the SAME delta to every listed
 * cell — the day cell, and (when applicable) the current minute's rpm and/or
 * tpm cell — so token tallies land in the tpm cell the same way
 * {@link loadBucketViews} sums them back out (`inputTokens + outputTokens`)
 * when computing minute headroom. The rpm cell is written whenever the model
 * declares its own rpm OR its provider's {@link sharedMinutePoolLimit}
 * applies — a bucket capped by a shared per-minute pool spends that pool on
 * every dispatch even when the model itself has no rpm of its own, and this
 * must write exactly the cell `sharedPoolMinuteRemaining` folds back, or the
 * spend is invisible to `hasMinuteHeadroom`. The tpm cell is written only
 * when the model declares its own tpm — there is no shared tpm pool concept.
 * A model with neither its own window nor an applicable pool gets no minute
 * cell at all: writing one nobody will ever read is pure row growth on a
 * table with no pruning below the day scale.
 */
export async function recordDispatch(
  bucketKey: string,
  now: number,
  usage: { inputTokens?: number; outputTokens?: number; chars?: number },
  deps?: BucketSourceDeps,
  /**
   * Provider calls this dispatch actually made. Defaults to 1 — the old
   * assumption — so every caller that cannot count stays exactly as it was.
   * One dispatch is NOT one call whenever the provider layer splits a failing
   * batch, and a ledger that assumes otherwise reads low against the quota the
   * provider is enforcing.
   */
  requests = 1,
): Promise<void> {
  const resolved = resolveSnapshotBucket(bucketKey);
  if (!resolved) return;
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  const { provider, model, dayWindow } = resolved;
  const windows: FreewayWindowRef[] = [
    { kind: dayWindow.kind, start: windowStart(dayWindow.kind, now, provider.resetTimeZone) },
  ];
  const minuteWindow = resolveMinuteWindows(model);
  const poolRpm = sharedMinutePoolLimit(provider);
  if (minuteWindow.rpm !== undefined || minuteWindow.tpm !== undefined || poolRpm !== undefined) {
    // Same zone-independent floor loadBucketViews reads back from — rpm/tpm
    // ignore the zone argument, passed through only because the shared
    // windowStart signature takes one.
    const minuteStart = windowStart('rpm', now, provider.resetTimeZone);
    if (minuteWindow.rpm !== undefined || poolRpm !== undefined) {
      windows.push({ kind: 'rpm', start: minuteStart });
    }
    if (minuteWindow.tpm !== undefined) windows.push({ kind: 'tpm', start: minuteStart });
  }
  await ledger.recordAttempt(bucketKey, windows, {
    // Floor of 1: a dispatch that somehow counted zero must still cost what it
    // costs today — this can only ever correct the ledger upward, never
    // downward. Zero is not rare and not a bug: a whole CLASS of modules
    // dispatches through its provider's OWN SDK rather than the AI SDK's
    // guarded fetch (Copilot and DeepL today), so the counting seam never sees
    // their requests at all. They spend exactly one request per dispatch, which
    // is what this floor records for them.
    requests: Math.max(1, Math.round(requests)),
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    chars: usage.chars,
  });
}

/**
 * 429/quota error: cooldown until retryAfterMs (when given), else the bucket's
 * next day-scale reset — or {@link MONTHLY_CHARS_COOLDOWN_MS} when that reset
 * is a month away. A re-strike within FLAP_WINDOW_MS counts against the
 * escalation ladder — but only on the escalating path (`escalateOnFlap`), the
 * one that also consumes the counter.
 *
 * `scope: 'pool'` widens the cooldown to every bucket of a provider whose quota
 * is account-wide (`sharedLimits`): a 429 there is a statement about the shared
 * allowance, so rerouting to a sibling model would only spend another request
 * against the same exhausted pool. The struck bucket keeps the full `until`;
 * siblings get a capped, never-shortening cool (see
 * {@link POOL_SIBLING_COOLDOWN_CAP_MS}). Flap detection stays a property of the
 * bucket that was actually struck. On a provider WITHOUT a shared pool the scope
 * is inert — a model-specific 429 must never sideline unrelated siblings.
 *
 * `opts.reason` records why the bucket is cooling, for runs planned during the
 * cooldown. `opts.transient` marks a passing fault (a 5xx, "high demand"): it
 * starts from the caller's short base and climbs {@link TRANSIENT_LADDER_MS}, one
 * more attempt per outage than the generic ladder, and a sibling batch's late
 * failure can't cut short a longer cooldown already in force. `opts.minCooldownMs`
 * is a delay the provider asked for, so a rung never retries sooner than that.
 */
export async function coolBucket(
  bucketKey: string,
  now: number,
  retryAfterMs: number | undefined,
  deps?: BucketSourceDeps,
  scope: 'bucket' | 'pool' = 'bucket',
  opts?: {
    escalateOnFlap?: boolean;
    transient?: boolean;
    reason?: FreewayCooldownReason;
    minCooldownMs?: number;
  },
): Promise<void> {
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  const states = await ledger.listBuckets();
  const existing = states.find((s) => s.bucketKey === bucketKey);
  const flap =
    existing?.cooldownUntil !== undefined &&
    existing.cooldownUntil <= now &&
    now - existing.cooldownUntil < FLAP_WINDOW_MS;
  const resolved = resolveSnapshotBucket(bucketKey);
  const dayReset = resolved
    ? nextReset(resolved.dayWindow.kind, now, resolved.provider.resetTimeZone)
    : undefined;
  let until: number;
  if (retryAfterMs !== undefined) {
    until = now + retryAfterMs;
  } else if (resolved?.dayWindow.kind === 'monthly_chars' && dayReset !== undefined) {
    until = Math.min(now + MONTHLY_CHARS_COOLDOWN_MS, dayReset);
  } else {
    until = dayReset ?? now;
  }
  if (opts?.escalateOnFlap && retryAfterMs !== undefined) {
    // A bucket that keeps flapping (re-struck within FLAP_WINDOW_MS of each
    // cooldown expiring) is having a sustained outage, not a blip: escalate
    // repeat strikes toward the day reset instead of re-parking the run
    // every base interval forever. Strikes count the persisted flap history
    // plus this strike; a successful dispatch resets the counter
    // (resetBucketFlap).
    const strikes = (existing?.flapCount ?? 0) + (flap ? 1 : 0);
    const ladderMs = opts.transient
      ? (TRANSIENT_LADDER_MS[strikes - 1] ?? (strikes <= 0 ? undefined : null))
      : strikes <= 1
        ? undefined
        : strikes === 2
          ? 60 * 60_000
          : strikes === 3
            ? 240 * 60_000
            : null;
    if (ladderMs === null) {
      // >=4 strikes: dead until the window rolls (fall back to the last
      // finite rung when no snapshot resolves a reset time).
      until = dayReset ?? now + 240 * 60_000;
    } else if (ladderMs !== undefined) {
      until = now + ladderMs;
    }
    if (opts.transient && opts.minCooldownMs !== undefined) {
      until = Math.max(until, now + opts.minCooldownMs);
    }
    if (dayReset !== undefined) until = Math.min(until, dayReset);
  }
  // The strike counter belongs to the ladder: only the escalating path (the
  // engine's provider-error cool) may add to it. Counting every cool would let
  // ordinary repeat 429s — a minute-scale limit re-struck all day — pump the
  // count to the day-park rung, so the next provider error would sideline a
  // perfectly healthy bucket until tomorrow.
  const strike = flap && opts?.escalateOnFlap === true;
  if (opts?.transient && existing?.cooldownUntil !== undefined && existing.cooldownUntil > until) {
    return;
  }
  const write = {
    ...(strike ? { flap: true } : {}),
    ...(opts?.reason ? { reason: opts.reason } : {}),
  };
  await ledger.setCooldown(bucketKey, until, Object.keys(write).length > 0 ? write : undefined);
  if (scope !== 'pool' || !resolved || !hasSharedPool(resolved.provider)) return;
  const siblingUntil = Math.min(until, now + POOL_SIBLING_COOLDOWN_CAP_MS);
  for (const model of resolved.provider.models) {
    const siblingKey = freewayBucketKey(resolved.provider.moduleId, model.id);
    if (siblingKey === bucketKey) continue;
    const siblingState = states.find((s) => s.bucketKey === siblingKey);
    const prior = siblingState?.cooldownUntil ?? 0;
    // Never shorten: a sibling already sidelined for longer (its own 429, or a
    // provider-error cool on a retired model) must stay sidelined, and keeps
    // the reason it was sidelined for.
    const keepReason = prior > siblingUntil ? siblingState?.cooldownReason : undefined;
    await ledger.setCooldown(
      siblingKey,
      Math.max(prior, siblingUntil),
      ...(keepReason ? [{ reason: keepReason }] : []),
    );
  }
}

/**
 * Clears a bucket's flap history after a successful dispatch, so the
 * escalation ladder measures a CURRENT outage, not lifetime bad luck.
 * Best-effort: a failed reset self-heals on the next success.
 */
export async function resetBucketFlap(bucketKey: string, deps?: BucketSourceDeps): Promise<void> {
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  await ledger.resetFlap(bucketKey).catch(() => undefined);
}

/**
 * Serializes stats folds per bucket. Every writer here does a read-modify-write
 * of the SAME `stats` row and hands the whole object to mergeStats, so gate
 * folds and judge folds must share ONE lock: two locks keyed differently would
 * let a concurrent pair drop one fold silently. In-process only (single-replica
 * invariant, see utils/keyed-lock.ts).
 */
const statsFoldLock = new KeyedAsyncLock();

/** Fold one run's gate outcomes into stats: ONE read + ONE mergeStats per bucket. */
export async function recordGateOutcomes(
  bucketKey: string,
  now: number,
  outcomes: Array<{ language: string; passed: boolean }>,
  deps?: BucketSourceDeps,
): Promise<void> {
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  await statsFoldLock.withLock(bucketKey, async () => {
    const existing = await ledger.getBucket(bucketKey);
    let stats = existing?.stats ?? {};
    for (const outcome of outcomes) {
      stats = recordGatePass(stats, outcome.language, outcome.passed, now);
    }
    await ledger.mergeStats(bucketKey, stats);
  });
}

/**
 * Fold one judge run's scores into the PRODUCING bucket's judge statistic:
 * ONE read + ONE mergeStats per bucket. Callers group their outcomes by bucket
 * before calling, exactly as the gate path does.
 */
export async function recordJudgeOutcomes(
  bucketKey: string,
  now: number,
  outcomes: Array<{ language: string; score: number }>,
  deps?: BucketSourceDeps,
): Promise<void> {
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  await statsFoldLock.withLock(bucketKey, async () => {
    const existing = await ledger.getBucket(bucketKey);
    let stats = existing?.stats ?? {};
    for (const outcome of outcomes) {
      stats = recordJudgeScore(stats, outcome.language, outcome.score, now);
    }
    await ledger.mergeStats(bucketKey, stats);
  });
}

/** Fold one provider outcome into the same locked stats row as gate and judge evidence. */
export async function recordSpeedOutcome(
  bucketKey: string,
  now: number,
  outcome: { translateMs: number; strings: number },
  deps?: BucketSourceDeps,
): Promise<void> {
  const ledger = deps?.ledger ?? getFreewayLedgerStore();
  await statsFoldLock.withLock(bucketKey, async () => {
    const existing = await ledger.getBucket(bucketKey);
    const stats = recordSpeed(existing?.stats ?? {}, outcome, now);
    await ledger.mergeStats(bucketKey, stats);
  });
}
