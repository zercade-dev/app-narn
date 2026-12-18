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
  deriveInstanceCredentialKey,
  freeTierModel,
  freeTierProvider,
  getFreeTierSnapshot,
  hasSharedPool,
  nextReset,
  parseModuleInstanceId,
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
import { moduleRegistry } from '../M6-module-registry.js';
import { COPILOT_MODULE_ID } from '../../utils/copilot-config.js';
import { KeyedAsyncLock } from '../../utils/keyed-lock.js';
import type { RateGovernor } from '../M9/rate-governor.js';
import { FREEWAY_BAD_CREDENTIALS_REASON, type BucketView } from './types.js';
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
  return overrides;
}

export interface BucketSourceDeps {
  ledger?: FreewayLedgerStore;
  /** Test seam: candidate module metadata; default derives from the registry. */
  moduleStatus?: (moduleId: string) => { credentialed: boolean; enabled: boolean } | undefined;
  /** Test seam: instance ids of a base module; default reads the registry. */
  instanceIdsFor?: (baseModuleId: string) => string[];
  /**
   * Test seam: base module id -> instance id, consulted ahead of
   * {@link freewayCandidateIds}' automatic order. Default reads
   * `WorkspaceSettings.freewayInstanceOverrides` from the global config
   * store. A stale entry (renamed/deleted/disabled/uncredentialed instance)
   * is never dispatched to — {@link freewayCandidateIds} only moves it to the
   * front of the list when it still names a live instance, and the
   * usability scan below falls through the rest of that list exactly as it
   * does for the fully-automatic case.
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
   * Bucket states the caller already read this tick. Supplied so a caller that
   * needs them for its own resolution — M9 threads them into the Freeway
   * probe's dispatch-id lookup so the probe and this function can never
   * disagree — does not pay a second `listBuckets()` round trip for the same
   * rows. Absent means read them here, which is what every other caller does.
   */
  bucketStates?: readonly FreewayBucketState[];
  /**
   * {@link clearFreewayCredentialMarks} only: every vault key that exists for
   * the session AFTER the credential write that triggered the clear. Used to
   * tell whether an instance candidate has a derived key of its own — the
   * caller (`routes/vault.ts`) already reads this list via
   * `credentialStore.listKeys(sid)` for its response, so it is passed in
   * rather than re-derived. Absent is treated as "no derived keys exist",
   * i.e. every instance is assumed to inherit the base credential.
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

/**
 * Default `moduleStatus`: a thin adapter over M6's metadata builder. Called
 * with no session/vault/global context, so it reports the module-registry's
 * baseline view only — real dispatch call sites inject a session-scoped
 * `moduleStatus` closure (mirroring how M9's callers thread `sessionId`
 * through `selectCapableModule`) rather than relying on this default.
 */
export function defaultModuleStatus(
  moduleId: string,
): { credentialed: boolean; enabled: boolean } | undefined {
  const meta = moduleRegistry.getMetadata(moduleId);
  if (!meta) return undefined;
  return { credentialed: meta.credentialStatus === 'ok', enabled: meta.enabled };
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
 * per {@link loadBucketViews} call (never per-provider) via the same
 * per-tenant-cached `getSettings()` every other settings read already uses.
 */
async function defaultFreewayInstanceOverrides(): Promise<Record<string, string>> {
  const settings = await getGlobalConfigStore().getSettings();
  return settings.freewayInstanceOverrides ?? {};
}

/**
 * Default `freewayDisabledProviders`: the workspace's saved list, read once
 * per {@link loadBucketViews} call (never per-provider) via the same
 * per-tenant-cached `getSettings()` every other settings read already uses.
 */
async function defaultFreewayDisabledProviders(): Promise<ReadonlySet<string>> {
  const settings = await getGlobalConfigStore().getSettings();
  return new Set(settings.freewayDisabledProviders ?? []);
}

/**
 * Whether the workspace has excluded the provider owning `bucketKey` from
 * Freeway. Read LIVE — the per-tenant-cached `getSettings()`, a Map lookup
 * after the first read — rather than from anything a run resolved at start:
 * a background run binds its bucket once, so this is the only way a disable
 * taken mid-run reaches the batches still to dispatch. `deps` honours the
 * same `freewayDisabledProviders` seam {@link loadBucketViews} does, so a
 * caller that pinned the set gets the same answer from both.
 */
export async function isFreewayProviderDisabled(
  bucketKey: string,
  deps?: BucketSourceDeps,
): Promise<boolean> {
  const disabled = deps?.freewayDisabledProviders ?? (await defaultFreewayDisabledProviders());
  return disabled.has(freewayBucketBaseModuleId(bucketKey));
}

/**
 * Candidate module ids that can serve one snapshot provider, best first:
 * an `overrideInstanceId` (when it still names a live instance of this base),
 * then `<base>:default`, then the base's remaining instances in id order,
 * then the bare base LAST. The product's enablement UX only ever enables
 * named instances, and M27 leaves a migrated workspace's bare base enabled
 * and credentialed but invisible in the UI — so preferring the base would
 * dispatch through configuration the user cannot see or edit. The base
 * remains a last-resort fallback for pre-instance workspaces, where it is the
 * only candidate.
 *
 * `overrideInstanceId` only ever REORDERS this list — it can promote an
 * existing candidate, never add one that `instanceIds` doesn't already
 * contain. A workspace override naming a renamed/deleted instance is
 * therefore inert here (ignored, not appended), and the caller's usual
 * best-first scan over the returned order is what supplies the "stale
 * override falls back to automatic" behaviour — this function makes that
 * fallback possible, it doesn't special-case it.
 */
export function freewayCandidateIds(
  baseModuleId: string,
  instanceIds: readonly string[],
  overrideInstanceId?: string,
): string[] {
  const preferred = buildModuleInstanceId(baseModuleId, DEFAULT_INSTANCE_SLUG);
  const rest = instanceIds.filter((id) => id !== preferred).sort((a, b) => a.localeCompare(b));
  const automatic = [
    ...(instanceIds.includes(preferred) ? [preferred] : []),
    ...rest,
    baseModuleId,
  ];
  const promoted =
    overrideInstanceId !== undefined && instanceIds.includes(overrideInstanceId)
      ? [overrideInstanceId, ...automatic]
      : automatic;
  return [...new Set(promoted)];
}

/**
 * The one algorithm that decides which candidate module id actually serves a
 * base module's Freeway traffic: the first id (in {@link freewayCandidateIds}
 * order, override promoted) that is credentialed, enabled, and not
 * credential-marked; falling back to the first credential-marked candidate so
 * callers can still report WHY nothing qualifies (`badCredentials: true`),
 * else `dispatchModuleId: undefined` when no candidate exists at all.
 *
 * {@link loadBucketViews} and the Freeway probe's credential lookup
 * (`credentialForFreewayProbe` in M9) both call this one function to decide
 * the dispatch id, and the probe seeds its vault walk with exactly the id
 * this function returns (never a raw, unfiltered override) — that shared
 * resolution is what guarantees the two can never disagree about which
 * account a base module's traffic goes through. An override this function
 * rejects (disabled, uncredentialed, or credential-marked) is rejected
 * identically everywhere else that calls it.
 */
export function resolveDispatchModuleId(
  baseModuleId: string,
  instanceIds: readonly string[],
  moduleStatus: (moduleId: string) => { credentialed: boolean; enabled: boolean } | undefined,
  credentialBad: (moduleId: string) => boolean,
  overrideInstanceId?: string,
): { dispatchModuleId: string | undefined; badCredentials: boolean } {
  // A candidate rejected ONLY for a bad credential is remembered: if no
  // candidate survives, callers can still explain the state (e.g. the panel
  // surfaces `badCredentials`; selection/planning exclude any bucket with a
  // disabledReason, so nothing dispatches to it either way).
  let markedCandidate: string | undefined;
  const usableModuleId = freewayCandidateIds(baseModuleId, instanceIds, overrideInstanceId).find(
    (id) => {
      const status = moduleStatus(id);
      if (status?.credentialed !== true || !status.enabled) return false;
      if (credentialBad(id)) {
        markedCandidate ??= id;
        return false;
      }
      return true;
    },
  );
  return {
    dispatchModuleId: usableModuleId ?? markedCandidate,
    badCredentials: usableModuleId === undefined,
  };
}

/**
 * Base module id → its first declared manifest env var, read from the static
 * module index — imported LAZILY, inside the one function that needs it.
 *
 * `module-index.js` imports all ten module packages (each re-exporting its
 * `manifest.json`), so a static edge from this file would graft the entire
 * module registry onto every importer of bucket-source — M9, M25, M26,
 * M9/module-selection, routes/freeway, routes/vault — and through them onto
 * most of the server. That mapping is needed only when a credential is
 * written, so the import is paid there and nowhere else. The registry
 * (`moduleRegistry.getMetadata`) is NOT an alternative source here: it is
 * populated by `loadStatic` at boot, and this must also resolve manifest env
 * vars in contexts that never boot the registry.
 *
 * Exported (not just used internally) so a caller that needs the same
 * base-id -> env-var mapping — e.g. the status route deriving the vault key
 * that would clear a credential mark — gets it without re-deriving it. The
 * dynamic `import('../module-index.js')` inside stays lazy either way: it
 * only runs when this function is actually called, so exporting it adds no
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
 * Clear the bad-credential marks of every Freeway candidate a credential
 * write just recovered. Called after a credential write: replacing the key
 * IS the recovery path, so the mark must not outlive it. A candidate is
 * recovered when either:
 *
 * 1. its OWN vault key was written — the bare base module's manifest env var
 *    for the bare base candidate, `deriveInstanceCredentialKey(envVar, slug)`
 *    for an instance — or
 * 2. the base env var was written AND the candidate is an instance with no
 *    derived key of its own currently in the vault (per `deps.existingVaultKeys`).
 *
 * Condition 2 mirrors credential RESOLUTION's own instance→base fallback
 * (M6's `buildCredentialProvider`/`credentialState.fallbackFor`, and
 * {@link resolveFreewayProbeCredential} above): an instance with no derived
 * key of its own dispatches with the base credential, so writing the base
 * key recovers it exactly as it recovers the bare base candidate. An
 * instance that DOES have its own derived key is unaffected by a base-only
 * write — it still dispatches with its own (still-bad) key — so its mark
 * must survive; that's what the "no derived key of its own" half guards
 * against dropping.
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
  const existingVaultKeys = new Set(deps.existingVaultKeys ?? []);
  const envVarFor = await loadEnvVarLookup();

  const cleared = new Set<string>();
  for (const provider of Object.values(snapshot.providers)) {
    const envVar = envVarFor(provider.moduleId);
    if (envVar === undefined) continue;
    const baseWasWritten = updated.has(envVar);
    for (const candidateId of freewayCandidateIds(
      provider.moduleId,
      instanceIdsFor(provider.moduleId),
    )) {
      const parsed = parseModuleInstanceId(candidateId);
      const vaultKey = parsed ? deriveInstanceCredentialKey(envVar, parsed.slug) : envVar;
      const ownKeyWasWritten = updated.has(vaultKey);
      const recoveredViaBaseFallback =
        parsed !== null && baseWasWritten && !existingVaultKeys.has(vaultKey);
      if ((!ownKeyWasWritten && !recoveredViaBaseFallback) || cleared.has(candidateId)) continue;
      cleared.add(candidateId);
      await ledger.setDisabled(freewayCredentialKey(candidateId), null);
    }
  }
}

/**
 * Resolve a Freeway probe's credential for a base module's manifest env var,
 * walking the candidates in {@link freewayCandidateIds}' ORDER — an
 * `overrideInstanceId` first (when it still names a live instance), then
 * each instance of that base module, then the bare env var last. For each
 * instance candidate, the credential itself is resolved the way M6's
 * `buildCredentialProvider` resolves it for real dispatch: the instance's own
 * DERIVED vault key (`deriveInstanceCredentialKey`) first, falling back to
 * the bare env var when the derived key is absent (mirroring `credentialState`'s
 * `fallbackFor`) — checked for THIS candidate before the walk moves on to the
 * next one. Instances SHARE the base module's credential by default (M6,
 * `buildCredentialProvider`), so a workspace whose only configured provider
 * is a named instance with no derived key of its own (e.g. `openrouter:mine`,
 * credentialed purely via base inheritance) still resolves here to the
 * SAME credential M6 would hand that instance — not a later candidate's own
 * derived key, and not silently nothing.
 *
 * The override MUST be threaded through here, not just into dispatch: the
 * probe overwrites the shared, base-id-keyed ledger cell with whichever
 * account it reads, and that cell is exactly what the override-selected
 * instance dispatches against next. Resolving `<base>:default`'s credential
 * while a different instance actually serves the workspace would silently
 * stamp the wrong account's usage onto the ledger cell that instance reads
 * headroom from.
 *
 * This function itself is order-only — it is not enablement- or
 * mark-aware, so in isolation it can differ from the candidate
 * `loadBucketViews` would actually dispatch with. The guarantee that the
 * probe reads usage for the SAME account Freeway dispatches through is NOT
 * made here: it is made by this function's one caller,
 * `credentialForFreewayProbe` in M9, which computes `dispatchModuleId` via
 * {@link resolveDispatchModuleId} — the SAME enablement- and
 * credential-mark-aware resolution `loadBucketViews` uses, fed the same
 * override — and passes THAT id (never the raw, unfiltered override) as
 * `overrideInstanceId` here. An override naming a disabled, uncredentialed,
 * or credential-marked instance therefore never reaches this function as an
 * `overrideInstanceId`; whatever `resolveDispatchModuleId` actually picked
 * does, so the walk below always starts from the id dispatch would use.
 * Called directly with an unfiltered `overrideInstanceId` (as tests do),
 * this function has no way to enforce that agreement on its own. An
 * override naming an instance with no derived key of its own is no longer a
 * dead end: the per-candidate base-env-var fallback above resolves it to the
 * base credential first (the account M6 would actually hand that instance),
 * and only continues the outer walk to the next candidate if BOTH the
 * derived key and the base env var are absent for it — so this still returns
 * SOME credential (the automatic one) rather than undefined whenever any
 * candidate in the walk is credentialed at all. `lookup` is a raw vault-key
 * reader (no module-id awareness); `instanceIdsFor` defaults to the live
 * registry.
 */
export function resolveFreewayProbeCredential(
  baseModuleId: string,
  envVar: string,
  lookup: (vaultKey: string) => string | undefined,
  instanceIdsFor: (baseModuleId: string) => string[] = defaultInstanceIdsFor,
  overrideInstanceId?: string,
): string | undefined {
  for (const candidateId of freewayCandidateIds(
    baseModuleId,
    instanceIdsFor(baseModuleId),
    overrideInstanceId,
  )) {
    const parsed = parseModuleInstanceId(candidateId);
    // Mirror M6's `buildCredentialProvider`/`credentialState` fallback
    // exactly: an instance's own derived key wins when present, otherwise it
    // inherits the base module's credential — checked for THIS candidate
    // before moving on to the next one in the walk. Without this inner
    // fallback, an instance credentialed only via base inheritance (M6's
    // documented default) has no derived key for `lookup` to find, so the
    // walk fell through to a LATER candidate's own derived key instead —
    // reading a different account than the one M6 actually resolves for
    // this instance.
    const value = parsed
      ? (lookup(deriveInstanceCredentialKey(envVar, parsed.slug)) ?? lookup(envVar))
      : lookup(envVar);
    if (value !== undefined) return value;
  }
  return undefined;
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
  const moduleStatus = deps?.moduleStatus ?? defaultModuleStatus;
  const instanceIdsFor = deps?.instanceIdsFor ?? defaultInstanceIdsFor;
  const instanceOverrides =
    deps?.freewayInstanceOverrides ?? (await defaultFreewayInstanceOverrides());
  const disabledProviders =
    deps?.freewayDisabledProviders ?? (await defaultFreewayDisabledProviders());
  const cloudMode = deps?.cloudMode ?? isCloudMode();
  const snapshot = getFreeTierSnapshot();
  const states = deps?.bucketStates ?? (await ledger.listBuckets());
  const stateByKey = new Map(states.map((s) => [s.bucketKey, s]));
  const credentialBad = (id: string): boolean =>
    stateByKey.get(freewayCredentialKey(id))?.disabledReason !== undefined;

  const views: BucketView[] = [];
  for (const [providerKey, provider] of Object.entries(snapshot.providers)) {
    if (cloudMode && provider.moduleId === COPILOT_MODULE_ID) continue;
    // A user-disabled provider is excluded from Freeway entirely, before any
    // credential/enablement check — the status route's missing-row diff
    // reports WHY via freewayDisabledProviders on its own permissive pass.
    if (disabledProviders.has(provider.moduleId)) continue;
    // A narrowed sweep touches only the provider that owns the asked-for
    // bucket; every other provider's models are read for nothing.
    if (onlyModuleId !== undefined && provider.moduleId !== onlyModuleId) continue;
    // Whether this provider's siblings still have to be read: both pool
    // figures below are sums across its models, so a narrowed sweep may only
    // skip siblings when neither sum exists.
    const pooled = hasSharedPool(provider) || sharedMinutePoolLimit(provider) !== undefined;

    const { dispatchModuleId, badCredentials } = resolveDispatchModuleId(
      provider.moduleId,
      instanceIdsFor(provider.moduleId),
      moduleStatus,
      credentialBad,
      instanceOverrides[provider.moduleId],
    );
    if (dispatchModuleId === undefined) continue;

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
        disabledReason: badCredentials ? FREEWAY_BAD_CREDENTIALS_REASON : undefined,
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
