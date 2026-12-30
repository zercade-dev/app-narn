/**
 * M9 — TranslationEngine
 *
 * Orchestrates translation runs: routes each (entry, targetLanguage) pair,
 * queues jobs with bounded concurrency, calls modules with 429-aware retry,
 * persists results via M3, and emits structured log events for the UI.
 *
 * The engine is fully dependency-injectable for unit tests; defaults bind
 * to the live M1/M3/M6/M15 singletons.
 */
import { randomUUID } from 'node:crypto';
import {
  type GlobalConfig,
  type GlossaryTerm,
  type ModuleBatchMode,
  type AchievementPromptContext,
  type Project,
  type ProjectModuleConfigEntry,
  RunStatusCode,
  type RoutingDecision,
  type ControlledFailureReason,
  controlledFailureHint,
  type FailureCode,
  type FoundText,
  FREEWAY_MODULE_ID,
  PSEUDO_MODULE_ID,
  type StringEntry,
  type TmFingerprint,
  type TmMatchPolicy,
  TM_MODULE_ID,
  type TranslationJob,
  type TranslationModule,
  type TranslationRecord,
  type TranslationResult,
  type RunStatus,
  type LanguageProgress,
  type PendingCorrectionRecord,
  type RunRequest,
  type RunEntryLanguagePair,
  type RunDetails,
  type RunDetailEntry,
  type RunDetailPreviousValue,
  type RunCharTotals,
  carryIgnored,
  getLengthLimit,
  hasTooLongIssue,
  ignoredIssues,
  resolveBatchGrouping,
  resolveEndpointType,
  unloadLocalModel,
  type EndpointType,
  type BatchDispatchOptions,
  type BatchGroupingDimension,
  resetRateLimiters,
  REQUEST_WITHHELD_MESSAGE,
  runCountingProviderCalls,
  toErrorMessage,
  projectTargetLanguages,
  effectivePromptOptions,
  isExcludedFromAi,
  isParseFailureMessage,
  type ProviderFailureRouting,
  type FreewayPriority,
  type ProviderCallTag,
  withProviderCallTag,
} from '@zercade-dev/narn-shared';
import { router as defaultRouter, type Router } from './M7-router.js';
import {
  moduleRegistry as defaultModuleRegistry,
  type ModuleRegistry,
} from './M6-module-registry.js';
import type {
  GlobalConfigStore,
  ProjectStore,
  RunStore,
  StringStore,
  TranslationMemory,
} from '../storage/types.js';
import {
  getFreewayLedgerStore,
  getGlobalConfigStore,
  getGlossaryStore,
  getProjectStore,
  getRunStore,
  getStringStore,
  getTranslationMemory,
} from '../storage/registry.js';
import {
  getCurrentTenant,
  requireTenant,
  runWithTenant,
  type TenantContext,
} from '../storage/pg/tenant-context.js';
import { listQuotaParkedRuns } from '../storage/quota-parked-runs.js';
import { logger as defaultLogger } from './M15-console-logger.js';
import { credentialStore, sanitizeLogObject } from './M16-credential-store.js';
import { lqaGate } from './M10-lqa-gate.js';
import {
  maskText,
  maskApprovedForMemory,
  restoreText,
  restoreFinal,
  verifyMaskedTranslation,
  maskDiagnosticsToIssues,
} from './M17-translation-masker.js';
import { resolveEffectiveModuleConfig } from './M19-global-config-store.js';
import { matchGlossaryTerm, needsTranslation, runTrivialMatchers } from './trivial-matchers.js';
import { metricsCollector } from './metrics-collector.js';
import {
  buildTmFingerprint,
  formatTmHints,
  appendTmHints,
  MAX_TM_HINTS,
  type TmLookupResult,
} from './M23-translation-memory.js';
import { JobQueue, type Admission } from './M9/queue.js';
import { rateGovernor, type GovernorKey, type RateGovernor } from './M9/rate-governor.js';
import { awaitAllWithTimeout, SettledTracker } from './M9/run-settled.js';
import {
  emitRunProgress,
  initLanguageProgress,
  recordRunCompleted,
  recordRunFailure,
  removeRunPair,
} from './M9/run-status-helpers.js';
import { classifyFailure } from './M9/failure-code.js';
import { RunSlowdownTracker } from './M9/provider-slowdown.js';
import { assertRunCapacity, PROCESS_START_MS, sweepOrphanedRuns } from './M9/run-capacity.js';
import { PreviewNotPossibleError, StaleTranslationError } from '../types/errors.js';
import {
  abortableSleep,
  isAbortError,
  isModelUnavailableError,
  isRateLimitError,
  isRunCancellingAuthError,
  isTransientProviderError,
  isTransientProviderFailure,
  providerRetryHintMs,
  rateLimitCooldownMs,
  rateLimitRetryHintMs,
  rateLimitUsageOf,
  retryAfterMsOf,
  withRateLimitRetry,
} from './M9/errors.js';
import { chunkPackedDecisions, groupDecisions, packAssignedGroups } from './M9/packing.js';
import {
  countsAsProviderFailure,
  createProviderFailureTracker,
  recordProviderFailure,
  routingForHeldFailure,
  type ProviderFailureTracker,
} from './M9/provider-failure-notices.js';
import {
  type BucketSourceDeps,
  bucketRateLimits,
  coolBucket,
  freewayBucketBaseModuleId,
  freewayBucketModelId,
  freewayModuleOverrides,
  freewayModuleStatusOf,
  freewayProbeCredential,
  loadBucketViews,
  loadFreewayPicks,
  markFreewayCredentialBad,
  recordDispatch,
  recordGateOutcomes,
  recordSpeedOutcome,
  resetBucketFlap,
} from './M32/bucket-source.js';
import {
  badCredentialModule,
  offInProjectModule,
  resolveFreewayDecisions,
  revalidateGroup,
  toFreewayJob,
} from './M32/resolve.js';
import {
  effectiveRemainingRequests,
  findMinuteStarvedEscalation,
  isEligible,
  selectEscalationCandidates,
} from './M32/selector.js';
import { charCappedBatch, projectedRequestTokens } from './M32/scoring.js';
import { difficultyBand } from './M32/difficulty.js';
import { FREEWAY_DEGRADE_WAIT_MS } from './M32/planner.js';
import type { Assignment, BucketView, DifficultyBand, JobGroup } from './M32/types.js';
import { syncAuthoritativeUsage } from './M32/probes.js';
import { maybeSweepExpiredFreewayWindows } from './freeway-minute-sweep.js';
import {
  buildAchievementPairMap,
  buildAchievementPromptContext,
  buildExamplesByLanguage,
  deriveAvailableModuleIds,
  type ExamplesByLanguage,
  glossaryEntryKey,
  isExcludedFromTranslation,
  jobReference,
  mayReplace,
  rateLimitConfig,
} from './M9/engine-helpers.js';
import { resolveRoutingRules } from './M9/resolve-routing.js';
import { assertStillWritable } from './M9/still-writable.js';
import {
  accumulateUsage,
  defaultPricingProvider,
  finalizeUsageCosts,
  type PricingProvider,
} from './M9/usage-pricing.js';
import { getFreewayMaxConcurrency, getTranslationConcurrency } from '../config/env.js';
import { takeTurns } from '../utils/take-turns.js';

export type { PricingProvider } from './M9/usage-pricing.js';

export type GlossaryProvider = (
  projectId: string,
  targetLanguage: string,
  entry?: StringEntry,
) => Promise<GlossaryTerm[]>;

export type LqaGate = (
  entry: StringEntry,
  result: TranslationResult,
  projectId?: string,
  targetLanguage?: string,
  extraIssues?: import('@zercade-dev/narn-shared').LQAIssue[],
  /**
   * The project this dispatch started from, so the gate reads its per-project
   * check config off the caller's copy instead of loading the whole project
   * again for every gated pair. Re-read at each start — including a resume, which
   * goes back through `startRunInner` — so a mid-run config edit lands at the
   * next one.
   */
  project?: Project,
) => Promise<import('@zercade-dev/narn-shared').LQAResult | undefined>;

/** A pending correction rebuilt for execution: the record plus everything its request needs. */
interface PendingCorrection {
  record: PendingCorrectionRecord;
  decision: RoutingDecision;
  masked: string;
  plan: ReturnType<typeof maskText>['plan'];
  glossaryById: Map<string, GlossaryTerm>;
  referenceTerms: GlossaryTerm[];
  reference?: TranslationJob['reference'];
}

/** Per-run bookkeeping for the queued correction chunks. */
interface CorrectionRunState {
  /** Chunk tasks (queued or running) plus planning passes that have not finished. */
  outstanding: number;
  /** Strings whose retry is counted already, though it was held back and is planned again. */
  countedRetries: Set<string>;
}

/** A start that brings waiting pairs back into a run that is still going. */
interface MidRunStart {
  /** Gets the pairs that are no longer the run's to do. They stay out of it even if the start fails. */
  left: Set<RunEntryLanguagePair>;
}

interface LoggerLike {
  info(message: string, metadata?: Record<string, unknown>): void;
  warn(message: string, metadata?: Record<string, unknown>): void;
  error(message: string, metadata?: Record<string, unknown>): void;
}

/** What a run reads from and writes to the string store. */
type EngineStringStore = Pick<
  StringStore,
  | 'load'
  | 'getById'
  | 'updateEntry'
  | 'setTranslation'
  | 'setTranslationStatuses'
  | 'mutateLqaResult'
>;

export interface TranslationEngineDeps {
  concurrency?: number;
  glossaryProvider?: GlossaryProvider;
  lqaGate?: LqaGate;
  router?: Router;
  /**
   * `getMetadata` is optional so the existing DI test registries keep
   * type-checking; the live registry always provides it and the Freeway
   * bucket source needs it for per-module credential status.
   */
  moduleRegistry?: Pick<ModuleRegistry, 'getModule' | 'createWithConfig'> &
    Partial<Pick<ModuleRegistry, 'getMetadata'>>;
  stringStore?: EngineStringStore;
  projectStore?: Pick<ProjectStore, 'loadProject'>;
  runStore?: RunStore;
  globalConfigStore?: Pick<GlobalConfigStore, 'load'>;
  tmStore?: Pick<TranslationMemory, 'lookup' | 'record'>;
  logger?: LoggerLike;
  pricing?: PricingProvider;
  /** Base delay for 429 exponential backoff (default 1s); tests inject a small value. */
  retryBaseDelayMs?: number;
  /**
   * Period of the quota auto-resume sweep, in ms. Opt-in: absent or `0` arms no
   * timer at all, so a DI-constructed engine (every unit test) never leaks one.
   * The process-wide {@link translationEngine} opts in with
   * {@link TranslationEngine.QUOTA_SWEEP_INTERVAL_MS}.
   */
  quotaSweepIntervalMs?: number;
  /**
   * Cross-tenant scan for runs the store has parked on free quota, consulted
   * once per process by the sweep (see {@link TranslationEngine.sweepQuotaResumes}).
   * Test seam only: the default is the real storage helper.
   */
  listParkedRuns?: typeof listQuotaParkedRuns;
  /**
   * Overrides for the Freeway bucket source (quota ledger, module status,
   * cloud-mode flag). Only `ledger`/`cloudMode` are normally injected: the
   * engine builds its own session-scoped `moduleStatus` unless one is given.
   */
  freeway?: BucketSourceDeps;
}

/**
 * Why {@link TranslationEngine.resumeWithModule} refused, so the route can
 * answer each case precisely instead of with one generic failure. Run-STATE
 * refusals are a conflict with what the run is doing (the route answers 409);
 * MODULE-choice refusals mean the request named something unusable (400):
 * - `not-found` — no such run in memory or in the store (404; unreachable
 *   behind the route's own visibility check).
 * - `not-parked` — the run is not `Paused` waiting on free quota.
 * - `not-drained` — paused with work still outstanding beyond the parked pairs;
 *   re-dispatching would start a second pass over a live run.
 * - `project-busy` — the run had to be adopted from the store (restart path)
 *   but another run is already active/starting for the project.
 * - `unknown-module` — no module registered under that id.
 * - `module-unavailable` — registered but disabled, or with no credentials in
 *   the requesting session.
 * - `module-not-eligible` — registered and usable, but not a legal target for a
 *   real translation pass (pseudo-localization, or no `translate` capability).
 */
export type ResumeWithModuleResult =
  | { ok: true; status: RunStatus }
  | {
      ok: false;
      reason:
        | 'not-found'
        | 'not-parked'
        | 'not-drained'
        | 'project-busy'
        | 'unknown-module'
        | 'module-unavailable'
        | 'module-not-eligible';
    };

/**
 * `waitingForQuota.skipReason` set when the auto-resume declines because the
 * run's session can no longer see any free-tier bucket — re-planning then would
 * classify every parked pair as permanently unservable and fail it.
 */
const NO_BUCKETS_SKIP_REASON = 'no-free-buckets-for-session';
const NO_FLOOR_RESUME_AT = 8_640_000_000_000_000;

/** Longest a rerouted batch waits for its target bucket's governor slot before going out as a deficit. */
const REROUTE_ADMISSION_MAX_WAIT_MS = 90_000;

/**
 * How long a look at the instance holds, as long as nothing was sent since. Any
 * longer counts as a wait, and the look is made again before the request.
 */
const FREEWAY_LOOK_HOLDS_MS = 1_000;

/** Cooldowns up to this long (per-minute scale) wake the dispatch queue when they end. */
const MAX_WAKE_COOLDOWN_MS = 120_000;

/**
 * Cooldown applied to a Freeway bucket whose provider call failed for a reason
 * that is neither a rate limit nor a bad credential, nor a passing fault (see
 * {@link FREEWAY_TRANSIENT_ERROR_COOLDOWN_MS}) — a rejected request, say, or a
 * model the provider has since retired ("this model is unavailable for free").
 * Such a bucket answers nothing but keeps getting picked, draining a run's
 * batches one 404 at a time, so it is sidelined for a while. Deliberately
 * short: a transient outage heals long before the daily reset, and a genuinely
 * retired model simply gets re-cooled on the next run (the snapshot refresh is
 * the real fix for that).
 */
const FREEWAY_PROVIDER_ERROR_COOLDOWN_MS = 15 * 60_000;
/** Maximum provider requests attributable to one single-language batch. */
export const FREEWAY_BATCH_REQUEST_CAP = 4;
/**
 * The first cooldown after a passing fault ({@link isTransientProviderFailure}):
 * long enough not to hammer a provider that just said it's busy, short enough
 * that work with no other qualified model isn't held for a blip. Repeat strikes
 * escalate in {@link coolBucket}.
 */
const FREEWAY_TRANSIENT_ERROR_COOLDOWN_MS = 60_000;

/**
 * How one provider failure cools its bucket: a dead model to the day reset, a
 * passing fault briefly, anything else for the generic window.
 */
function providerFailureCooling(err: unknown): {
  retryAfterMs: number | undefined;
  transient: boolean;
  minCooldownMs?: number;
} {
  if (isModelUnavailableError(err)) return { retryAfterMs: undefined, transient: false };
  if (!isTransientProviderFailure(err)) {
    return { retryAfterMs: FREEWAY_PROVIDER_ERROR_COOLDOWN_MS, transient: false };
  }
  return {
    retryAfterMs: FREEWAY_TRANSIENT_ERROR_COOLDOWN_MS,
    transient: true,
    minCooldownMs: providerRetryHintMs(err),
  };
}

const defaultGlossaryProvider: GlossaryProvider = async () => [];
const defaultLqaGate: LqaGate = async () => undefined;

/**
 * Hint reason for a TM hit rejected by the current LQA gate. Issue types are
 * check-controlled (trusted) descriptors; details are deliberately omitted so
 * the hint tells the model what to avoid without echoing LLM output.
 */
function tmRejectionReason(lqa: import('@zercade-dev/narn-shared').LQAResult): string {
  const types = Array.from(new Set(lqa.issues.map((i) => i.type))).slice(0, 5);
  return types.length > 0
    ? `failed the current quality checks: ${types.join(', ')}`
    : 'failed the current quality checks';
}

/**
 * The FailureCode for a controlled (pre-dispatch) failure reason. The reasons
 * are themselves codes, except the Freeway ones: `freeway-no-buckets` (no
 * provider could serve the pair) is fixed the same way as a missing route,
 * `freeway-off-in-project` (only a provider that the project switched off could)
 * by switching it on, and `freeway-bad-credentials` (only a provider whose key
 * was rejected could) by correcting that key, like any other auth failure.
 */
function controlledFailureCode(reason: ControlledFailureReason): FailureCode {
  if (reason === 'freeway-no-buckets') return 'no-route';
  if (reason === 'freeway-off-in-project') return 'module-disabled';
  if (reason === 'freeway-bad-credentials') return 'auth';
  return reason;
}

type GlossaryGroup = {
  constantTerms: GlossaryTerm[];
  /**
   * Every term, sent to the model as glossary reference. A constant term only
   * survives the prompt's filter where the source spells it differently than
   * the glossary: its exact spellings are masked before the filter runs.
   */
  referenceTerms: GlossaryTerm[];
  glossaryById: Map<string, GlossaryTerm>;
};

/**
 * One aggregated controlled pre-dispatch failure: all (entry, targetLanguage)
 * pairs that failed for the same (targetLanguage, reason). Logged as a single
 * `translation:failed` trace with a `count` and fix `hint`.
 */
type ControlledFailureGroup = {
  reason: ControlledFailureReason;
  targetLanguage: string;
  /** The routed module id (null for `no-route`); attached to the trace when set. */
  moduleId: string | null;
  count: number;
  /**
   * The entry ids that failed for this (targetLanguage, reason). Carried on the
   * single aggregated `translation:failed` trace so the UI can still offer a
   * per-entry Retry / Retry-all (the recovery list is reconstructed from the log
   * stream, which otherwise lost the per-entry ids when the logs were collapsed).
   */
  entryIds: string[];
};

/**
 * Human-readable headroom for a Freeway "why routed" detail line: chars for a
 * `monthly_chars`-governed bucket (DeepL), else requests — clamped by the
 * provider's shared-pool headroom, which is what the selector actually spends
 * against (reporting a per-model 50 while the account-wide pool is drained
 * would be a lie). Falls back to "quota unknown" when the bucket isn't in the
 * loaded view (shouldn't happen for a bucket the resolver just assigned, but
 * the detail log must never throw).
 */
function formatBucketHeadroom(view: BucketView | undefined): string {
  if (!view) return 'quota unknown';
  if (view.remainingChars !== undefined) {
    return `${view.remainingChars} chars left this month`;
  }
  return `${effectiveRemainingRequests(view)} requests left today`;
}

/**
 * The run's Freeway tier floor as a band, or undefined when it set none. The
 * value is range-checked at the route (2-4); a persisted value outside that
 * range is treated as no floor rather than cast into the band arithmetic, so
 * the run plans at its natural band instead of an undefined one.
 */
function freewayMinBand(request: RunRequest | undefined): DifficultyBand | undefined {
  const tier = request?.freewayMinTier;
  if (tier === undefined) return undefined;
  return tier === 2 || tier === 3 || tier === 4 ? tier : undefined;
}

/**
 * The band options one `revalidateGroup` call needs, or undefined when neither
 * applies. The two floors are independent and must both survive: `degradedFloor`
 * relaxes the band a degrade already settled on, `minBand` raises it to the
 * run's requested tier — collapsing them would silently drop one.
 */
function freewayBandOpts(
  degradedFloor: DifficultyBand | undefined,
  minBand: DifficultyBand | undefined,
  priority?: FreewayPriority,
  belowTargetConsent?: boolean,
):
  | {
      degradedFloor?: DifficultyBand;
      minBand?: DifficultyBand;
      priority?: FreewayPriority;
      belowTargetConsent?: boolean;
    }
  | undefined {
  if (degradedFloor === undefined && minBand === undefined && priority === undefined) {
    return undefined;
  }
  return {
    ...(belowTargetConsent ? { belowTargetConsent } : {}),
    ...(degradedFloor !== undefined ? { degradedFloor } : {}),
    ...(minBand !== undefined ? { minBand } : {}),
    ...(priority !== undefined ? { priority } : {}),
  };
}

/** Distinct Too slow model ids among parked below-target pairs, in first-seen order. */
function slowModelIdsOf(
  pairs: Array<{ belowTargetNeededTier?: number; belowTargetSlowModelId?: string }>,
): string[] {
  const ids: string[] = [];
  for (const pair of pairs) {
    if (pair.belowTargetNeededTier === undefined) continue;
    const id = pair.belowTargetSlowModelId;
    if (id !== undefined && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function omitSlowModelIds<T extends { slowModelIds?: string[] }>(
  summary: T,
): Omit<T, 'slowModelIds'> {
  const { slowModelIds: _slowModelIds, ...rest } = summary;
  return rest;
}

/** The Freeway speed/quality priority a plan captures; Balanced for workspaces that never chose. */
function freewayPriorityOf(global: GlobalConfig): FreewayPriority {
  return global.settings?.freewayPriority ?? 'balanced';
}

/** `HH:MM` in the server's local time, for the "resumes ~HH:MM" detail line. */
function formatResumeTime(resumeAt: number): string {
  const d = new Date(resumeAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** One-liner for a Freeway batch parked on quota, at either the plan-time or dispatch-time deferral site. */
function formatDeferralDetail(
  pairCount: number,
  resumeAt: number,
  reason?: 'quota' | 'provider-error',
): string {
  const waitingFor = reason === 'provider-error' ? 'a provider to recover' : 'quota';
  // A resume time already in the past means "due now"; never print a stale clock.
  return `${pairCount} pairs waiting for ${waitingFor} — resumes ~${formatResumeTime(Math.max(Date.now(), resumeAt))}`;
}

/** One-liner for a batch dispatching below its band floor. */
function formatDegradedDetail(degraded: NonNullable<Assignment['degraded']>): string {
  if (degraded.waitedAlternativeMs === null) {
    return `no tier ${degraded.fromTier} bucket available — degraded to tier ${degraded.toTier}`;
  }
  const mins = Math.round(degraded.waitedAlternativeMs / 60_000);
  return `tier ${degraded.fromTier} bucket ~${mins}m out — degraded to tier ${degraded.toTier} instead of waiting`;
}

/** One-liner for a dispatch-time Freeway failover (see {@link TranslationEngine.dispatchFreewayBatch}'s `onReroute`). */
function formatRerouteDetail(info: {
  from: string;
  to: string;
  reason: FreewayMoveReason;
  retryAfterMs?: number;
}): string {
  if (info.reason === 'revalidate') {
    return `quota shifted on ${info.from} — rerouted to ${info.to}`;
  }
  if (info.reason === 'rate-limit') {
    const secs = info.retryAfterMs !== undefined ? Math.round(info.retryAfterMs / 1000) : undefined;
    return secs !== undefined
      ? `429 on ${info.from} — cooled ${secs}s, rerouted to ${info.to}`
      : `429 on ${info.from} — cooled, rerouted to ${info.to}`;
  }
  if (info.reason === 'provider-error') {
    return `${info.from} is not answering — cooled, rerouted to ${info.to}`;
  }
  return `credential rejected on ${info.from} — rerouted to ${info.to}`;
}

/** One-liner for a parse-failure split (see {@link TranslationEngine.dispatchFreewayBatch}'s `onSplit`). */
function formatSplitDetail(info: { bucketKey: string; size: number }): string {
  return `${info.size} strings came back malformed on ${info.bucketKey} — retrying in halves`;
}

/** One-liner for a proactive re-chunk (see {@link TranslationEngine.dispatchFreewayBatch}'s `onRechunk`). */
function formatRechunkDetail(info: { bucketKey: string; size: number; parts: number }): string {
  return `batch of ${info.size} re-chunked into ${info.parts} requests for ${info.bucketKey}`;
}

/** One-liner for a mixed chunk unpacked back into single-language parts (see `onUnpack`). */
function formatUnpackDetail(info: {
  bucketKey: string;
  languages: number;
  reason: 'parse-failure' | 'rate-limit' | 'provider-error' | 'auth';
}): string {
  return `unpacking ${info.languages} languages after ${info.reason} on ${info.bucketKey}`;
}

/**
 * One-liner for a batch that spent quota the rate governor never admitted
 * (a forced reroute or split half) while its next window rollover is still
 * more than 5s out — so a paced run reads as paced rather than hung.
 */
function formatThrottleDetail(bucketKey: string, waitMs: number): string {
  return `paced on ${bucketKey} — next request slot in ${Math.ceil(waitMs / 1000)}s`;
}

/** One-liner for a mixed-target pack (see {@link TranslationEngine.resolveFreewayGroups}). */
function formatPackDetail(languages: readonly string[], chunks: number, bucketKey: string): string {
  return `packed ${languages.length} languages (${languages.join(', ')}) into ${chunks} request${
    chunks === 1 ? '' : 's'
  } on ${bucketKey}`;
}

/** Token/character tallies of one provider call, for the Freeway quota ledger. */
function freewayUsageOf(results: readonly (TranslationResult | undefined)[]): {
  inputTokens?: number;
  outputTokens?: number;
  chars?: number;
} {
  let inputTokens = 0;
  let outputTokens = 0;
  let chars = 0;
  for (const result of results) {
    const usage = result?.usage;
    if (!usage) continue;
    inputTokens += usage.inputTokens ?? 0;
    outputTokens += usage.outputTokens ?? 0;
    // `characters` is the provider-billed count (DeepL and friends); the
    // source-text total is the honest stand-in for token-billed providers.
    chars += usage.characters ?? usage.sourceChars ?? 0;
  }
  return { inputTokens, outputTokens, chars };
}

/**
 * The bucket a Freeway-managed dispatch group is currently running on. Mutable:
 * a 429 or a bad-credential failure can move a batch to another bucket mid-flight,
 * and the dispatch pipeline must keep dispatching (and accounting) against the
 * bucket it actually used.
 */
interface FreewayBatchState {
  module: TranslationModule;
  moduleId: string;
  modelId: string | null;
  bucketKey: string;
  qualityTier?: number;
  /**
   * When it was last checked that this instance may serve. Unset once a request
   * went out or the batch had to wait, because by then somebody can have marked
   * its key as billed, switched it off or chosen another one.
   */
  lookedAt?: number;
  /** Why the batch last moved, for the log. */
  movedBy?: 'revalidate' | 'dispatch-failure';
}

type FreewayKeyReader = (moduleId: string | null | undefined) => string | undefined;

/** What a look at the instance says, see {@link TranslationEngine.freewayVerdict}. */
type FreewayVerdict =
  | { kind: 'send' }
  /** Takes no key back. What has begun decides for itself whether it goes on. */
  | { kind: 'locked' }
  | { kind: 'key-replaced' }
  | { kind: 'other-instance'; moduleId: string }
  | { kind: 'left-out'; reason: string };

/** Compared in memory only. Without both keys there is nothing to compare. */
const isKeyReplaced = (held: string | undefined, now: string | undefined): boolean =>
  held !== undefined && now !== undefined && held !== now;

/** Why a batch goes on somewhere else. `revalidate`: nothing failed, the settings changed. */
type FreewayMoveReason = 'rate-limit' | 'auth' | 'provider-error' | 'revalidate';

/** What the Freeway dispatch attempt(s) for one batch produced. */
type FreewayDispatchOutcome =
  | { kind: 'results'; results: TranslationResult[] }
  | { kind: 'defer'; resumeAt: number; reason?: 'quota' | 'provider-error' }
  | { kind: 'blocked' }
  /** `authCancel` is true only for an auth failure that leaves no bucket at all. */
  | { kind: 'error'; error: unknown; authCancel: boolean };

/** A failed provider call whose routing is decided when its batch settles. */
interface HeldProviderFailure {
  model: string;
  error: unknown;
  /** `entryId::targetLanguage` of each string in the failed call. */
  pairKeys: string[];
}

/** Args for {@link TranslationEngine.dispatchFreewayBatch} and {@link TranslationEngine.dispatchFreewayInParts}. */
interface FreewayDispatchArgs {
  jobs: TranslationJob[];
  decisions: RoutingDecision[];
  state: FreewayBatchState;
  deps: BucketSourceDeps;
  /** Reads the switches, choices and marks of right now. Never rejects. */
  loadDeps: () => Promise<BucketSourceDeps>;
  keyOf: FreewayKeyReader;
  createModule: (
    moduleId: string,
    modelId: string,
    bucketKey: string,
  ) => TranslationModule | undefined;
  translateOptions: BatchDispatchOptions;
  signal?: AbortSignal;
  /**
   * The rate-governor admission this batch was queued under, when it was
   * Freeway-planned (see {@link TranslationEngine.resolveFreewayGroups}).
   * `key` is MUTABLE: a reroute re-points it to the rescue bucket in place
   * (never cloned) so a later {@link RateGovernor.release} call — the one
   * place actual token usage corrects the projection — lands on whichever
   * bucket actually served the batch, not the one it was originally admitted
   * on. Undefined for a batch this run routed directly (BYOK), which never
   * enters the governor at all.
   */
  admission?: Admission;
  /**
   * Largest batch the bucket this dispatch now runs on can take, when the batch
   * was sized for a different one (a reroute before the first call). Parts are
   * cut to it before anything is sent.
   */
  sizeCap?: number;
  /**
   * Reports a forced (ungoverned) call whose bucket is still far from its
   * next rate-governor refill, so the caller can surface a "paced" run
   * detail instead of the run reading as hung.
   */
  onThrottle?: (info: { bucketKey: string; waitMs: number }) => void;
  /**
   * Reports the single failover hop's reroute, if it produces one — raw
   * facts only (which bucket, why, how long it cooled), so the caller (which
   * owns the run's detail accumulator) turns it into a "why routed" line.
   */
  onReroute?: (info: {
    from: string;
    to: string;
    reason: FreewayMoveReason;
    retryAfterMs?: number;
  }) => void;
  /**
   * Reports a provider call that failed these strings at once. Its routing is
   * not known yet: the caller settles that once the batch has.
   */
  onProviderFailure?: (info: HeldProviderFailure) => void;
  /** Account each provider outcome before retries or parks can discard its first result. */
  onUsage?: (moduleId: string, results: readonly TranslationResult[]) => void;
  /** Runs one provider call under the run's provider-slowdown tracking. */
  trackCall?: <T>(tag: ProviderCallTag, call: () => Promise<T>) => Promise<T>;
  /** Shared by the original batch and its same-language parts. */
  batchBudget: { requests: { count: number }; hopUsed: boolean };
  /** Recursion depth of the parse-failure split (0 = the original batch). */
  splitDepth?: number;
  /** Reports a parse-failure split so the caller can record a run detail. */
  onSplit?: (info: { bucketKey: string; size: number }) => void;
  onCall?: (info: {
    bucketKey: string;
    model: string;
    requests: number;
    translateMs: number;
    strings: number;
  }) => void | Promise<void>;
  onSalvaged?: (strings: number) => void;
  /**
   * Set when the plan degraded this batch's band floor one tier (Addendum
   * G): every re-validation this hop performs must check the CURRENT bucket
   * against the accepted (relaxed) tier, not the group's natural, higher
   * one — otherwise a degraded batch that hits a 429/provider error here
   * revalidates at the natural floor, its own (degraded) bucket is excluded
   * by that stricter check, and it parks on the long-cooling top-tier
   * bucket's resumeAt — reproducing the exact stuck-waiting symptom the
   * degrade exists to remove.
   */
  degradedFloor?: DifficultyBand;
  /**
   * The run's own Freeway tier floor (`freewayMinTier`), if it set one. The
   * opposite axis to `degradedFloor`: it RAISES the band every re-validation
   * below runs at, so a failover cannot quietly drop the batch onto a bucket
   * under the tier the run asked for.
   */
  minBand?: DifficultyBand;
  /** The speed/quality priority captured when this batch was planned. */
  priority?: FreewayPriority;
  /** Consent to continue below the target if the at-floor wait is long. */
  allowBelowTarget?: boolean;
  /**
   * Run-scoped format-strike caps, keyed by bucketKey: the batch size a
   * bucket is known to parse reliably at after a split recovery this run.
   * Dispatch entry pre-chunks at the cap instead of re-paying the failed
   * full-size call on every subsequent batch.
   */
  splitCaps?: Map<string, number>;
  /** Reports a proactive re-chunk (strike cap or rescue-bucket char cap). */
  onRechunk?: (info: { bucketKey: string; size: number; parts: number }) => void;
  /**
   * Set on a part produced by the mixed-chunk UNPACK (see
   * {@link TranslationEngine.dispatchFreewayBatch}'s header): re-validate THIS
   * part's own (language, band) group against fresh views before spending a
   * call, instead of translating first. Two reasons, both specific to the
   * unpack: the planned bucket has just failed for the chunk (a translate-first
   * part would knowingly re-pay a failing call), and eligibility is per
   * language (blocked/weak languages, ranking), so every part must decide for
   * ITSELF rather than inherit a sibling part's failover.
   */
  revalidateFirst?: boolean;
  /** Why the mixed chunk failed — labels a `revalidateFirst` swap in the run's detail log. */
  unpackReason?: FreewayMoveReason;
  /** Reports a mixed chunk being unpacked into single-language parts. */
  onUnpack?: (info: {
    bucketKey: string;
    languages: number;
    reason: 'parse-failure' | 'rate-limit' | 'provider-error' | 'auth';
  }) => void;
}

/**
 * Hard output limit to attach to a job. Only set when the entry's current
 * translation for the language is flagged `too-long`, so re-translating it
 * explicitly asks the model for a shorter version; unflagged jobs keep the
 * baseline prompt. Exported for unit tests.
 */
export function lengthLimitForJob(
  entry: StringEntry,
  targetLanguage: string,
): TranslationJob['lengthLimit'] {
  return hasTooLongIssue(entry.lqaResults, targetLanguage)
    ? getLengthLimit(targetLanguage)
    : undefined;
}

/**
 * Corrective follow-up sent to the module after a failed LQA gate.
 * When the failure includes a `too-long` issue, an explicit shorten request
 * with the language's hard limits is appended. Exported for unit tests.
 */
export function buildLqaRetryFeedback(
  lqaResult: import('@zercade-dev/narn-shared').LQAResult,
  targetLanguage: string,
  achievement?: AchievementPromptContext,
): string {
  // The feedback is replayed to the model as a new user turn. issue.detail
  // can echo LLM-produced text, so sanitize it before interpolation: strip
  // control characters (which could forge a fake role/instruction line),
  // collapse whitespace, and cap length/count. The check-controlled `type`
  // is prepended as the stable, trusted descriptor.
  const summarizeIssue = (issue: { type: string; detail: string }): string => {
    const detail = issue.detail
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
    return detail ? `${issue.type}: ${detail}` : issue.type;
  };
  let feedback = `The previous translation failed quality checks: ${lqaResult.issues
    .slice(0, 20)
    .map(summarizeIssue)
    .join('; ')}. Please correct the translation.`;
  if (lqaResult.issues.some((i) => i.type === 'too-long')) {
    const limit = getLengthLimit(targetLanguage);
    if (limit) {
      feedback +=
        ` The translation MUST NOT exceed ${limit.maxChars} characters or ` +
        `${limit.maxBytes} UTF-8 bytes — provide a shorter version that preserves ` +
        `the essential meaning, condensing rather than truncating.`;
    }
  }
  // Achievement entries: restate the hard byte budget the LQA gate enforces.
  if (achievement) {
    feedback += ` The ${achievement.type} must fit within ${achievement.maxBytes} UTF-8 bytes.`;
  }
  return feedback;
}

/** Key for the per-(entry, target language) maps in {@link RunDetailsAcc}. */
function detailKey(entryId: string, targetLanguage: string): string {
  return `${entryId}\0${targetLanguage}`;
}

/**
 * Mutable in-memory accumulator behind a run's {@link RunDetails} sidecar.
 * Entries and retries are deduplicated per (entry, target language); character
 * totals are summed across every provider call, retries included.
 */
interface RunDetailsAcc {
  entryKeys: Set<string>;
  entries: RunDetailEntry[];
  retries: Map<
    string,
    { entryId: string; sourceText: string; targetLanguage: string; count: number }
  >;
  chars: RunCharTotals;
  /**
   * Snapshot of each (entry, target language)'s translation just before this
   * run overwrote it, keyed by {@link detailKey}. Populated once per pair (see
   * {@link TranslationEngine.capturePreviousValue}); backs the run's revert action.
   */
  previousValues: Map<string, RunDetailPreviousValue>;
  /**
   * The texts the run found when it started, keyed by {@link detailKey}. A pair that
   * has to wait or fails takes its own along (see {@link RunEntryLanguagePair.found}).
   * In-memory only.
   */
  found: Map<string, FoundText>;
  /**
   * "Why routed" log for a Freeway-managed run: one line per resolution
   * assignment, reroute, escalation, or quota deferral, appended via
   * {@link TranslationEngine.recordFreewayDetail} in the order they occur.
   * Undefined until the first Freeway detail line is recorded, so a run with
   * no Freeway decisions never persists an empty log.
   */
  freeway?: string[];
  /**
   * Run-scoped format-strike caps (see {@link FreewayDispatchArgs.splitCaps}),
   * keyed by bucketKey. Lives here rather than per-batch: a Freeway run
   * dispatches its planned batches as SEPARATE `processBatchJob` calls (one
   * per chunk of an assignment, or of a packed mixed-target group — see
   * {@link TranslationEngine.resolveFreewayGroups}),
   * so only an accumulator that outlives one call lets a later batch learn
   * from an earlier one's split. In-memory only, never persisted to the
   * sidecar: losing it across a restart costs at most one re-paid failed
   * call, not correctness.
   */
  freewaySplitCaps: Map<string, number>;
  /**
   * Bucket keys this run has already recorded a {@link formatThrottleDetail}
   * line for — dedup so a run that forces several calls against the same
   * saturated bucket gets one pacing line, not one per forced call. In-memory
   * only, like `freewaySplitCaps`: losing it across a restart costs at most
   * one repeated line, not correctness.
   */
  freewayThrottled: Set<string>;
  /** Repeated-failure counts below the notice threshold. In-memory only. */
  providerFailures: ProviderFailureTracker;
}

export class TranslationEngine {
  /**
   * Grace window before a terminal run is evicted from the in-memory maps — long
   * enough that any client polling `/translate/status` sees the final status
   * first; afterwards the durable RunStore serves it.
   */
  private static readonly TERMINAL_EVICT_GRACE_MS = 5 * 60_000;
  /** Hard cap on tracked runs; the oldest-finished terminal runs are evicted past it. */
  private static readonly MAX_TRACKED_RUNS = 500;
  /** Default period of the quota auto-resume sweep (see `quotaSweepIntervalMs`). */
  static readonly QUOTA_SWEEP_INTERVAL_MS = 60_000;
  /** Floor on how often ONE run may be auto-resumed (see {@link lastQuotaResumeAttempt}). */
  private static readonly QUOTA_RESUME_MIN_INTERVAL_MS = 60_000;
  /** Runs with a mid-run park re-dispatch in flight. */
  private readonly redispatchingParks = new Set<string>();
  /**
   * Ceiling on the (entry x target language) pairs ONE {@link memoryPreview}
   * call evaluates. That preview is an advisory number behind the Translate
   * dialog and its scope is whatever the user selected — "select all filtered"
   * across every target language — which the route schema alone bounds only at
   * 50_000 entry ids x 100 languages. Each evaluated pair costs a
   * translation-memory lookup, and every lookup is its own tenant transaction
   * (BEGIN / set role / set_config / statement / COMMIT), so an unbounded scan
   * can hold a pooled connection — and the HTTP request — open past the proxy
   * read timeout while starving every other request.
   *
   * Past this many pairs the scan stops and reports what it counted: an
   * under-count, never an error, because both callers treat the number as a
   * hint and swallow a failure outright. 5_000 covers any realistic dialog
   * open while capping one request at roughly 25_000 database round trips.
   */
  static readonly MEMORY_PREVIEW_MAX_PAIRS = 5_000;
  private readonly queue: JobQueue;
  /**
   * The rate governor consulted for Freeway admission and seeded per run (see
   * {@link resolveFreewayGroups}). Defaults to the process-wide singleton;
   * `deps.freeway.governor` overrides it (test seam — mirrors the other
   * `BucketSourceDeps` overrides).
   */
  private readonly governor: RateGovernor;
  private readonly runs = new Map<string, RunStatus>();
  /**
   * Per-run detail accumulator (which entries were translated, retry counts,
   * character totals), keyed by runId. Populated during the run and flushed to
   * a `details-<runId>.json` sidecar on completion/cancel (see {@link persistDetails}).
   * In-memory only — lost on restart, like the run controllers below.
   */
  private readonly details = new Map<string, RunDetailsAcc>();
  /** Runs whose end-of-run corrective chunks are planned or in flight. */
  private readonly correctionRuns = new Map<string, CorrectionRunState>();
  /** Runs whose pending-correction list changed membership since it was last persisted in full. */
  private readonly correctionListDirty = new Set<string>();
  private readonly controllers = new Map<string, AbortController>();
  // Per-run provider-slowdown trackers, created on a run's first provider call
  // (see {@link slowdownFor}) and dropped when the tracker disposes itself.
  private readonly slowdowns = new Map<string, RunSlowdownTracker>();
  // Per-run "settled" deferreds + in-flight detached-task counts. A
  // settled deferred (armed when a run's tasks are dispatched, resolved once the
  // run is terminal AND no detached task is still running) lets cloud account
  // deletion await a run's REAL completion — past every late store write in a
  // job's `finally` — before teardownTenant removes project_members. New surface
  // only: the translate/dispatch hot path is byte-identical; these are
  // populated/resolved at existing lifecycle points. See {@link cancelAllForProject}.
  private readonly tracker = new SettledTracker();
  /** Session ids of queued runs (sessions are in-memory only; lost on restart). */
  private readonly queuedSessions = new Map<string, string | undefined>();
  /**
   * Session each run last DISPATCHED under. `queuedSessions` is consumed at
   * dequeue and never populated for an immediately-started run, so a later
   * in-place re-dispatch (the quota resume) would otherwise lose the session
   * and read no credentials. Fallback only: a resuming caller's own session
   * wins. In-memory, dropped with the run.
   */
  private readonly runSessions = new Map<string, string | undefined>();
  /**
   * Tenant each run last DISPATCHED under, captured inside `startRunInner` (which
   * already executes within the run's own tenant scope). The quota sweep fires
   * off ANY request context, so it has no ambient tenant to inherit — it
   * re-establishes each swept run's own captured tenant around the resume, the
   * way the deferred queue paths do. In-memory, dropped with the run.
   */
  private readonly runTenants = new Map<string, TenantContext | undefined>();
  /**
   * Epoch ms of the last quota auto-resume ATTEMPT per run. A park whose
   * `resumeAt` is immediate (the keep-arm backoff is short by design) would
   * otherwise be re-planned on every sweep tick; this floors the per-run
   * re-attempt rate at {@link TranslationEngine.QUOTA_RESUME_MIN_INTERVAL_MS}
   * independently of the tick period. Manual resumes are never throttled.
   */
  private readonly lastQuotaResumeAttempt = new Map<string, number>();
  /**
   * (entryId, targetLanguage) pairs already parked once for a transient
   * per-result error in a PARTIAL Freeway batch, keyed by runId (see the
   * Freeway transient-park branch inside `finalizeEntryResult`'s error
   * handling below). A pair's SECOND transient hit in the same run fails it
   * instead of parking again, bounding the extra spend at one retry per
   * pair. In-memory only: a restart loses the count and grants one more
   * park — harmless, since it only ever costs one wasted request.
   */
  private readonly freewayTransientParkedPairs = new Map<string, Set<string>>();
  /** Set while a sweep pass is running, so a slow pass can't overlap the next tick. */
  private quotaSweepInFlight = false;
  /**
   * Whether the store has already been scanned for parks this process (see
   * {@link adoptPersistedParks}). Set only after a scan that actually
   * completed, so a boot-time DB outage retries instead of stranding them.
   */
  private parkAdoptionDone = false;
  /** The armed sweep interval (unref'd), when the engine opted in. */
  private quotaSweepTimer?: ReturnType<typeof setInterval>;
  /**
   * Enqueue-time tenant of each queued run. A Queued run starts LATER from
   * `resume`/`maybeStartNextQueued` — paths that run OFF any request's ambient
   * tenant context (e.g. fired from the PRECEDING run's completion), so the run
   * must re-establish ITS OWN enqueue-time tenant (not the triggering run's, not
   * undefined). Captured here in `enqueue` alongside the session, read back when
   * the deferred run starts. In-memory only — lost on restart, like the session.
   */
  private readonly queuedTenants = new Map<string, TenantContext | undefined>();
  /**
   * Projects with a run currently inside `startRun`'s async loading phase.
   * The run only becomes visible to `hasActiveProjectRun` after routing, so
   * this synchronous guard closes the window where two parallel enqueues (or
   * two simultaneous completions chaining the queue) would both start.
   */
  private readonly startingProjects = new Set<string>();
  /**
   * Projects whose crash/redeploy-orphaned runs have already been reconciled
   * this process. The boot sweep runs lazily, once per project, the
   * first time a tenant enqueues for it — RunStore exposes no all-tenants run
   * listing to drive a single global sweep, so this scopes it per project under
   * the request's RLS-scoped store. Set membership makes it idempotent.
   */
  private readonly sweptProjects = new Set<string>();
  private readonly glossaryProvider: GlossaryProvider;
  private readonly lqaGate: LqaGate;
  private readonly router: Router;
  private readonly moduleRegistry: Pick<ModuleRegistry, 'getModule' | 'createWithConfig'> &
    Partial<Pick<ModuleRegistry, 'getMetadata'>>;
  /** Injected Freeway bucket-source overrides (see {@link freewayBucketDeps}). */
  private readonly freewayOverrides: BucketSourceDeps;
  // Resolve the string store lazily so a later setStringStore() (e.g. per-test
  // injection) is honored even by the module-level singleton — a bare
  // `?? getStringStore()` constructor default would capture the store at import
  // time and defeat the test seam.
  private readonly _stringStore?: EngineStringStore;
  private get stringStore(): EngineStringStore {
    return this._stringStore ?? getStringStore();
  }
  // Resolve the project store lazily so a later setProjectStore() (e.g. per-test
  // injection) is honored even by the module-level singleton.
  private readonly _projectStore?: Pick<ProjectStore, 'loadProject'>;
  private get projectStore(): Pick<ProjectStore, 'loadProject'> {
    return this._projectStore ?? getProjectStore();
  }
  // Resolve the run store lazily so a later setRunStore() (e.g. per-test
  // injection) is honored even by the module-level singleton — a bare
  // `?? getRunStore()` constructor default would capture the store at import
  // time and defeat the test seam.
  private readonly _runStore?: RunStore;
  private get runStore(): RunStore {
    return this._runStore ?? getRunStore();
  }
  // Resolve the global-config store lazily so a later setGlobalConfigStore()
  // (e.g. per-test injection) is honored even by the module-level singleton.
  private readonly _globalConfigStore?: Pick<GlobalConfigStore, 'load'>;
  private get globalConfigStore(): Pick<GlobalConfigStore, 'load'> {
    return this._globalConfigStore ?? getGlobalConfigStore();
  }
  // Resolve the translation memory lazily so a later setTranslationMemory()
  // (e.g. per-test injection) is honored even by the module-level singleton —
  // a bare `?? getTranslationMemory()` constructor default would capture the
  // store at import time and defeat the test seam.
  private readonly _tmStore?: Pick<TranslationMemory, 'lookup' | 'record'>;
  private get tmStore(): Pick<TranslationMemory, 'lookup' | 'record'> {
    return this._tmStore ?? getTranslationMemory();
  }
  private readonly logger: LoggerLike;
  private readonly pricing: PricingProvider;
  private readonly retryBaseDelayMs: number;
  /** Injected persisted-park scan; defaults to the real storage helper. */
  private readonly _listParkedRuns?: typeof listQuotaParkedRuns;

  constructor(deps: TranslationEngineDeps = {}) {
    const concurrency = deps.concurrency ?? Number.parseInt(getTranslationConcurrency(), 10);
    this.governor = deps.freeway?.governor ?? rateGovernor;
    this.queue = new JobQueue(Number.isFinite(concurrency) && concurrency > 0 ? concurrency : 3, {
      governor: this.governor,
      governedConcurrency: (() => {
        const n = Number.parseInt(getFreewayMaxConcurrency(), 10);
        return Number.isFinite(n) && n > 0 ? n : 32;
      })(),
    });
    this.glossaryProvider = deps.glossaryProvider ?? defaultGlossaryProvider;
    this.lqaGate = deps.lqaGate ?? defaultLqaGate;
    this.router = deps.router ?? defaultRouter;
    this.moduleRegistry = deps.moduleRegistry ?? defaultModuleRegistry;
    this._stringStore = deps.stringStore;
    this._projectStore = deps.projectStore;
    this._runStore = deps.runStore;
    this._globalConfigStore = deps.globalConfigStore;
    this._tmStore = deps.tmStore;
    this.logger = deps.logger ?? defaultLogger;
    this.pricing = deps.pricing ?? defaultPricingProvider;
    this.retryBaseDelayMs = deps.retryBaseDelayMs ?? 1000;
    this._listParkedRuns = deps.listParkedRuns;
    this.freewayOverrides = deps.freeway ?? {};
    const sweepIntervalMs = deps.quotaSweepIntervalMs ?? 0;
    if (sweepIntervalMs > 0) {
      // unref'd: a pending tick must never hold the process (or a test worker)
      // open. Stoppable via stopQuotaSweep().
      this.quotaSweepTimer = setInterval(() => {
        // A tick must never surface as an unhandled rejection: per-run failures
        // are already caught inside, this only covers the pass itself.
        void this.sweepQuotaResumes().catch((err: unknown) => {
          this.logger.warn('translation:quota-sweep-failed', { error: toErrorMessage(err) });
        });
        // Freeway's rpm/tpm minute-cell retention piggybacks on this same
        // unconditional, process-wide 60s tick rather than a route hit —
        // this is the only invocation guaranteed to run regardless of
        // whether any user-facing route is ever called, so it's what
        // actually bounds freeway_usage's growth. maybeSweepExpiredFreewayWindows
        // already never throws (it catches internally and applies its own
        // multi-hour throttle so this doesn't add real DB work every tick),
        // but this mirrors the sweepQuotaResumes call above defensively so a
        // future change to that contract can't reintroduce an unhandled
        // rejection here.
        void maybeSweepExpiredFreewayWindows().catch((err: unknown) => {
          this.logger.warn('freeway:minute-sweep-failed', { error: toErrorMessage(err) });
        });
      }, sweepIntervalMs);
      this.quotaSweepTimer.unref?.();
    }
  }

  /** Disarm the quota sweep interval (idempotent). */
  stopQuotaSweep(): void {
    if (!this.quotaSweepTimer) return;
    clearInterval(this.quotaSweepTimer);
    this.quotaSweepTimer = undefined;
  }

  async enqueue(
    projectId: string,
    entryIds: string[],
    targetLanguages: string[],
    reTranslate = false,
    sessionId?: string,
    options: {
      queue?: boolean;
      referenceLanguage?: string;
      exampleEntryIds?: string[];
      pairs?: RunEntryLanguagePair[];
      disableMemory?: boolean;
      batchGrouping?: BatchGroupingDimension;
      ignoreBatchSizeLimit?: boolean;
      splitByModel?: boolean;
      customBatchSize?: number;
      /** Freeway-only per-run tier floor (2-4) — see {@link RunRequest.freewayMinTier}. */
      freewayMinTier?: number;
    } = {},
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    // Reconcile crash/redeploy-orphaned runs for this project once per process,
    // BEFORE the capacity check so freed slots are counted. Then evict
    // long-terminal runs from the in-memory maps so the O(n) enqueue scans below
    // (hasActiveProjectRun / hasQueuedProjectRun) and memory stay bounded over the
    // process lifetime.
    await this.sweepOrphanedProjectRuns(projectId);
    this.evictTerminalRuns();
    // Per-tenant run-concurrency cap: refuse before creating the run when the
    // tenant is already at MAX_CONCURRENT_RUNS_PER_TENANT (→ 429). No-op when
    // the cap is unset (single-user/local unchanged).
    await assertRunCapacity(this.runStore);
    const runId = randomUUID();
    const request: RunRequest = {
      entryIds,
      targetLanguages,
      reTranslate,
      ...(options.referenceLanguage ? { referenceLanguage: options.referenceLanguage } : {}),
      ...(options.exampleEntryIds?.length ? { exampleEntryIds: options.exampleEntryIds } : {}),
      ...(options.pairs ? { pairs: options.pairs } : {}),
      ...(options.disableMemory ? { disableMemory: true } : {}),
      ...(options.batchGrouping !== undefined ? { batchGrouping: options.batchGrouping } : {}),
      ...(options.ignoreBatchSizeLimit !== undefined
        ? { ignoreBatchSizeLimit: options.ignoreBatchSizeLimit }
        : {}),
      ...(options.splitByModel ? { splitByModel: true } : {}),
      ...(options.customBatchSize !== undefined
        ? { customBatchSize: options.customBatchSize }
        : {}),
      ...(options.freewayMinTier !== undefined ? { freewayMinTier: options.freewayMinTier } : {}),
    };

    // Per-project run queue: starting a run while one is in progress (or
    // while earlier runs are still waiting) queues it instead. Routing is
    // deliberately deferred to dequeue time — module configs and routing
    // rules may change while the run waits.
    if (
      this.hasActiveProjectRun(projectId) ||
      this.hasQueuedProjectRun(projectId) ||
      this.startingProjects.has(projectId)
    ) {
      const status: RunStatus = {
        runId,
        projectId,
        createdBy: getCurrentTenant()?.userId,
        status: RunStatusCode.Queued,
        total: 0,
        completed: 0,
        failed: 0,
        startedAt: Date.now(),
        errors: [],
        request,
        queuePosition: this.nextQueuePosition(projectId),
      };
      this.runs.set(runId, status);
      this.queuedSessions.set(runId, sessionId);
      // Stash the enqueue-time tenant so the deferred start re-establishes
      // THIS run's tenant (see queuedTenants / startRun).
      this.queuedTenants.set(runId, getCurrentTenant());
      await this.runStore.updateRun(projectId, status);
      this.logger.info('translation:run-queued', {
        runId,
        projectId,
        queuePosition: status.queuePosition,
        explicitQueueRequest: options.queue === true,
      });
      return { runId, total: 0, status: RunStatusCode.Queued };
    }

    return this.startRun(
      runId,
      projectId,
      request,
      sessionId,
      undefined,
      false,
      getCurrentTenant(),
    );
  }

  /**
   * Re-attempts exactly the (entry, language) pairs that errored in a prior run,
   * folding the results back INTO that same run rather than spawning a new one.
   * The re-attempted pairs are moved back to "pending" (their prior error
   * records dropped and the failed tally reduced) while the run's original
   * `total`, `completed`, accumulated usage, and persisted `request` are
   * preserved — so the run stays a single judgeable unit and repeated retries
   * don't multiply into per-retry runs for AI review to wade through. A pair is
   * re-attempted even if it now has stale text (forced via `reTranslate`), but not
   * if somebody else has written it since: then it leaves the run. The source
   * run's reference language and batch settings (`batchGrouping`,
   * `customBatchSize`, `ignoreBatchSizeLimit`) are reused, so by default a
   * retry re-sends the failed pairs at the SAME batch size the original run
   * used — no automatic shrinking. The provider modules no longer auto-split a
   * failing batch into smaller pieces (see core.ts/copilot
   * `sameLanguageBatch`/`dispatchBatch`); this retry path is how the user
   * re-attempts a failed batch, at the same size unless they change the
   * project/workspace batch setting themselves first.
   *
   * A CANCELLED source is retryable too — a run auto-cancels when a provider
   * rejects the credential, so "cancelled with failures" is the ordinary state
   * a user retries from — and so is one that a restart of the server ended. One
   * exception to the "original total preserved" rule applies there: the pairs
   * that were still pending or waiting were dropped without ever being counted,
   * so the run's total is rebased onto what it actually accounted for plus the
   * re-attempts. Otherwise the re-dispatched run could never reach a terminal
   * state again and would hold the project's queue open.
   *
   * Returns null when the run is unknown, is not in a terminal state (an
   * in-progress or queued run is left untouched), or recorded no retryable
   * failures.
   */
  async retryFailed(
    projectId: string,
    runId: string,
    sessionId?: string,
  ): Promise<{ runId: string; total: number; status: RunStatusCode } | null> {
    const source = this.runs.get(runId) ?? (await this.runStore.getRun(projectId, runId));
    if (!source) return null;

    // Only a terminal run can be retried in place; re-entering a run that is
    // still running/paused/queued would corrupt its live accounting.
    if (
      source.status === RunStatusCode.Running ||
      source.status === RunStatusCode.Paused ||
      source.status === RunStatusCode.Queued
    ) {
      return null;
    }

    const retryRequest = this.failedRetryRequest(source);
    if (!retryRequest) return null;

    // A retry is a new decision to spend on the failed entries, even though
    // retries retain the original run's identity and accumulated history.
    delete source.belowTargetAccepted;
    // What was still waiting when the run was stopped isn't part of it any more.
    delete source.waitingForQuota;
    delete source.pendingCorrections;
    delete source.correctionPhase;

    // Make the source run the live in-memory record we mutate (it may have come
    // from disk after a restart), then re-run it in place.
    this.runs.set(runId, source);

    // Per-project run guard: a retry must not jump ahead of an active/starting
    // run (that would break the one-active-run-per-project invariant and wipe the
    // live run's rate-limiter backoff via startRun's resetRateLimiters), nor sit
    // ahead of earlier-queued runs. Defer it into the queue instead. Its failures
    // tell {@link startQueuedRun} that it is a retry, and of which pairs.
    if (
      this.hasActiveProjectRun(projectId) ||
      this.hasQueuedProjectRun(projectId) ||
      this.startingProjects.has(projectId)
    ) {
      source.status = RunStatusCode.Queued;
      // A fresh attempt: drop the previous stop's cause (see startRun).
      delete source.stopCause;
      source.queuePosition = this.nextQueuePosition(projectId);
      this.queuedSessions.set(runId, sessionId);
      this.queuedTenants.set(runId, getCurrentTenant());
      await this.runStore.updateRun(projectId, source);
      this.logger.info('translation:retry-queued', {
        runId,
        projectId,
        queuePosition: source.queuePosition,
      });
      return { runId, total: source.total, status: RunStatusCode.Queued };
    }

    return this.startRun(
      runId,
      projectId,
      retryRequest,
      sessionId,
      source,
      true,
      // Retry runs on the request thread — re-establish the active tenant
      // around startRunInner (a harmless re-entry of the same context).
      getCurrentTenant(),
    );
  }

  /**
   * The dispatch request of a retry, if a run has retryable failures: restricts
   * the pass to exactly the failed pairs and forces re-translation. The run's
   * persisted `request` (its full original scope) is deliberately NOT
   * overwritten, so AI review keeps re-deriving and judging the whole run.
   */
  private failedRetryRequest({ errors, request }: RunStatus): RunRequest | undefined {
    const pairs = new Map<string, RunEntryLanguagePair>();
    for (const { stringId, targetLang, found } of errors) {
      if (!stringId || !targetLang) continue;
      const key = detailKey(stringId, targetLang);
      if (pairs.has(key)) continue;
      pairs.set(key, {
        entryId: stringId,
        targetLanguage: targetLang,
        ...(found !== undefined ? { found } : {}),
      });
    }
    if (pairs.size === 0) return undefined;
    return {
      entryIds: [...new Set([...pairs.values()].map((pair) => pair.entryId))],
      targetLanguages: [...new Set([...pairs.values()].map((pair) => pair.targetLanguage))],
      reTranslate: true,
      pairs: [...pairs.values()],
      ...(request?.referenceLanguage ? { referenceLanguage: request.referenceLanguage } : {}),
      ...(request?.exampleEntryIds?.length ? { exampleEntryIds: request.exampleEntryIds } : {}),
      ...(request?.batchGrouping !== undefined ? { batchGrouping: request.batchGrouping } : {}),
      ...(request?.customBatchSize !== undefined
        ? { customBatchSize: request.customBatchSize }
        : {}),
      ...(request?.ignoreBatchSizeLimit !== undefined
        ? { ignoreBatchSizeLimit: request.ignoreBatchSizeLimit }
        : {}),
    };
  }

  /**
   * Approves the given (entry, target language) translations. This is the ONLY
   * path that writes to the (global) translation memory — translations are no
   * longer auto-recorded during a run, so the memory holds only human-approved
   * variants. For each pair it:
   *   1. marks the translation `reviewed` and clears `needsReview`, and
   *   2. records the approved text to the TM in masked form, re-deriving the
   *      mask (M17) and context fingerprint (M7 routing → promptOptions) exactly
   *      as the engine would at translation time.
   *
   * Pairs without a stored translation are skipped. The TM write is skipped for
   * projects whose match policy is `disabled`, and is best-effort: a failed
   * write is logged but never undoes the review-status update. Returns the
   * number of pairs approved. Needs no vault session (no LLM calls).
   *
   * `remember: false` keeps the texts out of the memory, which spans all
   * projects of a person. For callers that may only touch this one.
   *
   * `approvedIn` is the run of the agent that approves the texts. Without it,
   * they count as approved by a person.
   *
   * `onlyIf` gets each text as it is stored right before it is approved, and
   * one it returns `false` for stays as it is.
   */
  async approveTranslations<Pair extends RunEntryLanguagePair>(
    projectId: string,
    pairs: Pair[],
    {
      remember = true,
      approvedIn,
      onlyIf,
    }: {
      remember?: boolean;
      approvedIn?: string;
      onlyIf?: (pair: Pair, current: TranslationRecord) => boolean;
    } = {},
  ): Promise<{ approved: number }> {
    const project = await this.projectStore.loadProject(projectId);
    const tmPolicy: TmMatchPolicy = project.tmPolicy ?? 'disabled';
    const entries = await this.stringStore.load(projectId);
    const byId = new Map(entries.map((e) => [e.id, e]));

    // Mark reviewed (idempotent — re-approving simply re-affirms and re-records).
    // STATUS-ONLY: `entries` is a snapshot, so passing its records on could restore
    // stale text (and history-fold the current text) if a concurrent edit landed
    // since. The current stored text survives, and the TM gets that one below.
    const approvals = pairs
      .filter(({ entryId, targetLanguage: l }) => byId.get(entryId)?.translations[l]?.text)
      .map((pair) => ({
        entryId: pair.entryId,
        targetLanguage: pair.targetLanguage,
        patch: {
          status: 'reviewed' as const,
          needsReview: false,
          ...(approvedIn && { approvedIn }),
        },
        onlyIf: (current: TranslationRecord) => onlyIf?.(pair, current) ?? true,
      }));
    const flipped = await this.stringStore.setTranslationStatuses(projectId, approvals);
    if (!remember || tmPolicy === 'disabled') return { approved: flipped.size };

    // Resolve this tenant's effective routing once (owner→project rules,
    // collaborator→their collab doc) and thread it through this flow.
    const rules = await resolveRoutingRules(project);
    const availableModules = this.deriveAvailableModuleIds(rules);
    // Keyed by the run path's own `glossaryEntryKey` (see fetchGlossariesForBatch):
    // one approve request carries the whole selection x every batch target
    // language, and `glossaryProvider` is a multi-query read whose every
    // statement is its own tenant transaction.
    const constantTermsByKey = new Map<string, GlossaryTerm[]>();
    for (const [{ entryId, targetLanguage }, { translations }] of flipped) {
      const entry = byId.get(entryId)!;
      const currentRecord = translations[targetLanguage]!;
      try {
        const decision = this.router.route(entry, targetLanguage, rules, availableModules);
        const glossaryKey = this.glossaryEntryKey(targetLanguage, entry);
        let constantTerms = constantTermsByKey.get(glossaryKey);
        if (constantTerms === undefined) {
          const glossary = await this.glossaryProvider(projectId, targetLanguage, entry);
          constantTerms = glossary.filter((term) => term.constant);
          constantTermsByKey.set(glossaryKey, constantTerms);
        }
        // Mask source and approved text jointly so the stored translation carries
        // SOURCE-plan slot ids — the ids the engine restores against at apply time.
        // Masking them independently numbers ids by each text's own token order, so
        // a human variant that reorders indexed tokens would restore them swapped.
        // Use the CURRENT text (`currentRecord.text`), not the snapshot, so a
        // mid-review edit isn't recorded to the TM as the stale variant.
        const remapped = maskApprovedForMemory(
          entry.sourceText,
          currentRecord.text,
          constantTerms,
          {
            runtimePlaceholders: entry.collection === 'client',
          },
        );
        if (!remapped) {
          this.logger.warn('translation:tm-approve-skip-token-mismatch', {
            entryId,
            targetLanguage,
          });
          continue;
        }
        const { maskedSource, maskedTranslation } = remapped;
        await this.tmStore.record({
          maskedSource,
          targetLanguage,
          translatedText: maskedTranslation,
          moduleId: currentRecord.moduleId,
          // Human approval is the authority here: store the variant as usable
          // regardless of the original automated LQA verdict.
          lqaPassed: true,
          fingerprint: buildTmFingerprint(entry, decision.promptOptions),
        });
      } catch (err) {
        this.logger.warn('translation:tm-approve-write-failed', {
          entryId,
          targetLanguage,
          error: err instanceof Error ? err.message : `${err}`,
        });
      }
    }
    return { approved: flipped.size };
  }

  /**
   * Dry-run translation-memory preview: for the given (entry × targetLanguage)
   * pairs, runs the SAME masking + `tmStore.lookup()` the engine performs in a
   * real run (M17 mask → M7 routing fingerprint → M23 lookup) WITHOUT
   * translating, persisting, or queuing anything. Returns how many pairs would
   * auto-apply a stored variant from memory (i.e. `autoApply !== null`) and the
   * total number of pairs considered.
   *
   * Source-language pairs and pairs whose source short-circuits (trivial matcher
   * or fully-masked) are excluded from `total` exactly as the engine excludes
   * them from the TM consult — so the count reflects what a real run would do.
   * The project's stored `tmPolicy` is honoured (a `disabled` project always
   * reports 0). No vault session needed (no LLM calls).
   *
   * Bounded twice, because the scope is whatever the user selected ("select
   * all filtered" times every target language) for a number that is only a
   * hint on a dialog: the glossary is resolved through the same per-(target
   * language, assigned-glossary set) memo the real run path uses (see
   * {@link fetchGlossariesForBatch}), since `glossaryProvider` is a
   * multi-query read whose every statement is its own tenant transaction; and
   * at most {@link TranslationEngine.MEMORY_PREVIEW_MAX_PAIRS} pairs are
   * evaluated at all.
   */
  async memoryPreview(
    projectId: string,
    entryIds: string[],
    targetLanguages: string[],
  ): Promise<{ memoryCount: number; total: number }> {
    const project = await this.projectStore.loadProject(projectId);
    const tmPolicy: TmMatchPolicy = project.tmPolicy ?? 'disabled';
    // This tenant's effective routing (owner→project, collaborator→collab doc).
    const rules = await resolveRoutingRules(project);
    const availableModules = this.deriveAvailableModuleIds(rules);
    const allEntries = await this.stringStore.load(projectId);
    const wanted = new Set(entryIds);
    // `ignored` entries never reach a real run (see startRunInner) — excluded
    // here too so the preview's total matches what a real run would consider.
    const entries = allEntries.filter((e) => wanted.has(e.id) && !isExcludedFromTranslation(e));

    // Keyed by the run path's own `glossaryEntryKey`: for a fixed project that
    // key already captures everything the provider varies on — target language
    // plus the entry's `assignedGlossaryIds`, with entries that have none
    // sharing the project-wide `forcedGlossaryIds` bucket.
    const constantTermsByKey = new Map<string, GlossaryTerm[]>();

    let memoryCount = 0;
    let total = 0;
    // Pairs the scan actually looked at, including the ones excluded below:
    // excluding a pair costs the same masking work as counting one, so both
    // draw on the same budget.
    let considered = 0;
    let truncated = false;
    for (const entry of entries) {
      if (truncated) break;
      for (const targetLanguage of targetLanguages) {
        if (targetLanguage === project.sourceLanguage) continue;
        if (considered >= TranslationEngine.MEMORY_PREVIEW_MAX_PAIRS) {
          truncated = true;
          break;
        }
        considered++;

        // Trivial matchers short-circuit before the TM consult — exclude them.
        if (runTrivialMatchers(entry.sourceText, project.sourceLanguage, targetLanguage) !== null) {
          continue;
        }

        const decision = this.router.route(entry, targetLanguage, rules, availableModules);
        const glossaryKey = this.glossaryEntryKey(targetLanguage, entry);
        let constantTerms = constantTermsByKey.get(glossaryKey);
        if (constantTerms === undefined) {
          const glossary = await this.glossaryProvider(projectId, targetLanguage, entry);
          constantTerms = glossary.filter((term) => term.constant);
          constantTermsByKey.set(glossaryKey, constantTerms);
        }
        const { masked, trivial } = maskText(entry.sourceText, constantTerms, {
          runtimePlaceholders: entry.collection === 'client',
        });
        // Fully-masked entries are produced locally and never consult the TM.
        if (trivial) continue;

        total++;
        const tmFingerprint = buildTmFingerprint(entry, decision.promptOptions);
        const lookup = await this.tmLookupSafe(
          masked,
          targetLanguage,
          tmFingerprint,
          tmPolicy,
          entry,
        );
        if (lookup.autoApply !== null) memoryCount++;
      }
    }
    if (truncated) {
      // Logged, never signalled to the caller: the response shape is part of
      // the route contract and both callers read nothing but `memoryCount`.
      this.logger.warn('translation:memory-preview-truncated', {
        projectId,
        limit: TranslationEngine.MEMORY_PREVIEW_MAX_PAIRS,
        entries: entries.length,
        targetLanguages: targetLanguages.length,
      });
    }
    return { memoryCount, total };
  }

  /**
   * Dry-run routing check: which of `targetLanguages` would produce nothing but
   * `no-route` failures if this request were started as a run.
   *
   * The pair filter below MIRRORS {@link startRunInner}'s decision loop — same
   * `isExcludedFromTranslation` exclusion, same source-language skip, same `pairs`
   * allow-set, same `needsTranslation` gate — because a pre-flight that
   * disagrees with the run it guards is worse than no pre-flight at all.
   * Routing itself happens BEFORE trivial matchers and the TM consult in a real
   * run, so an unroutable pair fails with `no-route` even when its source would
   * have been produced locally; this check therefore needs neither.
   *
   * A language is reported only when it produced at least one pair AND every
   * pair routed nowhere. A language with zero pairs (everything already
   * translated without `reTranslate`) is a no-op, not a failure, and must never
   * block the request. `pseudo-test` can never be reported: M7 binds it to the
   * pseudo module with no rule.
   *
   * Needs no vault session — no LLM calls, no persistence, no queuing.
   */
  async preflightRouting(
    projectId: string,
    entryIds: string[],
    targetLanguages: string[],
    opts: { reTranslate?: boolean; pairs?: RunEntryLanguagePair[] } = {},
  ): Promise<{ unroutableLanguages: string[] }> {
    const project = await this.projectStore.loadProject(projectId);
    // This tenant's effective routing (owner→project, collaborator→collab doc).
    const rules = await resolveRoutingRules(project);
    const availableModules = this.deriveAvailableModuleIds(rules);
    const allEntries = await this.stringStore.load(projectId);
    const wanted = new Set(entryIds);
    const entries = allEntries.filter((e) => wanted.has(e.id) && !isExcludedFromTranslation(e));
    const reTranslate = opts.reTranslate ?? false;
    const pairAllow = opts.pairs
      ? new Set(opts.pairs.map((p) => `${p.entryId}\0${p.targetLanguage}`))
      : null;

    const unroutableLanguages: string[] = [];
    const nextTurn = takeTurns();
    for (const targetLanguage of targetLanguages) {
      if (targetLanguage === project.sourceLanguage) continue;
      let considered = 0;
      let routable = false;
      for (const entry of entries) {
        await nextTurn();
        if (pairAllow && !pairAllow.has(`${entry.id}\0${targetLanguage}`)) continue;
        if (!needsTranslation(entry, targetLanguage, reTranslate)) continue;
        considered++;
        if (this.router.route(entry, targetLanguage, rules, availableModules).moduleId !== null) {
          routable = true;
          break;
        }
      }
      if (considered > 0 && !routable) unroutableLanguages.push(targetLanguage);
    }
    return { unroutableLanguages };
  }

  /**
   * Dry-run "which local Ollama models would this run touch" preview: routes
   * every (entry × targetLanguage) pair exactly as {@link startRunInner} does,
   * resolves each routed instance's `baseURL` and effective model
   * (`modelOverride ?? instanceConfig.model`), keeps only the instances whose
   * baseURL points at a local Ollama endpoint, and returns the DISTINCT set —
   * deduplicated by (baseURL, model). Used by the Translate dialog to decide
   * whether to offer the "run one local model at a time" option (only shown
   * when ≥2 distinct local models are affected).
   *
   * Returns `[]` cleanly when nothing routes to a local Ollama model (or only
   * one does). Honours `reTranslate` like a real run does NOT — the preview
   * deliberately considers every requested pair (the dialog already scopes the
   * entry list), so the split decision matches the worst case. No vault session
   * needed (no LLM calls, no persistence, no queuing).
   */
  async localModelPreview(
    projectId: string,
    entryIds: string[],
    targetLanguages: string[],
  ): Promise<
    Array<{ instanceId: string; baseURL: string; model: string; endpointType: EndpointType }>
  > {
    const project = await this.projectStore.loadProject(projectId);
    const global = await this.globalConfigStore.load();
    const projectEntries = project.moduleConfigs as Record<
      string,
      ProjectModuleConfigEntry | undefined
    >;
    // This tenant's effective routing (owner→project, collaborator→collab doc).
    const rules = await resolveRoutingRules(project);
    const availableModules = this.deriveAvailableModuleIds(rules);
    const allEntries = await this.stringStore.load(projectId);
    const wanted = new Set(entryIds);
    // `ignored` entries never reach a real run (see startRunInner) — excluded
    // here too so this preview's routed set matches startRunInner's exactly.
    const entries = allEntries.filter((e) => wanted.has(e.id) && !isExcludedFromTranslation(e));

    // Dedupe by (baseURL, model): the same instance configured with a
    // per-rule modelOverride counts as a distinct local model phase.
    const byKey = new Map<
      string,
      { instanceId: string; baseURL: string; model: string; endpointType: EndpointType }
    >();
    const nextTurn = takeTurns();
    for (const entry of entries) {
      await nextTurn();
      for (const targetLanguage of targetLanguages) {
        if (targetLanguage === project.sourceLanguage) continue;
        const decision = this.router.route(entry, targetLanguage, rules, availableModules);
        if (decision.moduleId === null) continue;
        const local = this.resolveLocalModel(decision, global, projectEntries);
        if (!local) continue;
        byKey.set(`${local.baseURL}\0${local.model}`, local);
      }
    }
    return [...byKey.values()];
  }

  /**
   * Resolve the (baseURL, effective model, endpoint kind) a routed decision
   * would run against, but ONLY when it is a local endpoint — Ollama or LM
   * Studio (both support unload-between-models); a generic/`unknown` endpoint
   * returns null. The endpoint kind comes from the explicit `endpointType`
   * config (falling back to the baseURL heuristic). The effective model is the
   * rule's `modelOverride` if set, else the instance's configured `model`.
   * Shared by {@link localModelPreview} and the split-by-model run partitioning
   * so both classify identically.
   */
  private resolveLocalModel(
    decision: RoutingDecision,
    global: GlobalConfig,
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>,
  ): { instanceId: string; baseURL: string; model: string; endpointType: EndpointType } | null {
    if (decision.moduleId === null) return null;
    const effective = resolveEffectiveModuleConfig(
      decision.moduleId,
      global,
      projectEntries[decision.moduleId],
    );
    const baseURL = effective.config.baseURL;
    if (typeof baseURL !== 'string' || !baseURL) return null;
    const endpointType = resolveEndpointType({
      endpointType: effective.config.endpointType,
      baseURL,
    });
    if (endpointType === 'unknown') return null;
    const configModel = typeof effective.config.model === 'string' ? effective.config.model : '';
    const model = decision.modelOverride ?? configModel;
    return { instanceId: decision.moduleId, baseURL, model, endpointType };
  }

  /**
   * Ad-hoc, NON-persisting "back-translation" preview. Translates an arbitrary
   * piece of text from one language to another and returns the result without
   * touching the StringStore, the run queue, or translation memory. Used by the
   * Review tab to show a reference back-translation of the current target text
   * into the source language; the result is display-only and is never written
   * onto any entry.
   *
   * The module is picked with the same Router/config resolution the engine uses
   * for real jobs (so the user's routing rules and module settings apply), but
   * the source/target are swapped and nothing is saved.
   */
  async previewTranslate(
    projectId: string,
    entryId: string,
    sourceText: string,
    sourceLanguage: string,
    targetLanguage: string,
    sessionId: string | undefined,
  ): Promise<{ text: string; moduleId: string }> {
    const project = await this.projectStore.loadProject(projectId);
    const allEntries = await this.stringStore.load(projectId);
    const entry = allEntries.find((e) => e.id === entryId);
    if (!entry) {
      throw new PreviewNotPossibleError(`entry-not-found: ${entryId}`);
    }
    // `ignored` entries are excluded from every AI dispatch — this reference
    // preview calls a real module.translate(), same as a real run.
    if (isExcludedFromAi(entry)) {
      throw new PreviewNotPossibleError(`entry-ignored: ${entryId}`);
    }
    if (entry.needsTranslation === false) {
      throw new PreviewNotPossibleError(`entry-not-translatable: ${entryId}`);
    }

    const global = await this.globalConfigStore.load();
    const projectEntries = project.moduleConfigs as Record<
      string,
      ProjectModuleConfigEntry | undefined
    >;

    // Routing rules are configured around real target languages and typically
    // exclude the project's source language, so routing for the back-translation
    // direction often yields no module. Try routing first (to honour any rule
    // the user did set up), then fall back to any enabled module so the
    // reference is still produced.
    // This tenant's effective routing (owner→project, collaborator→collab doc).
    const rules = await resolveRoutingRules(project);
    const decision = this.router.route(
      entry,
      targetLanguage,
      rules,
      this.deriveAvailableModuleIds(rules),
    );
    const routedEffective =
      decision.moduleId !== null
        ? resolveEffectiveModuleConfig(decision.moduleId, global, projectEntries[decision.moduleId])
        : null;
    const routedEnabled =
      routedEffective !== null && routedEffective.enabled && routedEffective.active !== false;
    const moduleId = routedEnabled
      ? (decision.moduleId as string)
      : this.firstEnabledModuleId(global, projectEntries);
    if (!moduleId) {
      throw new PreviewNotPossibleError('no-enabled-module');
    }

    const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntries[moduleId]);

    const moduleLog = (
      level: 'info' | 'warn' | 'error',
      message: string,
      metadata?: Record<string, unknown>,
    ) => this.logger[level](message, metadata);

    // Rule-level model/effort overrides only apply when we actually used the
    // routed module; the fallback module runs with its own configured settings.
    const ruleOverrides: Record<string, unknown> = {};
    if (routedEnabled) {
      if (decision.modelOverride) ruleOverrides.model = decision.modelOverride;
      if (decision.reasoningEffortOverride)
        ruleOverrides.reasoningEffort = decision.reasoningEffortOverride;
    }

    const module = this.moduleRegistry.createWithConfig(
      moduleId,
      {
        ...effective.config,
        ...this.rateLimitConfig(global),
        ...ruleOverrides,
        log: moduleLog,
      },
      sessionId,
    );
    if (!module) {
      throw new PreviewNotPossibleError('module-not-found');
    }

    // Deliberately bypass masking, glossary, and translation memory: this is a
    // throwaway reference translation, not a stored result, so the simplest
    // possible single job keeps it cheap and side-effect free. The counterpart
    // pair map is skipped here (empty Map) — a preview only needs its own byte
    // budget, not another entry's stored translation.
    const previewAchievement = routedEnabled
      ? buildAchievementPromptContext(entry, targetLanguage, project, new Map())
      : undefined;
    const job: TranslationJob = {
      entryId: entry.id,
      sourceText,
      sourceLanguage,
      targetLanguage,
      glossary: [],
      glossaryId: 'project',
      ...(routedEnabled
        ? {
            promptOptions: previewAchievement
              ? {
                  ...effectivePromptOptions(entry, decision.promptOptions),
                  achievement: previewAchievement,
                }
              : effectivePromptOptions(entry, decision.promptOptions),
          }
        : {}),
      context: entry.context,
    };
    const [result] = await module.translate([job]);
    if (result?.error) {
      // An actual provider/module failure (rate-limit, auth, malformed output,
      // network) is not a user-actionable "cannot produce a reference"
      // condition — let it surface as a generic 500 (redacted body), preserving
      // the original route behavior. Only the structural conditions below are
      // mapped to 422.
      throw new Error(result.error);
    }
    if (!result || !result.translatedText) {
      throw new PreviewNotPossibleError('translation-failed');
    }
    return { text: result.translatedText, moduleId };
  }

  /**
   * First module that is enabled-and-active for this project, considering both
   * project overrides and global config. Used as the back-translation fallback
   * when no routing rule matches the requested direction.
   */
  private firstEnabledModuleId(
    global: GlobalConfig,
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>,
  ): string | undefined {
    const candidateIds = new Set<string>([
      ...Object.keys(global.moduleConfigs),
      ...Object.keys(projectEntries),
    ]);
    for (const id of candidateIds) {
      const effective = resolveEffectiveModuleConfig(id, global, projectEntries[id]);
      if (effective.enabled && effective.active !== false && this.moduleRegistry.getModule(id)) {
        return id;
      }
    }
    return undefined;
  }

  /**
   * Route the request and dispatch its jobs. `existing` is supplied when a
   * previously queued run is being started; its RunStatus object is mutated
   * in place so pollers holding the runId observe the transition.
   */
  private async startRun(
    runId: string,
    projectId: string,
    request: RunRequest,
    sessionId: string | undefined,
    existing?: RunStatus,
    retry = false,
    // The enqueue-time tenant. `startRunInner` reads/writes the project,
    // strings, run, and TM stores AND kicks off its JobQueue tasks synchronously
    // — re-establishing the tenant around the WHOLE call scopes every one of
    // those (the queued task continuations inherit it via AsyncLocalStorage). The
    // immediate paths (`enqueue`/`retryFailed`) pass the still-active request
    // tenant (a harmless re-entry of the same context); the deferred paths
    // (`resume`/`maybeStartNextQueued`), which run off any request context, pass
    // the run's OWN tenant captured at enqueue — without this they would inherit
    // the triggering run's context (or none) and write under the wrong tenant.
    tenant?: TenantContext,
    // Forces every decision of this pass onto ONE module, replacing whatever
    // the routing rules chose (see {@link resumeWithModule}). Absent for every
    // normal dispatch.
    moduleOverride?: string,
    quotaResume = false,
    // Re-dispatch of due parked pairs into a run that is still Running (see
    // {@link redispatchDueParks}): sibling tasks are live, so run-level setup
    // (rate-limiter reset, abort controller, details hydration) is skipped.
    midRun?: MidRunStart,
  ): Promise<{ runId: string; total: number; status: RunStatusCode; skipped?: true }> {
    if (midRun) {
      const midInner = async () => {
        try {
          return await this.startRunInner(
            runId,
            projectId,
            request,
            sessionId,
            existing,
            retry,
            moduleOverride,
            quotaResume,
            midRun,
          );
        } catch (err) {
          await this.failUndispatchedRun(runId, projectId);
          throw err;
        }
      };
      return await (tenant ? runWithTenant(tenant, midInner) : midInner());
    }
    // A fresh run should not inherit rate-limiter backoff state earned by a
    // previous, unrelated run against the same provider.
    resetRateLimiters();
    this.startingProjects.add(projectId);
    try {
      // The failure cleanup sits INSIDE the tenant scope: it writes the run
      // store, which is RLS-scoped exactly like every other write this start
      // makes.
      const inner = async () => {
        try {
          return await this.startRunInner(
            runId,
            projectId,
            request,
            sessionId,
            existing,
            retry,
            moduleOverride,
            quotaResume,
          );
        } catch (err) {
          await this.failUndispatchedRun(runId, projectId);
          throw err;
        }
      };
      return await (tenant ? runWithTenant(tenant, inner) : inner());
    } finally {
      this.startingProjects.delete(projectId);
      // A run whose jobs finish *inside* this start window (e.g. an instant
      // module reply) reaches finalize -> startNextQueued() while
      // `startingProjects` still guards this project, so that drain no-ops and
      // the NEXT queued run is stranded (observed with 2+ queued runs draining
      // back-to-back behind a held run; a targeted e2e spec reproduces it).
      // Re-drain once the guard has cleared. maybeStartNextQueued is a no-op
      // when a run is active or already starting, so this is safe and
      // idempotent for the normal (slow-module) path.
      this.startNextQueued(projectId);
    }
  }

  /**
   * Settle a start that threw before any dispatch task was queued.
   * {@link startRunInner} registers the run `Running` ahead of several awaits
   * (details hydration, the run-store write, the global-config load, freeway
   * resolution), so a transient fault in that window would otherwise leave the
   * run Running with nothing to advance it: {@link hasActiveProjectRun} stays
   * true for the life of the process and every later run for the project queues
   * behind it. The deferred path compensates in {@link maybeStartNextQueued};
   * this covers the immediate ones.
   *
   * Strictly the PRE-DISPATCH window: once the settled deferred is armed, tasks
   * are in flight and own the run's terminal transition. The run is left in the
   * in-memory maps like any other failed run (evicted on the normal grace
   * schedule) rather than forgotten, so a caller that rolls back its own state
   * afterwards — {@link restoreQuotaPark} — still finds the run and its captured
   * session/tenant.
   */
  private async failUndispatchedRun(runId: string, projectId: string): Promise<void> {
    if (this.tracker.isArmed(runId)) return;
    const status = this.runs.get(runId);
    if (!status || status.status !== RunStatusCode.Running) return;
    status.status = RunStatusCode.Failed;
    status.finishedAt = Date.now();
    this.logger.warn('translation:start-aborted', { runId, projectId });
    await this.runStore.updateRun(projectId, status).catch((err: unknown) => {
      this.logger.warn('translation:start-abort-persist-failed', {
        runId,
        error: toErrorMessage(err),
      });
    });
  }

  private async startRunInner(
    runId: string,
    projectId: string,
    request: RunRequest,
    sessionId: string | undefined,
    existing?: RunStatus,
    retry = false,
    moduleOverride?: string,
    quotaResume = false,
    midRun?: MidRunStart,
  ): Promise<{ runId: string; total: number; status: RunStatusCode; skipped?: true }> {
    const {
      entryIds,
      targetLanguages,
      reTranslate,
      referenceLanguage,
      exampleEntryIds,
      pairs,
      disableMemory,
    } = request;
    // The status this start BEGAN with, captured before the first await so it
    // is synchronous with the caller's decision to start. The cancel guard
    // below must fire on a Cancelled TRANSITION across the awaits, not on a
    // caller that deliberately hands us an already-Cancelled run.
    const startedCancelled = existing?.status === RunStatusCode.Cancelled;
    // Cancel-vs-dequeue race: if a Queued run is cancelled at the exact
    // moment maybeStartNextQueued has picked it (see startQueuedRun) but not
    // yet flipped it Running, `cancel` sets the shared `existing` status
    // object Cancelled. Without a guard, this path would then resurrect it to
    // Running (below) and re-run the whole run — double billing. The guard is
    // placed AFTER the awaits below, immediately before the Running flip, so it
    // catches a cancel landing during any of loadProject / stringStore.load /
    // resolveRoutingRules (there is no await between the guard and the flip, so
    // the check→flip is atomic w.r.t. a concurrent cancel).
    const project = await this.projectStore.loadProject(projectId);
    const allEntries = await this.stringStore.load(projectId);
    // One-per-run index of achievement-linked entries (keyed by achievementId),
    // so each job can attach its counterpart's source + usable translation.
    const achievementPairMap = buildAchievementPairMap(allEntries);
    const wanted = new Set(entryIds);
    // Translate-with-examples: resolve the requested example entries ONCE per
    // run into per-language pairs. `wanted` doubles as the overlap exclusion —
    // an entry being translated must not anchor itself.
    const examplesByLanguage = buildExamplesByLanguage(
      allEntries,
      exampleEntryIds,
      wanted,
      targetLanguages,
    );
    if (exampleEntryIds?.length) {
      this.logger.info('translation:examples-resolved', {
        runId,
        projectId,
        requested: exampleEntryIds.length,
        resolvedLanguages: examplesByLanguage ? [...examplesByLanguage.keys()] : [],
      });
    }
    // Entries in their stored (import) order. Related-entry batch grouping (by
    // glossary/category) is applied later in groupDecisions; the word-similarity
    // pre-sort (reviewSortIndex) is now a UI-only display sort, not a batch input.
    // `ignored` entries are excluded from every AI dispatch, translation included,
    // and a run leaves rows marked as not needing translation alone.
    const entries = allEntries.filter((e) => wanted.has(e.id) && !isExcludedFromTranslation(e));

    // "Retry failed" restricts the run to exactly the (entry, language) pairs
    // that errored, rather than the full entryIds × targetLanguages product.
    const pairAllow = pairs
      ? new Map(pairs.map((pair) => [detailKey(pair.entryId, pair.targetLanguage), pair]))
      : null;

    // Router only checks `.id`; pass a minimal projection of available module
    // ids. The set is the same for every (entry, language) pair in this run, so
    // derive it once rather than re-wrapping the array on each iteration.
    // Anything a rule names but the registry lacks is caught at job-execution
    // time. Resolve the RUN CREATOR's effective routing once (owner→project
    // rules, collaborator→their personal collab doc): the engine body re-
    // establishes the enqueue-time tenant, so this agrees at enqueue and drain.
    const rules = await resolveRoutingRules(project);
    const availableModules = this.deriveAvailableModuleIds(rules);
    const decisions: RoutingDecision[] = [];
    const found = new Map<string, FoundText>();
    /** Pairs that got a text from somebody else since the run last had them. It stays. */
    const kept: RunEntryLanguagePair[] = [];
    const nextTurn = takeTurns();
    for (const entry of entries) {
      await nextTurn();
      for (const targetLanguage of targetLanguages) {
        if (targetLanguage === project.sourceLanguage) continue;
        const key = detailKey(entry.id, targetLanguage);
        const pair = pairAllow?.get(key);
        if (pairAllow && !pair) continue;
        const stored = entry.translations[targetLanguage];
        if (pair?.found !== undefined && !mayReplace(stored, runId, pair.found)) {
          kept.push(pair);
          continue;
        }
        if (!needsTranslation(entry, targetLanguage, reTranslate)) continue;
        decisions.push(this.router.route(entry, targetLanguage, rules, availableModules));
        if (stored?.text) found.set(key, { timestamp: stored.timestamp, status: stored.status });
      }
    }

    if (moduleOverride) {
      // Rewrite every decision onto the chosen module: the rule that produced
      // it (and any model override it carried) belonged to a different target —
      // typically the virtual `freeway` one this pass is bypassing — so the
      // module's own configured model applies. The pairs then take the ordinary
      // direct-dispatch path, never the freeway resolution.
      for (let i = 0; i < decisions.length; i++) {
        const rewritten: RoutingDecision = {
          ...decisions[i],
          moduleId: moduleOverride,
          ruleId: null,
        };
        delete rewritten.modelOverride;
        decisions[i] = rewritten;
      }
    }

    await assertStillWritable(
      projectId,
      decisions.map((d) => d.targetLanguage),
    );

    // The cancel-vs-dequeue race: a concurrent cancel during the awaits above
    // flipped this dequeued Queued run to Cancelled on its shared status
    // object — do NOT resurrect it to Running or begin work. cancel() of a
    // Queued run does not chain the queue (wasActive=false), so keep the
    // project's queue draining here and let the run stay terminal.
    // Only a TRANSITION counts. A run that was ALREADY Cancelled when this
    // start began was handed to us on purpose by `retryFailed`, whose whole
    // job is to re-dispatch the recorded failures of a terminal run — and a
    // run auto-cancels when a provider rejects the credential, so "cancelled
    // with failures" is the ordinary state a user retries from. Bailing on the
    // state rather than the transition made that retry a silent no-op: nothing
    // was dispatched, yet the route answered 202 and the UI said it started.
    if (existing && existing.status === RunStatusCode.Cancelled && !startedCancelled) {
      this.startNextQueued(projectId);
      return { runId, total: existing.total, status: RunStatusCode.Cancelled };
    }
    // A mid-run re-dispatch only joins a run that is still Running; a pause or
    // cancel that landed during the awaits above leaves the pairs with the caller.
    if (midRun && existing?.status !== RunStatusCode.Running) {
      return {
        runId,
        total: existing?.total ?? 0,
        status: existing?.status ?? RunStatusCode.Cancelled,
        skipped: true,
      };
    }

    const status: RunStatus = existing ?? {
      runId,
      projectId,
      createdBy: getCurrentTenant()?.userId,
      status: RunStatusCode.Running,
      total: decisions.length,
      completed: 0,
      failed: 0,
      startedAt: Date.now(),
      errors: [],
      // Record the request so the run stays judgeable (AI review re-derives
      // its scope from here). Queued runs already carry it from `enqueue`.
      request,
    };
    if (retry) {
      // In-place retry (see {@link retryFailed}): move the pairs about to be
      // re-attempted back to "pending" by dropping their prior error records
      // and reducing the failed tally, while preserving the run's original
      // total/completed/startedAt and accumulated usage. The remaining errors
      // (pairs that no longer route to a job — e.g. a deleted entry) stay
      // failed, so `completed + failed` still settles back to `total` once the
      // re-attempts finish and the existing finalize path fires.
      const selected = new Set(decisions.map((d) => detailKey(d.entry.id, d.targetLanguage)));
      const settledSince = new Set(kept.map((p) => detailKey(p.entryId, p.targetLanguage)));
      const errorsBefore = status.errors.length;
      status.errors = status.errors.filter((e) => {
        if (!e.stringId || !e.targetLang) return true;
        const key = detailKey(e.stringId, e.targetLang);
        return !selected.has(key) && !settledSince.has(key);
      });
      status.failed = Math.max(0, status.failed - (errorsBefore - status.errors.length));
      if (quotaResume) {
        // Neither the kept texts nor entries deleted or excluded while the pairs
        // were waiting belong in the run's total any more.
        for (const pair of pairs ?? []) {
          const { entryId, targetLanguage } = pair;
          if (selected.has(detailKey(entryId, targetLanguage))) continue;
          const settledLanguage = removeRunPair(status, targetLanguage);
          if (!midRun) continue;
          midRun.left.add(pair);
          // Only a mid-run re-dispatch goes on with the attempt's per-language map (its
          // parked pairs were already counted in their languages' totals).
          this.announceLanguageDone(status, targetLanguage, settledLanguage);
        }
      } else {
        // A source that was cancelled or ended by a restart leaves the accounting
        // SHORT: pairs still queued or in flight at that moment were dropped
        // without ever being completed or failed, so `completed + failed < total`
        // for good. `finalizeTranslationTerminal` only settles a run once those
        // meet, so re-dispatching under the original total would leave this run
        // Running forever and wedge the project's queue behind it. Rebase the
        // total onto what the run actually accounted for plus the pairs being
        // re-attempted. For a run that had completed, only the kept texts leave it.
        status.total = status.completed + status.failed + decisions.length;
      }
      status.status = RunStatusCode.Running;
      delete status.finishedAt;
      delete status.queuePosition;
      // A fresh attempt: the previous stop's cause (e.g. an auth cancel) no
      // longer describes this run, however this attempt ends.
      delete status.stopCause;
      // A run adopted from a PRIOR process generation still carries its
      // pre-restart `startedAt`, which is exactly what `sweepOrphanedRuns` reads
      // as "left behind by a dead process" — a sweep firing during this
      // re-dispatch would write the live run Failed. Re-stamp it in that case
      // only; within one process the original start time is preserved, as the
      // in-place retry contract above requires.
      if (status.startedAt < PROCESS_START_MS) status.startedAt = Date.now();
      // A prior AI-review score is stale once translations change; drop it so
      // the run reads as needing re-review with the retried results included.
      delete status.aiScore;
    } else {
      status.status = RunStatusCode.Running;
      status.total = decisions.length;
      status.startedAt = Date.now();
      delete status.finishedAt;
      delete status.queuePosition;
    }
    if (!midRun) {
      // Per-language progress describes THIS attempt: the pairs it dispatches,
      // plus any corrections a resumed run still owes (they settle within it).
      status.languageProgress = initLanguageProgress([
        ...decisions,
        ...(status.pendingCorrections ?? []),
      ]);
    }
    this.runs.set(runId, status);
    this.runSessions.set(runId, sessionId);
    // This body already executes inside the run's own tenant scope (startRun
    // wraps it), so the ambient tenant IS the run's — capture it for the
    // request-less quota sweep.
    this.runTenants.set(runId, getCurrentTenant());
    this.queuedSessions.delete(runId);
    this.queuedTenants.delete(runId);
    // A retry adds to the existing run detail (entries, retry counts, character
    // totals); a fresh run starts from an empty accumulator.
    if (midRun) {
      // The run's accumulator and abort controller are live; keep them.
      if (!this.details.has(runId)) this.initDetails(runId);
      if (!this.controllers.has(runId)) this.controllers.set(runId, new AbortController());
    } else {
      if (retry) {
        await this.hydrateDetails(projectId, runId);
      } else {
        this.initDetails(runId);
      }
      this.controllers.set(runId, new AbortController());
    }
    const details = this.details.get(runId)!;
    if (midRun) for (const [key, text] of found) details.found.set(key, text);
    else details.found = found;
    for (const targetLanguage of new Set(kept.map((pair) => pair.targetLanguage))) {
      const count = kept.filter((pair) => pair.targetLanguage === targetLanguage).length;
      this.logger.info('translation:kept', { runId, targetLanguage, count });
    }
    await this.runStore.updateRun(projectId, status);
    // Warm the pricing feed in the background so cost finalization at run
    // completion can resolve synchronously from the cache.
    void this.pricing.ensure().catch(() => {});

    if (decisions.length === 0) {
      if (midRun) {
        await this.finalizeTranslationTerminal(status, projectId, runId);
        return { runId, total: 0, status: status.status };
      }
      if (status.waitingForQuota?.pairs.length || status.pendingCorrections?.length) {
        // Parked pairs re-park, and pending corrections still have to run.
        await this.finalizeTranslationTerminal(status, projectId, runId);
        return { runId, total: 0, status: status.status };
      }
      status.status = RunStatusCode.Completed;
      status.finishedAt = Date.now();
      this.emitProgress(runId, status);
      // An earlier part of the run may have used an engine.
      await finalizeUsageCosts(status, this.pricing);
      await this.persistDetails(projectId, runId);
      await this.runStore.updateRun(projectId, status);
      this.maybeResolveSettled(runId);
      this.startNextQueued(projectId);
      return { runId, total: 0, status: RunStatusCode.Completed };
    }

    this.logger.info('translation:queued', {
      runId,
      projectId,
      total: decisions.length,
    });

    const isBatch = (moduleId: string | null) =>
      moduleId !== null &&
      (this.moduleRegistry.getModule(moduleId)?.capabilities ?? []).includes('batch');

    const global = await this.globalConfigStore.load();
    const projectEntries = project.moduleConfigs as Record<
      string,
      ProjectModuleConfigEntry | undefined
    >;

    // Routing pre-pass: detect controlled pre-dispatch failures (no-route /
    // module-disabled / module-not-found) up front. Each per-entry failure is
    // recorded in run status (the UI's per-entry error list stays complete), but
    // the logs are aggregated — one `translation:failed` trace per
    // (targetLanguage, reason) with a count + fix hint, vs one line per entry
    // (hundreds for a 146-entry × N-language run). Only routable decisions reach
    // the normal grouping/dispatch path below.
    const { routable, controlled } = this.partitionControlledFailures(
      status,
      decisions,
      global,
      projectEntries,
    );
    this.logAggregatedControlledFailures(runId, status, controlled);
    if (routable.length === 0) {
      // Every decision was a controlled failure: nothing will dispatch, so the
      // per-job `finalizeTranslationTerminal` never fires — settle the run here.
      await this.finalizeTranslationTerminal(status, projectId, runId);
      return { runId, total: decisions.length, status: status.status };
    }

    const resolveBatchMode = (moduleId: string): ModuleBatchMode => {
      const projectEntry = projectEntries[moduleId];
      const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntry);
      const mode = effective.config.batchMode;
      return mode === 'entry' ? 'entry' : 'language';
    };
    // Per-module batch-size cap for the grouping path = the provider's configured
    // maxBatchSize (default 20 in the AI SDK translate path).
    const resolveMaxBatch = (moduleId: string): number => {
      const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntries[moduleId]);
      const v = (effective.config as { maxBatchSize?: unknown }).maxBatchSize;
      return typeof v === 'number' && v > 0 ? v : 20;
    };

    // Related-entry grouping config: per-run override (from the Translate
    // dialog) → per-project → workspace → none. A `customBatchSize` override
    // (the dialog's "Custom" choice) takes priority over `batchGrouping` — the
    // two are mutually exclusive on the wire.
    const resolvedGrouping = resolveBatchGrouping(project, global.settings);
    const batchGroupingDimension =
      request.customBatchSize !== undefined
        ? 'none'
        : (request.batchGrouping ?? resolvedGrouping.dimension);
    const batchIgnoreSizeLimit =
      request.customBatchSize !== undefined
        ? request.customBatchSize === 0
        : (request.ignoreBatchSizeLimit ?? resolvedGrouping.ignoreSizeLimit);

    // Freeway decisions carry the virtual `freeway` target, not a real module:
    // they are resolved to concrete (module, model, batch size) assignments
    // against live quota below. Everything else groups exactly as before.
    const freewayDecisions = routable.filter((d) => d.moduleId === FREEWAY_MODULE_ID);
    const directDecisions =
      freewayDecisions.length === 0
        ? routable
        : routable.filter((d) => d.moduleId !== FREEWAY_MODULE_ID);
    /** Freeway-managed batches, mapped to the bucket their jobs were planned on. */
    const freewayBucketKeys = new Map<RoutingDecision[], string>();
    /** Freeway-managed batches whose band floor the plan relaxed one tier. */
    const freewayDegraded = new Map<RoutingDecision[], Assignment['degraded']>();
    /** Freeway-managed batches, mapped to their rate-governor admission descriptor. */
    const freewayAdmissions = new Map<RoutingDecision[], Admission>();
    /** Freeway-managed batches, mapped to the speed/quality priority captured at plan time. */
    const freewayPriorities = new Map<RoutingDecision[], FreewayPriority>();

    const groups = groupDecisions(directDecisions, isBatch, resolveBatchMode, {
      dimension: batchGroupingDimension,
      ignoreSizeLimit: batchIgnoreSizeLimit,
      resolveCap: resolveMaxBatch,
      customBatchSize: request.customBatchSize,
    });
    // When grouping is active, groupDecisions has already arranged each batch
    // exactly; tell the provider not to re-chunk it (which would tear a footprint
    // apart). The same applies when a custom batch size was set — groupDecisions
    // has already chunked to the exact requested size (or left a partition
    // uncapped for `customBatchSize: 0`). Off otherwise, preserving the legacy
    // provider chunking.
    const batchDispatchOptions: BatchDispatchOptions | undefined =
      batchGroupingDimension !== 'none' || request.customBatchSize !== undefined
        ? { ignoreSizeLimit: true }
        : undefined;
    // Legacy entry-mode groups (the truly-default path: no grouping dimension,
    // no per-run custom size) are now packed by `packEntryGroups` up to a cap
    // measured in SOURCE ENTRIES, not (entry, language) pairs — see M9/packing.ts.
    // The provider's own `maxBatchSize` chunking is job-count-based, so without
    // `ignoreSizeLimit` it could re-slice a group that merges MULTIPLE entries
    // and tear one of them across two calls. That only matters when the group
    // actually spans more than one entry — a single entry's own (entry,
    // language) jobs exceeding maxBatchSize is fine to split across calls as
    // usual (no other entry's boundary is at risk there), and that legacy,
    // still-tested behaviour must be preserved: unconditionally forcing
    // ignoreSizeLimit would silently disable a module's configured
    // maxBatchSize for the common single-entry case too.
    const dispatchOptionsFor = (group: RoutingDecision[]): BatchDispatchOptions | undefined => {
      // A Freeway batch was already sized to the chosen model's own maxBatch;
      // letting the provider re-chunk it would spend more free requests than
      // the plan budgeted for.
      if (freewayBucketKeys.has(group)) return { ignoreSizeLimit: true };
      if (batchDispatchOptions) return batchDispatchOptions;
      const moduleId = group[0]?.moduleId;
      if (moduleId === null || moduleId === undefined || resolveBatchMode(moduleId) !== 'entry') {
        return undefined;
      }
      const distinctEntries = new Set(group.map((d) => d.entry.id)).size;
      return distinctEntries > 1 ? { ignoreSizeLimit: true } : undefined;
    };
    // `disableMemory` skips the TM auto-apply path for this run only: coerce the
    // effective policy to `disabled` so every entry is sent to the model. The
    // project's stored `tmPolicy` is untouched (this is per-run, not persisted).
    const tmPolicy: TmMatchPolicy = disableMemory ? 'disabled' : (project.tmPolicy ?? 'disabled');

    if (freewayDecisions.length > 0) {
      groups.push(
        ...(await this.resolveFreewayGroups({
          runId,
          status,
          decisions: freewayDecisions,
          global,
          projectEntries,
          sessionId,
          isBatch,
          resolveBatchMode,
          bucketKeys: freewayBucketKeys,
          degraded: freewayDegraded,
          admissions: freewayAdmissions,
          priorities: freewayPriorities,
        })),
      );
      if (groups.length === 0) {
        // Every pair was blocked or parked for quota: no dispatch group will
        // run, so the per-job `finalizeTranslationTerminal` never fires —
        // settle (or park) the run here, exactly like the all-controlled case.
        await this.finalizeTranslationTerminal(status, projectId, runId);
        return { runId, total: decisions.length, status: status.status };
      }
    }

    if (
      midRun &&
      status.status !== RunStatusCode.Running &&
      status.status !== RunStatusCode.Paused
    ) {
      // Cancelled while the plan awaited: nothing is enqueued for a dead run.
      return { runId, total: decisions.length, status: status.status };
    }

    // Arm this run's settled deferred before any group task is queued so a
    // drain arriving mid-flight always finds it (both dispatch paths below wrap
    // their bodies in `trackTask`, which resolves it once every task has settled).
    this.tracker.arm(runId);

    // The task that processes one dispatch group. Single-decision groups are a
    // batch of 1 — the batch pipeline IS the pipeline (the separate single-job
    // path was deleted; its divergence caused the stale-result-after-cancel race).
    const makeGroupTask =
      (group: RoutingDecision[]): (() => Promise<void>) =>
      () =>
        this.processBatchJob(
          runId,
          projectId,
          group,
          project.sourceLanguage,
          project.moduleConfigs,
          sessionId,
          tmPolicy,
          referenceLanguage,
          examplesByLanguage,
          dispatchOptionsFor(group),
          project,
          achievementPairMap,
          freewayBucketKeys.get(group),
          freewayDegraded.get(group),
          freewayAdmissions.get(group),
          undefined,
          freewayPriorities.get(group),
        );

    // Split-by-model: when the user asked for it AND the run touches ≥2 distinct
    // local Ollama models, process each model's groups fully before the next and
    // unload the previous model from VRAM between phases. Otherwise dispatch every
    // group together (the original behaviour).
    if (request.splitByModel) {
      const phases = this.partitionGroupsByLocalModel(groups, global, projectEntries);
      if (phases.localPhases.length >= 2) {
        void this.dispatchGroupsByModelSequentially(runId, phases, makeGroupTask, (group) =>
          freewayAdmissions.get(group),
        );
        return { runId, total: decisions.length, status: RunStatusCode.Running };
      }
    }

    // Each queued task body runs LATER from `pump()` — possibly invoked
    // from a SIBLING run's `.finally()`, i.e. under whatever tenant just
    // finished. Re-establish THIS run's tenant around every body so its
    // run-store/string-store/TM writes stay tenant-scoped regardless of which
    // run's `pump()` dequeues it (mirrors M25's dispatch). The run's own tenant
    // is the one `startRun` re-established here (`getCurrentTenant()`); the
    // enqueue-time `queuedTenants` entry has already been cleared when the run
    // was flipped Running.
    const tenant = this.queuedTenants.get(runId) ?? getCurrentTenant();
    for (const group of groups) {
      const body = this.trackTask(runId, makeGroupTask(group));
      const wrapped = tenant ? () => runWithTenant(tenant, body) : body;
      this.queue.add(runId, wrapped, freewayAdmissions.get(group));
    }

    return { runId, total: decisions.length, status: RunStatusCode.Running };
  }

  /**
   * Partition dispatch groups for split-by-model: each distinct local Ollama
   * (baseURL, model) becomes its own phase (its groups processed together but
   * isolated from other local models), and every group that does NOT route to a
   * local Ollama model is collected into one shared `nonLocal` bucket. A group
   * is homogeneous in (moduleId, modelOverride) — `groupDecisions` keys batches
   * on both and single-job groups hold one decision — so classifying by the
   * first decision is exact.
   */
  private partitionGroupsByLocalModel(
    groups: RoutingDecision[][],
    global: GlobalConfig,
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>,
  ): {
    localPhases: Array<{
      baseURL: string;
      model: string;
      endpointType: EndpointType;
      groups: RoutingDecision[][];
    }>;
    nonLocal: RoutingDecision[][];
  } {
    const localByKey = new Map<
      string,
      { baseURL: string; model: string; endpointType: EndpointType; groups: RoutingDecision[][] }
    >();
    const nonLocal: RoutingDecision[][] = [];
    for (const group of groups) {
      const first = group[0];
      const local = first ? this.resolveLocalModel(first, global, projectEntries) : null;
      if (!local) {
        nonLocal.push(group);
        continue;
      }
      const key = `${local.baseURL}\0${local.model}`;
      const phase = localByKey.get(key);
      if (phase) {
        phase.groups.push(group);
      } else {
        localByKey.set(key, {
          baseURL: local.baseURL,
          model: local.model,
          endpointType: local.endpointType,
          groups: [group],
        });
      }
    }
    return { localPhases: [...localByKey.values()], nonLocal };
  }

  /**
   * Drive the split-by-model phases for one run. Each local-model phase is
   * dispatched in full, awaited to completion, then the model is unloaded from
   * VRAM before the next phase begins — so only one local model is resident at a
   * time. The non-local groups (paid/cloud modules, trivial routes) run last in
   * a single phase with no unload. Runs as the run's single record: the per-job
   * `finalizeTranslationTerminal` only fires once `completed + failed === total`,
   * which cannot happen until the final phase drains, so intermediate phases do
   * not prematurely complete the run.
   */
  private async dispatchGroupsByModelSequentially(
    runId: string,
    phases: {
      localPhases: Array<{
        baseURL: string;
        model: string;
        endpointType: EndpointType;
        groups: RoutingDecision[][];
      }>;
      nonLocal: RoutingDecision[][];
    },
    makeGroupTask: (group: RoutingDecision[]) => () => Promise<void>,
    /** Rate-governor admission for a group, when it was Freeway-planned (see {@link resolveFreewayGroups}). */
    admissionFor: (group: RoutingDecision[]) => Admission | undefined,
  ): Promise<void> {
    try {
      for (const phase of phases.localPhases) {
        this.logger.info('translation:split-phase-start', {
          runId,
          baseURL: phase.baseURL,
          model: phase.model,
          groups: phase.groups.length,
        });
        await this.runGroupsPhase(runId, phase.groups, makeGroupTask, admissionFor);
        // Free VRAM before the next model loads. Best-effort: a failed unload
        // (endpoint down, already evicted) never blocks the next phase.
        await unloadLocalModel({
          endpointType: phase.endpointType,
          baseURL: phase.baseURL,
          modelId: phase.model,
        });
        this.logger.info('translation:split-phase-unloaded', {
          runId,
          baseURL: phase.baseURL,
          model: phase.model,
        });
      }
      if (phases.nonLocal.length > 0) {
        await this.runGroupsPhase(runId, phases.nonLocal, makeGroupTask, admissionFor);
      }
    } catch (err) {
      this.logger.error('translation:split-dispatch-failed', {
        runId,
        error: err instanceof Error ? err.message : `${err}`,
      });
    }
  }

  /**
   * Enqueue every group in a phase and resolve once all of them have settled.
   * Each group still runs through the bounded-concurrency {@link JobQueue}
   * (sequential phases only gate when the NEXT model starts, not the parallelism
   * within a phase). A per-group deferred settles in the task's own `finally`,
   * so a cancelled run — whose queued tasks are dropped and whose in-flight tasks
   * return early — still resolves the phase rather than hanging.
   */
  private async runGroupsPhase(
    runId: string,
    groups: RoutingDecision[][],
    makeGroupTask: (group: RoutingDecision[]) => () => Promise<void>,
    /** Rate-governor admission for a group, when it was Freeway-planned (see {@link resolveFreewayGroups}). */
    admissionFor: (group: RoutingDecision[]) => Admission | undefined,
  ): Promise<void> {
    if (groups.length === 0) return;
    const signal = this.controllers.get(runId)?.signal;
    // If the run was already cancelled before this phase, its tasks would be
    // dropped by the queue and never settle — skip enqueuing so we don't await
    // forever.
    if (signal?.aborted || this.runs.get(runId)?.status === RunStatusCode.Cancelled) return;

    // As in startRunInner's dispatch, wrap each queued body in THIS run's
    // tenant so a body started from a sibling run's `pump()` `.finally()` still
    // writes under its own tenant.
    const tenant = this.queuedTenants.get(runId) ?? getCurrentTenant();
    const allSettled = Promise.all(
      groups.map((group) => {
        // Track the detached task for the settled-deferred drain.
        const task = this.trackTask(runId, makeGroupTask(group));
        return new Promise<void>((resolve) => {
          const body = async (): Promise<void> => {
            try {
              await task();
            } finally {
              resolve();
            }
          };
          this.queue.add(
            runId,
            tenant ? () => runWithTenant(tenant, body) : body,
            admissionFor(group),
          );
        });
      }),
    );
    if (!signal) {
      await allSettled;
      return;
    }
    // Cancelling a run aborts its controller and drops its queued tasks, so the
    // wrappers above for not-yet-started tasks never resolve. Race the phase
    // against the abort signal so the dispatch loop unblocks on cancel instead
    // of hanging on those orphaned promises (in-flight tasks still settle their
    // own wrappers, and the unload step still runs).
    await new Promise<void>((resolve) => {
      const onAbort = () => resolve();
      signal.addEventListener('abort', onAbort, { once: true });
      void allSettled.finally(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }

  getStatus(runId: string): RunStatus | undefined {
    return this.runs.get(runId);
  }

  // Deliberate mirror of M9/run-engine.ts:cancel — apply behavioral fixes to both.
  async cancel(runId: string): Promise<void> {
    const status = this.runs.get(runId);
    if (!status) return;
    if (
      status.status !== RunStatusCode.Running &&
      status.status !== RunStatusCode.Paused &&
      status.status !== RunStatusCode.Queued
    ) {
      return;
    }
    const wasActive = status.status !== RunStatusCode.Queued;
    status.status = RunStatusCode.Cancelled;
    status.finishedAt = Date.now();
    this.controllers.get(runId)?.abort();
    this.controllers.delete(runId);
    this.queue.cancelRun(runId);
    // Drop correction work so a later retry of this run starts from a clean slate.
    this.correctionRuns.delete(runId);
    delete status.pendingCorrections;
    delete status.correctionPhase;
    this.queuedSessions.delete(runId);
    this.queuedTenants.delete(runId);
    this.emitProgress(runId, status);
    await finalizeUsageCosts(status, this.pricing);
    // Persist whatever detail accumulated before the cancel so the partial
    // run's translated entries and character usage are still inspectable.
    await this.persistDetails(status.projectId, runId);
    await this.runStore.updateRun(status.projectId, status);
    // cancel() only SIGNALS; a detached job may still be mid-flight and will
    // resolve the deferred when it settles. Resolve here too for the case where
    // nothing is in flight (a Queued run, or one whose jobs already drained).
    this.maybeResolveSettled(runId);
    // Cancelling the active (running/paused) run frees the project's slot.
    if (wasActive) this.startNextQueued(status.projectId);
  }

  /**
   * Drain surface (mirrors the base BackgroundRunEngine). Bracket a
   * detached group task with the in-flight count so a run's settled deferred only
   * resolves after EVERY task has run its `finally` (past every late store write).
   */
  private trackTask(runId: string, body: () => Promise<void>): () => Promise<void> {
    return async () => {
      this.taskStarted(runId);
      try {
        await body();
      } finally {
        this.taskEnded(runId);
      }
    };
  }

  private taskStarted(runId: string): void {
    this.tracker.taskStarted(runId);
  }

  private taskEnded(runId: string): void {
    this.tracker.taskEnded(runId);
    this.maybeResolveSettled(runId);
  }

  /**
   * Resolve a run's settled deferred once it is TERMINAL (no longer Running/
   * Paused/Queued) AND no detached task is still executing — the invariant that
   * no further run-store write will occur for the run. Idempotent; a no-op while
   * the run is still active or a task is in flight.
   */
  private maybeResolveSettled(runId: string): void {
    const status = this.runs.get(runId);
    // The status predicate stays in the engine — TranslationEngine additionally
    // counts Queued as non-terminal (the base engine has no per-project queue).
    // The tracker owns only the drained-and-terminal resolve mechanics.
    const nonTerminal =
      status?.status === RunStatusCode.Running ||
      status?.status === RunStatusCode.Paused ||
      status?.status === RunStatusCode.Queued;
    this.tracker.maybeResolve(runId, nonTerminal);
  }

  /**
   * Cancel every non-terminal run this engine holds for `projectId` (with
   * `startedBy`, only that person's) and await their REAL settlement (each run's
   * detached jobs finishing their `finally`), bounded by `timeoutMs`. Used by
   * cloud account deletion so no run store write lands after `teardownTenant`
   * removes `project_members`.
   *
   * Cancels QUEUED runs first, then active (Running/Paused) ones: cancelling an
   * active run fires `startNextQueued`, and draining the queue first guarantees it
   * finds no queued successor of theirs to promote into a NEW writer. Never throws: on
   * timeout it returns `timedOut: true` and leaves the straggler to teardown's
   * convergence-loop backstop.
   */
  async cancelAllForProject(
    projectId: string,
    opts?: { timeoutMs?: number; startedBy?: string },
  ): Promise<{ cancelled: string[]; timedOut: boolean }> {
    const queued: string[] = [];
    const active: string[] = [];
    for (const [runId, status] of this.runs) {
      if (status.projectId !== projectId) continue;
      if (opts?.startedBy !== undefined && status.createdBy !== opts.startedBy) continue;
      if (status.status === RunStatusCode.Queued) queued.push(runId);
      else if (status.status === RunStatusCode.Running || status.status === RunStatusCode.Paused) {
        active.push(runId);
      }
    }
    const targets = [...queued, ...active];
    // Capture settled promises BEFORE cancelling (cancel may resolve+drop a
    // deferred synchronously when nothing is in flight).
    const promises = this.tracker.capturePromises(targets);
    for (const runId of targets) {
      await this.cancel(runId).catch(() => {});
    }
    const timedOut = await awaitAllWithTimeout(promises, opts?.timeoutMs);
    return { cancelled: targets, timedOut };
  }

  /**
   * Cancel the run when `err` (a thrown error or a module's per-result `error`
   * string) signals a 401/403 auth failure. The credential is invalid for every
   * job in the run, so there is no point letting the remaining entries make the
   * same doomed call — we stop the run immediately (status → Cancelled, in-flight
   * jobs aborted, queued jobs dropped). Idempotent: `cancel()` no-ops once the
   * run is already Cancelled, so concurrent jobs that all see the auth error
   * cancel exactly once. Returns true when an auth failure was detected.
   */
  private async maybeCancelForAuth(
    runId: string,
    moduleId: string | null,
    err: unknown,
  ): Promise<boolean> {
    // Gate run-cancellation on a STRUCTURED auth signal (typed AuthError /
    // 401|403 statusCode) or, for downgraded per-result error STRINGS, an
    // explicit 401/403 status token — NOT the broad forbidden/permission-denied
    // message vocabulary, which also matches per-entry content refusals.
    if (!isRunCancellingAuthError(err)) return false;
    const status = this.runs.get(runId);
    if (status && status.status !== RunStatusCode.Cancelled) {
      // An auth error can echo the rejected key — sanitize before logging.
      this.logger.error('translation:auth-cancel', {
        runId,
        moduleId,
        error: sanitizeLogObject({ m: toErrorMessage(err) }).m,
      });
      // Mark the stop as app-initiated before cancel() persists the status.
      status.stopCause = 'auth';
      await this.cancel(runId);
    }
    return true;
  }

  /**
   * Pause a running run: no new jobs are dequeued for it, in-flight jobs
   * finish normally. Returns false when the run is not currently running.
   */
  async pause(runId: string): Promise<boolean> {
    const status = this.runs.get(runId);
    if (!status || status.status !== RunStatusCode.Running) return false;
    status.status = RunStatusCode.Paused;
    this.queue.pauseRun(runId);
    this.emitProgress(runId, status);
    await this.runStore.updateRun(status.projectId, status);
    return true;
  }

  /**
   * Resume a paused run, start a queued run immediately ("start now"), or —
   * after a server restart — adopt a queued run persisted by the RunStore and
   * start it. Returns the run's status, or null when nothing was resumable.
   *
   * `sessionId` is the RESUMING caller's session. It matters for every path
   * that starts a fresh translation pass — the quota resume and the
   * restart-adopt below: credentials are read per session, and the run's own
   * enqueue-time session may be long gone (a next-day resume is a different
   * session entirely) or lost with the restart, so the caller's current one is
   * both fresher and more correct than the captured one.
   */
  async resume(projectId: string, runId: string, sessionId?: string): Promise<RunStatus | null> {
    const status = this.runs.get(runId);
    if (status) {
      if (status.status === RunStatusCode.Paused) {
        const waiting = status.waitingForQuota;
        // Only a DRAINED run re-plans here (see isParkedForQuota): a user-paused
        // run that still has in-flight or queued work must take the legacy
        // resume path, or startRun would run a second dispatch pass over it.
        if (waiting && this.isParkedForQuota(status)) {
          // Parked for free quota: re-plan exactly those pairs against fresh
          // bucket views (they may resolve to different modules this time).
          return await this.resumeWaitingForQuota(
            projectId,
            runId,
            status,
            waiting.pairs,
            sessionId,
          );
        }
        status.status = RunStatusCode.Running;
        this.queue.resumeRun(runId);
        this.emitProgress(runId, status);
        await this.runStore.updateRun(projectId, status);
        return status;
      }
      if (status.status === RunStatusCode.Queued) {
        // Per-project run guard: "start now" must not jump ahead of a run that is
        // already active/starting for this project (that would create a 2nd active
        // run), and must not race the dequeue path into double-starting the SAME
        // run (both calling startRun while its status is still Queued → double
        // billing). Leave THIS run queued; it starts via maybeStartNextQueued once
        // the active run finishes.
        if (this.hasActiveProjectRun(projectId) || this.startingProjects.has(projectId)) {
          return status;
        }
        await this.startQueuedRun(status);
        return status;
      }
      return null;
    }
    // Restart path: the in-memory engine lost the run, but the RunStore
    // persisted it — adopt and start it. The enqueue-time tenant did not survive
    // the restart (in-memory only); resume is on a request thread, so
    // re-establish the active request tenant.
    const persisted = await this.runStore.getRun(projectId, runId);
    const persistedWaiting = persisted?.waitingForQuota;
    if (persisted && persistedWaiting && this.isParkedForQuota(persisted)) {
      // A run parked for free quota outlives the process by design (a park can
      // last until tomorrow's reset), so a restart must not strand it: adopt the
      // persisted status back into memory and re-plan exactly its parked pairs.
      // Per-project run guard (see the in-memory branches): never start it
      // alongside a run already active/starting for the project.
      if (this.hasActiveProjectRun(projectId) || this.startingProjects.has(projectId)) {
        return persisted;
      }
      // Same collateral-failure guard the sweep applies: with zero visible
      // buckets a re-plan would fail every parked pair instead of waiting.
      // Leave the run parked (and say why) rather than adopting it.
      if (!(await this.hasAnyFreewayBucket(projectId, sessionId))) {
        await this.markQuotaResumeSkipped(projectId, persisted, NO_BUCKETS_SKIP_REASON);
        return persisted;
      }
      this.runs.set(runId, persisted);
      return await this.resumeWaitingForQuota(
        projectId,
        runId,
        persisted,
        persistedWaiting.pairs,
        sessionId,
      );
    }
    if (persisted && persisted.status === RunStatusCode.Queued && persisted.request) {
      // Per-project run guard (see the in-memory branch above): don't adopt-start
      // this persisted run ahead of a run already active/starting for the project.
      if (this.hasActiveProjectRun(projectId) || this.startingProjects.has(projectId)) {
        return persisted;
      }
      this.runs.set(runId, persisted);
      this.queuedSessions.set(runId, sessionId);
      this.queuedTenants.set(runId, getCurrentTenant());
      await this.startQueuedRun(persisted);
      return persisted;
    }
    return null;
  }

  /**
   * Resume a run parked on `waitingForQuota`: re-dispatch exactly the parked
   * (entry, language) pairs as an in-place retry — the same shape
   * {@link retryFailed} uses — so the run keeps its original `total`,
   * `completed`/`failed` tallies and usage while its freeway decisions are
   * re-resolved against whatever quota is available now. The field is cleared
   * first: a re-plan that STILL finds no quota parks the pairs again.
   */
  private async resumeWaitingForQuota(
    projectId: string,
    runId: string,
    status: RunStatus,
    pairs: RunEntryLanguagePair[],
    sessionId?: string,
  ): Promise<RunStatus> {
    const parked = [...pairs];
    const originalTotal = status.total;
    const park = this.detachParkedPairs(status, parked);
    this.queue.resumeRun(runId);
    const request = this.parkedRetryRequest(status, parked);
    try {
      await this.startRun(
        runId,
        projectId,
        request,
        // The resuming caller's session first (freshest credentials), then the
        // session this run last dispatched under; `queuedSessions` is consumed
        // at dequeue, so it is empty for a run that started immediately.
        sessionId ?? this.runSessions.get(runId) ?? this.queuedSessions.get(runId),
        status,
        true,
        this.queuedTenants.get(runId) ?? this.runTenants.get(runId) ?? getCurrentTenant(),
        undefined,
        true,
      );
    } catch (err) {
      // The park was cleared for a dispatch that never happened — put it back
      // rather than leaving the run stuck with neither work nor parked pairs.
      status.total = originalTotal;
      await this.restoreQuotaPark(projectId, status, park);
      throw err;
    }
    return status;
  }

  /**
   * Take `pairs` out of the run's `waitingForQuota` park (so they are no longer
   * counted as outstanding-but-parked) and return a snapshot of the park as it
   * was, for {@link restoreQuotaPark} / {@link reattachParkedPairs}. Pairs that
   * stay parked keep the park, with its summary and `resumeAt` re-derived.
   */
  private detachParkedPairs(
    status: RunStatus,
    pairs: RunEntryLanguagePair[],
  ): NonNullable<RunStatus['waitingForQuota']> {
    const park = { ...status.waitingForQuota!, pairs: [...status.waitingForQuota!.pairs] };
    const retryKeys = new Set(pairs.map((pair) => `${pair.entryId}\0${pair.targetLanguage}`));
    const remaining = park.pairs.filter(
      (pair) => !retryKeys.has(`${pair.entryId}\0${pair.targetLanguage}`),
    );
    if (remaining.length > 0) {
      // The sweep may resume feedback pairs before unrelated quota waits are
      // due. Keep those waits parked while the selected pairs run.
      const { belowTarget: _belowTarget, reason: _reason, pairCount: _pairCount, ...rest } = park;
      // Pairs still waiting on consent keep the below-target park, with the
      // summary re-derived from what is left (slow models included).
      const pendingConsent = remaining.filter((pair) => pair.belowTargetNeededTier !== undefined);
      const slowModelIds = slowModelIdsOf(pendingConsent);
      status.waitingForQuota = {
        ...rest,
        pairs: remaining,
        resumeAt: park.resumeAt,
        ...(park.belowTarget && pendingConsent.length > 0
          ? {
              reason: 'below-target' as const,
              belowTarget: {
                ...omitSlowModelIds(park.belowTarget),
                strings: new Set(pendingConsent.map((pair) => pair.entryId)).size,
                languages: [...new Set(pendingConsent.map((pair) => pair.targetLanguage))],
                ...(slowModelIds.length > 0 ? { slowModelIds } : {}),
              },
            }
          : {
              reason: remaining.some((pair) => pair.quotaReason === 'provider-error')
                ? ('provider-error' as const)
                : ('quota' as const),
            }),
      };
      this.refreshWaitingResumeAt(status);
    } else {
      delete status.waitingForQuota;
    }
    return park;
  }

  /**
   * Re-derive `waitingForQuota.resumeAt` from the pairs that are still parked:
   * the earliest of their own resume times, never earlier than now (a past value
   * means "due now"). Feedback (below-target) pairs wait on consent, not a
   * clock; a park made only of them keeps its stored value.
   */
  private refreshWaitingResumeAt(status: RunStatus, now: number = Date.now()): void {
    const waiting = status.waitingForQuota;
    if (!waiting) return;
    let earliest = Infinity;
    for (const pair of waiting.pairs) {
      if (pair.belowTargetNeededTier !== undefined) continue;
      earliest = Math.min(earliest, pair.quotaResumeAt ?? waiting.resumeAt);
    }
    if (earliest === Infinity) return;
    waiting.resumeAt = Math.max(now, earliest);
  }

  /**
   * Put pairs taken by {@link detachParkedPairs} back after a mid-run
   * re-dispatch that never got off the ground.
   */
  private reattachParkedPairs(
    status: RunStatus,
    park: NonNullable<RunStatus['waitingForQuota']>,
    pairs: RunEntryLanguagePair[],
  ): void {
    const { skipReason: _skipReason, ...restored } = park;
    const existing = status.waitingForQuota;
    if (!existing) {
      status.waitingForQuota = { ...restored, pairs: [...pairs] };
    } else {
      const have = new Set(existing.pairs.map((p) => `${p.entryId}\0${p.targetLanguage}`));
      for (const pair of pairs) {
        if (!have.has(`${pair.entryId}\0${pair.targetLanguage}`)) existing.pairs.push(pair);
      }
    }
    this.refreshWaitingResumeAt(status);
  }

  /**
   * Re-plan the parked pairs whose own resume time has arrived while the run is
   * still Running, without waiting for it to drain and flip to Paused. Driven by
   * the quota sweep and by every settling group task.
   *
   * Race-safety: the due pairs leave `waitingForQuota` synchronously (before any
   * await past the bucket probe), so the finalize drain test can never count
   * them as parked-and-done, and the same pair is never owned by two plans. A
   * run that is paused, cancelled or already re-planning is left alone; a re-plan
   * that still finds no quota simply parks the pairs again. The run keeps its
   * place as the project's active run.
   *
   * @returns how many pairs were handed back to the dispatch queue.
   */
  private async redispatchDueParks(
    projectId: string,
    runId: string,
    now: number = Date.now(),
  ): Promise<number> {
    const status = this.runs.get(runId);
    if (!status || status.status !== RunStatusCode.Running) return 0;
    if (this.redispatchingParks.has(runId)) return 0;
    const dueOf = (): RunEntryLanguagePair[] => {
      const waiting = status.waitingForQuota;
      if (!waiting) return [];
      return waiting.pairs.filter(
        (pair) =>
          pair.belowTargetNeededTier === undefined &&
          (pair.quotaResumeAt ?? waiting.resumeAt) <= now,
      );
    };
    if (dueOf().length === 0) return 0;
    const last = this.lastQuotaResumeAttempt.get(runId);
    if (last !== undefined && now - last < TranslationEngine.QUOTA_RESUME_MIN_INTERVAL_MS) {
      return 0;
    }
    this.redispatchingParks.add(runId);
    try {
      const sessionId = this.runSessions.get(runId) ?? this.queuedSessions.get(runId);
      // Same collateral-failure guard as the drained-park sweep.
      if (!(await this.hasAnyFreewayBucket(projectId, sessionId))) return 0;
      // State may have moved during the probe.
      if (status.status !== RunStatusCode.Running || this.runs.get(runId) !== status) return 0;
      const due = dueOf();
      if (due.length === 0) return 0;
      this.lastQuotaResumeAttempt.set(runId, now);
      const park = this.detachParkedPairs(status, due);
      const request = this.parkedRetryRequest(status, due);
      const left = new Set<RunEntryLanguagePair>();
      try {
        const started = await this.startRun(
          runId,
          projectId,
          request,
          sessionId,
          status,
          true,
          this.runTenants.get(runId) ?? getCurrentTenant(),
          undefined,
          true,
          { left },
        );
        if (started.skipped) {
          if ((status.status as RunStatusCode) !== RunStatusCode.Cancelled) {
            this.reattachParkedPairs(status, park, due);
            await this.finalizeTranslationTerminal(status, projectId, runId);
          }
          return 0;
        }
      } catch (err) {
        const waiting = due.filter((pair) => !left.has(pair));
        if (waiting.length > 0) this.reattachParkedPairs(status, park, waiting);
        this.logger.warn('translation:quota-redispatch-failed', {
          runId,
          error: toErrorMessage(err),
        });
        await this.finalizeTranslationTerminal(status, projectId, runId);
        return 0;
      }
      this.logger.info('translation:quota-redispatched', { runId, pairs: due.length });
      return due.length;
    } finally {
      this.redispatchingParks.delete(runId);
    }
  }

  async acceptBelowTarget(
    projectId: string,
    runId: string,
    sessionId?: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'not-pending' | 'busy' }> {
    const inMemory = this.runs.get(runId);
    const status = inMemory ?? (await this.runStore.getRun(projectId, runId));
    if (
      !status ||
      status.projectId !== projectId ||
      status.waitingForQuota?.reason !== 'below-target' ||
      !this.isParkedForQuota(status)
    ) {
      return { ok: false, reason: 'not-pending' };
    }
    if (
      this.hasDispatchingProjectRun(projectId, runId) ||
      (!inMemory && this.hasActiveProjectRun(projectId))
    ) {
      return { ok: false, reason: 'busy' };
    }
    const waiting = status.waitingForQuota;
    this.startingProjects.add(projectId);
    try {
      status.belowTargetAccepted = true;
      await this.runStore.updateRun(projectId, status);
      if (!this.isParkedForQuota(status) || status.waitingForQuota !== waiting) {
        return { ok: false, reason: 'not-pending' };
      }
      this.runs.set(runId, status);
      await this.resumeWaitingForQuota(projectId, runId, status, waiting.pairs, sessionId);
      return { ok: true };
    } finally {
      this.startingProjects.delete(projectId);
    }
  }

  /**
   * The in-place retry request for a set of parked pairs: the run keeps its
   * original `total`/`completed`/`failed` and usage while exactly these pairs
   * are re-dispatched (the shape {@link retryFailed} uses). The run's own
   * request supplies the per-run knobs that must survive the re-dispatch.
   */
  private parkedRetryRequest(status: RunStatus, parked: RunEntryLanguagePair[]): RunRequest {
    const source = status.request;
    return {
      entryIds: [...new Set(parked.map((p) => p.entryId))],
      targetLanguages: [...new Set(parked.map((p) => p.targetLanguage))],
      reTranslate: true,
      pairs: parked,
      ...(source?.referenceLanguage ? { referenceLanguage: source.referenceLanguage } : {}),
      ...(source?.exampleEntryIds?.length ? { exampleEntryIds: source.exampleEntryIds } : {}),
      ...(source?.disableMemory ? { disableMemory: true } : {}),
      ...(source?.batchGrouping !== undefined ? { batchGrouping: source.batchGrouping } : {}),
      ...(source?.customBatchSize !== undefined ? { customBatchSize: source.customBatchSize } : {}),
      ...(source?.ignoreBatchSizeLimit !== undefined
        ? { ignoreBatchSizeLimit: source.ignoreBatchSizeLimit }
        : {}),
      ...(source?.freewayMinTier !== undefined ? { freewayMinTier: source.freewayMinTier } : {}),
    };
  }

  /**
   * True when a run is parked on free quota AND drained — its parked pairs
   * account for everything still missing (`completed + failed + parked >=
   * total`). A `Paused` run that fails the drained test is a run the USER
   * paused with work still outstanding: re-dispatching it would start a second
   * pass over live work, so every auto/explicit re-plan path gates on this.
   */
  private isParkedForQuota(status: RunStatus): boolean {
    const waiting = status.waitingForQuota;
    if (status.status !== RunStatusCode.Paused || !waiting || waiting.pairs.length === 0) {
      return false;
    }
    // Strings awaiting their corrective attempt are neither completed nor failed
    // yet; they do not keep a parked run from counting as drained.
    const pending = status.pendingCorrections?.length ?? 0;
    return status.completed + status.failed + waiting.pairs.length + pending >= status.total;
  }

  /**
   * Auto-resume pass over drained parks. Quota waits are re-planned when due;
   * feedback waits are re-planned only when an at-floor bucket is available.
   * Armed as an unref'd interval when the engine opts in (see
   * `quotaSweepIntervalMs`), and directly callable (tests, manual triggers).
   *
   * Three properties matter here:
   * - **Tenancy.** The pass runs off any request, so each resume is wrapped in
   *   the run's OWN captured tenant — never an ambient one, never another
   *   run's.
   * - **No spinning.** A park whose `resumeAt` is immediate is re-attempted at
   *   most once per {@link TranslationEngine.QUOTA_RESUME_MIN_INTERVAL_MS},
   *   whatever the tick period.
   * - **No collateral failures.** When the run's session can no longer see ANY
   *   free-tier bucket (its credentials went away with a relocked vault or an
   *   expired session), re-planning would classify every pair as
   *   permanently-unservable and FAIL it. The run is left parked instead — a
   *   manual resume (or resume-with-module) under a live session recovers it.
   *
   * The pass also adopts the parks a restart left behind (see
   * {@link adoptPersistedParks}), so a park never depends on the process that
   * created it still being alive.
   *
   * `opts` is the vault-unlock nudge's entry point:
   * - `fallbackSessionId` — a session to stand in for runs whose OWN captured
   *   session did not survive the restart. Applied only to a run of the
   *   CALLING tenant (a session must never cross tenants) that has no session
   *   of its own.
   * - `force` — skip the per-run re-attempt throttle for this pass (an unlock
   *   is a real state change, not a tick). Applied to the CALLING tenant's own
   *   runs only: another tenant's park learned nothing from this unlock, so it
   *   keeps its ordinary throttle. Quota parks must still be due; feedback
   *   parks are checked against live at-floor capacity on every eligible pass.
   *
   * @returns how many runs were actually re-dispatched.
   */
  async sweepQuotaResumes(
    now: number = Date.now(),
    opts?: { fallbackSessionId?: string; force?: boolean },
  ): Promise<number> {
    if (this.quotaSweepInFlight) return 0;
    this.quotaSweepInFlight = true;
    try {
      await this.adoptPersistedParks();
      // Read the ambient tenant HERE, not inside `attempt`: the attempt runs
      // inside runWithTenant(tenant, …), which re-scopes the ambient tenant to
      // the RUN's own — the guards below would then compare the run against
      // itself and always pass.
      const callerTenant = getCurrentTenant();
      const due = [...this.runs.values()].filter((status) => {
        // `force` is news about the CALLER's own state (their vault just
        // unlocked), so it may only waive the throttle on the caller's own
        // runs. Another tenant's park keeps its ordinary throttle — same
        // both-sides-known guard the fallback session uses below.
        const owner = this.runTenants.get(status.runId) ?? this.queuedTenants.get(status.runId);
        const forceThisRun =
          opts?.force === true &&
          owner?.userId !== undefined &&
          owner.userId === callerTenant?.userId;
        return this.isQuotaResumeDue(status, now, forceThisRun);
      });
      let resumed = 0;
      for (const status of due) {
        const { runId, projectId } = status;
        // Per-project dispatch guard. It matters most for adopted parks:
        // `resume`'s own guard only covers a run IT adopts, so without this a
        // park adopted here could start alongside a run that began before the
        // adoption — and a restart can hand back SEVERAL parks for one
        // project, which would then all start at once. Deliberately not
        // stamped as an attempt: the project frees up on its own and the next
        // tick should retry immediately.
        if (this.hasDispatchingProjectRun(projectId, runId)) continue;
        this.lastQuotaResumeAttempt.set(runId, now);
        const tenant = this.runTenants.get(runId) ?? this.queuedTenants.get(runId);
        const attempt = async (): Promise<boolean> => {
          const ownSession = this.runSessions.get(runId) ?? this.queuedSessions.get(runId);
          // A fallback session (the vault-unlock nudge) may only stand in for a
          // run whose own captured session did not survive the restart AND
          // whose tenant is the calling one — a session must never cross
          // tenants. Both sides must be KNOWN and equal: a run with no captured
          // tenant is not "everyone's", it is unattributable, so it gets
          // nothing. (Local mode still matches: both are 'local'.)
          const fallbackApplies =
            opts?.fallbackSessionId !== undefined &&
            ownSession === undefined &&
            tenant?.userId !== undefined &&
            tenant.userId === callerTenant?.userId;
          const sessionId = ownSession ?? (fallbackApplies ? opts?.fallbackSessionId : undefined);
          if (!(await this.hasAnyFreewayBucket(projectId, sessionId))) {
            this.logger.info('translation:quota-sweep-skipped', {
              runId,
              reason: NO_BUCKETS_SKIP_REASON,
            });
            // Record WHY on the run itself: a skipped run stays parked
            // indefinitely (and keeps blocking its project's queue), so the
            // reason must be visible to the user, not just in the log.
            await this.markQuotaResumeSkipped(projectId, status, NO_BUCKETS_SKIP_REASON);
            return false;
          }
          if (
            status.waitingForQuota?.reason === 'below-target' &&
            !(await this.hasServableBelowTargetFloor(status, sessionId, now))
          ) {
            return false;
          }
          if (!this.isParkedForQuota(status) || this.hasDispatchingProjectRun(projectId, runId)) {
            return false;
          }
          const waiting = status.waitingForQuota!;
          const ready = waiting.pairs.filter(
            (pair) =>
              pair.belowTargetNeededTier !== undefined ||
              (pair.quotaResumeAt ?? waiting.resumeAt) <= now,
          );
          if (ready.length === 0) return false;
          if (ready.length < waiting.pairs.length) {
            await this.resumeWaitingForQuota(projectId, runId, status, ready, sessionId);
            return true;
          }
          // The run's own captured session is the right one when it has one
          // (there is no requesting caller) — passing it explicitly is what
          // resumeWaitingForQuota would fall back to anyway; only the nudge's
          // fallback adds anything.
          // Null means nothing was resumable after all (e.g. the run went
          // terminal between the scan and here) — not a re-dispatch.
          return (await this.resume(projectId, runId, sessionId)) !== null;
        };
        try {
          if (await (tenant ? runWithTenant(tenant, attempt) : attempt())) resumed++;
        } catch (err) {
          this.logger.warn('translation:quota-sweep-failed', {
            runId,
            error: toErrorMessage(err),
          });
        }
      }
      // Runs still Running: re-plan their own due parks in place.
      for (const status of [...this.runs.values()]) {
        if (status.status !== RunStatusCode.Running || !status.waitingForQuota?.pairs.length) {
          continue;
        }
        const { runId, projectId } = status;
        const tenant = this.runTenants.get(runId) ?? this.queuedTenants.get(runId);
        const redispatch = () => this.redispatchDueParks(projectId, runId, now);
        try {
          if ((await (tenant ? runWithTenant(tenant, redispatch) : redispatch())) > 0) resumed++;
        } catch (err) {
          this.logger.warn('translation:quota-sweep-failed', {
            runId,
            error: toErrorMessage(err),
          });
        }
      }
      return resumed;
    } finally {
      this.quotaSweepInFlight = false;
    }
  }

  /**
   * Adopt the free-quota parks that only the RunStore knows about — once per
   * process, at the head of the first sweep pass.
   *
   * A park outlives the process by design (it can last until tomorrow's
   * reset), but the sweep walks in-memory runs, so after a restart the park
   * exists only in the store and the run would sit paused until a manual
   * resume. The scan is cross-tenant (a system read on the raw pool — see
   * `storage/quota-parked-runs.ts`), so each adopted run also gets its OWN
   * tenant re-established here; every later touch runs inside it.
   *
   * Once, not every tick: from the adoption on, the ordinary in-memory pass
   * owns these runs (throttle, skip reasons, resume), and a run already in
   * memory is never overwritten by its persisted copy.
   */
  private async adoptPersistedParks(): Promise<void> {
    if (this.parkAdoptionDone) return;
    try {
      const parked = await (this._listParkedRuns ?? listQuotaParkedRuns)();
      let adopted = 0;
      for (const row of parked) {
        if (this.runs.has(row.runId)) continue;
        if (!this.isParkedForQuota(row.status)) continue;
        this.runs.set(row.runId, row.status);
        this.runTenants.set(row.runId, { userId: row.tenantId });
        adopted++;
      }
      if (adopted > 0) {
        this.logger.info('translation:quota-park-adopted', { count: adopted });
      }
      this.parkAdoptionDone = true;
    } catch (err) {
      // The flag stays unset deliberately: a failed scan (the DB briefly down
      // at boot) retries on the next tick rather than silently stranding the
      // parks for the life of the process.
      this.logger.warn('translation:quota-park-adopt-failed', { error: toErrorMessage(err) });
    }
  }

  /**
   * Stamp `waitingForQuota.skipReason` on a run the auto-resume declined to
   * re-plan and persist it, so an indefinitely-parked run can explain itself.
   * Best-effort: a failed write never propagates into the sweep.
   */
  private async markQuotaResumeSkipped(
    projectId: string,
    status: RunStatus,
    reason: string,
  ): Promise<void> {
    const waiting = status.waitingForQuota;
    if (!waiting || waiting.skipReason === reason) return;
    waiting.skipReason = reason;
    await this.runStore.updateRun(projectId, status).catch((err: unknown) => {
      this.logger.warn('translation:quota-skip-persist-failed', {
        runId: status.runId,
        error: toErrorMessage(err),
      });
    });
  }

  /**
   * Undo a park-clearing re-dispatch that never got off the ground: `startRun`
   * threw, so the run is neither running nor parked — an invisible, permanently
   * stuck state. Put the pairs back (dropping any stale skip reason but
   * restoring the prior `reason` label verbatim), re-pause the run and
   * persist, then let the caller rethrow.
   */
  private async restoreQuotaPark(
    projectId: string,
    status: RunStatus,
    park: NonNullable<RunStatus['waitingForQuota']>,
  ): Promise<void> {
    const { skipReason: _skipReason, ...restored } = park;
    status.waitingForQuota = restored;
    status.status = RunStatusCode.Paused;
    this.queue.pauseRun(status.runId);
    await this.runStore.updateRun(projectId, status).catch((err: unknown) => {
      this.logger.warn('translation:quota-park-restore-failed', {
        runId: status.runId,
        error: toErrorMessage(err),
      });
    });
  }

  /**
   * A parked run the sweep may re-plan right now (see {@link sweepQuotaResumes}).
   * `force` waives only the per-run re-attempt throttle. A feedback park is
   * checked regardless of its estimate; the sweep verifies its floor before
   * resuming. The caller decides `force` per run for the unlocking tenant.
   */
  private isQuotaResumeDue(status: RunStatus, now: number, force = false): boolean {
    if (!this.isParkedForQuota(status)) return false;
    if (
      status.waitingForQuota?.reason !== 'below-target' &&
      (status.waitingForQuota?.resumeAt ?? 0) > now
    )
      return false;
    if (force) return true;
    const last = this.lastQuotaResumeAttempt.get(status.runId);
    return last === undefined || now - last >= TranslationEngine.QUOTA_RESUME_MIN_INTERVAL_MS;
  }

  /**
   * Whether this project/session can see any free-tier bucket at all. Zero
   * buckets means a re-plan would mark every pair permanently unservable
   * (`freeway-no-buckets`), which is right for a real "nothing can ever serve
   * this" but wrong for "this session lost its credentials" — so the sweep
   * checks first and leaves such runs parked.
   */
  private async hasAnyFreewayBucket(
    projectId: string,
    sessionId: string | undefined,
  ): Promise<boolean> {
    const global = await this.globalConfigStore.load();
    const project = await this.projectStore.loadProject(projectId);
    const projectEntries = project.moduleConfigs as Record<
      string,
      ProjectModuleConfigEntry | undefined
    >;
    const deps = this.freewayBucketDeps(global, projectEntries, sessionId);
    const buckets = await loadBucketViews(Date.now(), deps);
    return buckets.length > 0;
  }

  private async hasServableBelowTargetFloor(
    status: RunStatus,
    sessionId?: string,
    now = Date.now(),
  ): Promise<boolean> {
    const waiting = status.waitingForQuota;
    if (!waiting?.belowTarget) return false;
    const global = await this.globalConfigStore.load();
    const project = await this.projectStore.loadProject(status.projectId);
    const entries = await this.stringStore.load(status.projectId);
    const entryById = new Map(entries.map((entry) => [entry.id, entry]));
    const buckets = await loadBucketViews(
      now,
      this.freewayBucketDeps(global, project.moduleConfigs, sessionId),
    );
    const minBand = freewayMinBand(status.request) ?? 1;
    for (const pair of waiting.pairs) {
      if (
        pair.belowTargetNeededTier === undefined &&
        (pair.quotaResumeAt ?? waiting.resumeAt) > now
      )
        continue;
      const entry = entryById.get(pair.entryId);
      if (
        !entry ||
        isExcludedFromTranslation(entry) ||
        pair.targetLanguage === project.sourceLanguage
      ) {
        return true;
      }
      const job = toFreewayJob({
        entry,
        targetLanguage: pair.targetLanguage,
        moduleId: FREEWAY_MODULE_ID,
        ruleId: null,
      });
      const band = Math.max(
        pair.belowTargetNeededTier ?? 1,
        difficultyBand(job),
        minBand,
      ) as DifficultyBand;
      const group: JobGroup = { targetLanguage: pair.targetLanguage, band, jobs: [job] };
      if (buckets.some((bucket) => isEligible(bucket, group, now))) return true;
    }
    return false;
  }

  /**
   * Escape hatch for a run parked on free quota: re-dispatch exactly its parked
   * pairs onto ONE explicitly chosen module, bypassing Freeway entirely (the
   * user is knowingly spending their own paid quota rather than waiting for the
   * free pool). Same in-place retry shape as {@link resumeWaitingForQuota}, so
   * the run keeps its identity, tallies and usage.
   *
   * Refuses (with a reason, never a throw) for anything but a drained parked
   * run and a registered, enabled, credentialed module — see
   * {@link ResumeWithModuleResult}.
   */
  async resumeWithModule(
    projectId: string,
    runId: string,
    moduleId: string,
    sessionId?: string,
  ): Promise<ResumeWithModuleResult> {
    // Restart-safe: fall back to the persisted row, which is adopted below.
    const inMemory = this.runs.get(runId);
    const status = inMemory ?? (await this.runStore.getRun(projectId, runId));
    if (!status) return { ok: false, reason: 'not-found' };
    const waiting = status.waitingForQuota;
    if (status.status !== RunStatusCode.Paused || !waiting || waiting.pairs.length === 0) {
      return { ok: false, reason: 'not-parked' };
    }
    if (!this.isParkedForQuota(status)) return { ok: false, reason: 'not-drained' };
    // Adoption (restart) path only: an in-memory parked run IS its project's
    // active run, so the guard would always trip for it. A run being adopted,
    // though, must not start alongside a run already active/starting there.
    if (
      !inMemory &&
      (this.hasActiveProjectRun(projectId) || this.startingProjects.has(projectId))
    ) {
      return { ok: false, reason: 'project-busy' };
    }
    const availability = await this.moduleAvailability(projectId, moduleId, sessionId);
    if (availability !== 'ok') return { ok: false, reason: availability };

    const parked = [...waiting.pairs];
    const originalTotal = status.total;
    const park = { ...waiting, pairs: parked };
    this.runs.set(runId, status);
    delete status.waitingForQuota;
    this.queue.resumeRun(runId);
    try {
      await this.startRun(
        runId,
        projectId,
        this.parkedRetryRequest(status, parked),
        sessionId ?? this.runSessions.get(runId) ?? this.queuedSessions.get(runId),
        status,
        true,
        this.queuedTenants.get(runId) ?? this.runTenants.get(runId) ?? getCurrentTenant(),
        moduleId,
        true,
      );
    } catch (err) {
      // See resumeWaitingForQuota: a dispatch that threw must leave the run
      // parked, not park-less and idle.
      status.total = originalTotal;
      await this.restoreQuotaPark(projectId, status, park);
      if (!inMemory) {
        // The adoption above put a run into memory that was not there before;
        // a failed start must not leave it there, where it would count toward
        // hasActiveProjectRun and wedge the project's queue. Unwind fully — the
        // restored store row is what a later resume re-adopts.
        this.queue.cancelRun(runId);
        this.forgetRun(runId);
      }
      throw err;
    }
    return { ok: true, status };
  }

  /**
   * Is `moduleId` a usable dispatch target for this project/session? Mirrors
   * the credential/enablement view the freeway bucket source uses (effective
   * config for enablement, registry metadata for credentials), including its
   * `getModule` fallback for injected registries without `getMetadata`, and
   * additionally refuses modules that must never receive a real translation
   * pass.
   */
  private async moduleAvailability(
    projectId: string,
    moduleId: string,
    sessionId: string | undefined,
  ): Promise<'ok' | 'unknown-module' | 'module-unavailable' | 'module-not-eligible'> {
    const module = this.moduleRegistry.getModule(moduleId);
    if (!module) return 'unknown-module';
    // The pseudo module is bound two-way to the synthetic `pseudo-test`
    // language (M7 special-cases it so real translations are never
    // overwritten). Choosing it here would write pseudo text over the run's
    // REAL target languages, which is exactly the invariant M7 protects.
    if (moduleId === PSEUDO_MODULE_ID || module.id === PSEUDO_MODULE_ID) {
      return 'module-not-eligible';
    }
    if (!module.capabilities.includes('translate')) return 'module-not-eligible';
    const global = await this.globalConfigStore.load();
    const project = await this.projectStore.loadProject(projectId);
    const projectEntry = (
      project.moduleConfigs as Record<string, ProjectModuleConfigEntry | undefined>
    )[moduleId];
    const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntry);
    if (!effective.enabled || effective.active === false) return 'module-unavailable';
    if (!this.moduleRegistry.getMetadata) return 'ok';
    const metadata = this.moduleRegistry.getMetadata(moduleId, sessionId, false, global);
    if (!metadata || metadata.credentialStatus !== 'ok') return 'module-unavailable';
    return 'ok';
  }

  /**
   * Reorder the project's pending queue. `runIds` lists the desired order;
   * queued runs not mentioned keep their relative order after the listed
   * ones. Returns the queued runs in their new order.
   */
  async reorderQueue(projectId: string, runIds: string[]): Promise<RunStatus[]> {
    const queued = this.queuedRunsForProject(projectId);
    const byId = new Map(queued.map((s) => [s.runId, s]));
    const ordered: RunStatus[] = [];
    for (const id of runIds) {
      const s = byId.get(id);
      if (!s) continue;
      ordered.push(s);
      byId.delete(id);
    }
    const rest = [...byId.values()].sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
    ordered.push(...rest);
    for (let i = 0; i < ordered.length; i++) {
      ordered[i].queuePosition = i + 1;
      await this.runStore.updateRun(projectId, ordered[i]);
    }
    return ordered;
  }

  hasInProgressProjectRun(projectId: string): boolean {
    return this.hasActiveProjectRun(projectId);
  }

  /** A run is "active" while it is running with jobs left, or paused. */
  private hasActiveProjectRun(projectId: string): boolean {
    for (const status of this.runs.values()) {
      if (status.projectId !== projectId) continue;
      if (status.status === RunStatusCode.Paused) return true;
      if (status.status !== RunStatusCode.Running) continue;
      if (status.completed + status.failed >= status.total) continue;
      return true;
    }
    return false;
  }

  /**
   * Is some OTHER run for this project mid-dispatch right now (starting, or
   * running with work left)? The quota sweep's guard: a parked run counts as
   * "active" by {@link hasActiveProjectRun}, so two sibling parks would block
   * each other forever under that test — what actually must not overlap is a
   * second DISPATCH pass over the same project.
   */
  private hasDispatchingProjectRun(projectId: string, exceptRunId: string): boolean {
    if (this.startingProjects.has(projectId)) return true;
    for (const status of this.runs.values()) {
      if (status.projectId !== projectId || status.runId === exceptRunId) continue;
      if (status.status !== RunStatusCode.Running) continue;
      if (status.completed + status.failed >= status.total) continue;
      return true;
    }
    return false;
  }

  private hasQueuedProjectRun(projectId: string): boolean {
    for (const status of this.runs.values()) {
      if (status.projectId === projectId && status.status === RunStatusCode.Queued) return true;
    }
    return false;
  }

  /** All Queued runs for a project, in insertion order (callers apply their own ordering). */
  private queuedRunsForProject(projectId: string): RunStatus[] {
    return [...this.runs.values()].filter(
      (s) => s.projectId === projectId && s.status === RunStatusCode.Queued,
    );
  }

  // Two near-simultaneous enqueues for the same project can each read `runs`
  // before the other persists, so both compute the same position. The
  // tiebreak in maybeStartNextQueued falls back to startedAt, so impact is
  // cosmetic ordering only.
  private nextQueuePosition(projectId: string): number {
    let max = 0;
    for (const status of this.runs.values()) {
      if (status.projectId !== projectId || status.status !== RunStatusCode.Queued) continue;
      if (status.queuePosition !== undefined && status.queuePosition > max) {
        max = status.queuePosition;
      }
    }
    return max + 1;
  }

  /** Fire-and-forget wrapper so completion paths never await queue chaining. */
  private startNextQueued(projectId: string): void {
    void this.maybeStartNextQueued(projectId).catch((err) => {
      this.logger.error('translation:queue-start-failed', {
        projectId,
        error: sanitizeLogObject({ m: toErrorMessage(err) }).m,
      });
    });
  }

  private async maybeStartNextQueued(projectId: string): Promise<void> {
    if (this.hasActiveProjectRun(projectId) || this.startingProjects.has(projectId)) return;
    const queued = this.queuedRunsForProject(projectId).sort(
      (a, b) =>
        (a.queuePosition ?? Number.MAX_SAFE_INTEGER) -
          (b.queuePosition ?? Number.MAX_SAFE_INTEGER) || a.startedAt - b.startedAt,
    );
    const next = queued[0];
    if (!next) return;
    // This drain runs OFF any request context (fired via startNextQueued
    // from the preceding run's completion). Re-establish THIS run's enqueue-time
    // tenant for the defensive failed-writes, as startQueuedRun does for the start.
    const tenant = this.queuedTenants.get(next.runId);
    if (!next.request) {
      // Defensive: a queued run without its request cannot be routed.
      next.status = RunStatusCode.Failed;
      next.finishedAt = Date.now();
      const persist = () => this.runStore.updateRun(projectId, next).catch(() => {});
      await (tenant ? runWithTenant(tenant, persist) : persist());
      await this.maybeStartNextQueued(projectId);
      return;
    }
    try {
      await this.startQueuedRun(next);
    } catch (err) {
      this.logger.error('translation:queue-start-failed', {
        runId: next.runId,
        projectId,
        error: sanitizeLogObject({ m: toErrorMessage(err) }).m,
      });
      next.status = RunStatusCode.Failed;
      next.finishedAt = Date.now();
      const persist = () => this.runStore.updateRun(projectId, next).catch(() => {});
      await (tenant ? runWithTenant(tenant, persist) : persist());
      await this.maybeStartNextQueued(projectId);
    }
  }

  /**
   * Starts a queued run under the session and tenant it was queued with. Only a
   * deferred {@link retryFailed} has failures already: then exactly those pairs are
   * translated again, not the full original scope in the run's `request`.
   *
   * If the start fails early, the run is still queued, and the drain at the end of
   * {@link startRun} tries it once more in the same way.
   */
  private async startQueuedRun(status: RunStatus): Promise<void> {
    const { runId, projectId, request } = status;
    const retryRequest = this.failedRetryRequest(status);
    await this.startRun(
      runId,
      projectId,
      retryRequest ?? request ?? { entryIds: [], targetLanguages: [], reTranslate: false },
      this.queuedSessions.get(runId),
      status,
      retryRequest !== undefined,
      this.queuedTenants.get(runId) ?? getCurrentTenant(),
    );
  }

  /**
   * The Router signature requires `availableModules`. We extract the set of
   * module ids referenced by the rules themselves so routing can fall through
   * when a rule's moduleId is unknown; `processBatchJob` does the authoritative
   * check against the live registry.
   *
   * The pseudo module is always included: it is statically compiled in, needs
   * no credentials, and is hard-bound to the synthetic `pseudo-test` language,
   * so `pseudo-test` jobs must route without requiring a user-defined rule
   * (just enable the module + add the language). If the module is not actually
   * enabled, `processBatchJob` still reports `module-disabled` authoritatively.
   */
  private deriveAvailableModuleIds(rules: { moduleId: string }[]): { id: string }[] {
    return deriveAvailableModuleIds(rules);
  }

  /**
   * The entry's existing translation in `referenceLanguage`, attached to jobs
   * as LLM prompt context. Undefined when no reference language was requested,
   * it equals the job's target, or the entry has no text in it.
   */
  private jobReference(
    entry: StringEntry,
    targetLanguage: string,
    referenceLanguage?: string,
  ): TranslationJob['reference'] {
    return jobReference(entry, targetLanguage, referenceLanguage);
  }

  /**
   * Bucket-source dependencies for this run. The injected overrides win (tests
   * supply a fake ledger); otherwise the engine builds the session-scoped
   * `moduleStatus` view the bucket source expects — enablement from the run's
   * effective module config, credentials from the registry's metadata for THIS
   * session. Fail-closed: an id the registry does not know contributes no
   * bucket. The `getModule` fallback exists only for injected registries that
   * do not implement `getMetadata` (the DI test seam); the live registry always
   * does.
   */
  private freewayBucketDeps(
    global: GlobalConfig,
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>,
    sessionId: string | undefined,
  ): BucketSourceDeps {
    if (this.freewayOverrides.moduleStatus) return this.freewayOverrides;
    return {
      ...this.freewayOverrides,
      moduleStatus: (moduleId: string) => {
        const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntries[moduleId]);
        const enabled = effective.enabled && effective.active !== false;
        if (!this.moduleRegistry.getMetadata) {
          return this.moduleRegistry.getModule(moduleId)
            ? { credentialed: true, enabled }
            : undefined;
        }
        const metadata = this.moduleRegistry.getMetadata(moduleId, sessionId, true, global);
        return metadata && freewayModuleStatusOf(metadata, enabled);
      },
    };
  }

  /**
   * The key the check of the used quota asks a provider with: the one this
   * run's requests go out with, or none. The answer replaces the count the run
   * goes by, so another account's answer would be wrong for it.
   */
  private async credentialForFreewayProbe(
    sessionId: string | undefined,
    deps: BucketSourceDeps,
  ): Promise<(moduleId: string, envVar: string) => string | undefined> {
    const picks = new Map(
      (await loadFreewayPicks(deps)).filter((p) => !p.disabled).map((p) => [p.moduleId, p.pick]),
    );
    return (moduleId, envVar) =>
      freewayProbeCredential(picks.get(moduleId) ?? {}, envVar, (vaultKey) =>
        credentialStore.getOptional(vaultKey, sessionId),
      );
  }

  /**
   * The instance that Freeway uses at the provider of this bucket right now, or
   * why it leaves the provider out.
   */
  private async freewayInstanceNow(
    bucketKey: string,
    deps: BucketSourceDeps,
  ): Promise<{ moduleId: string } | { leftOut: string }> {
    const [provider] = await loadFreewayPicks(deps, freewayBucketBaseModuleId(bucketKey));
    if (!provider) return { leftOut: 'provider-gone' };
    if (provider.disabled) return { leftOut: 'disabled' };
    const { moduleId, leftOut } = provider.pick;
    return leftOut === undefined && moduleId !== undefined
      ? { moduleId }
      : { leftOut: leftOut ?? 'no-key' };
  }

  /**
   * Whether `sender` may send the next request on this bucket, and why not. Every
   * look of a run comes here. A module reads its key when a call begins and keeps
   * it until the call ends, so during a call `sender` has the key it began with.
   */
  private async freewayVerdict(
    bucketKey: string,
    sender: { moduleId: string | null | undefined; key?: string },
    deps: BucketSourceDeps,
    keyOf: FreewayKeyReader,
  ): Promise<FreewayVerdict> {
    const instance = await this.freewayInstanceNow(bucketKey, deps);
    if ('leftOut' in instance) {
      return instance.leftOut === 'locked'
        ? { kind: 'locked' }
        : { kind: 'left-out', reason: instance.leftOut };
    }
    const { moduleId } = instance;
    if (moduleId !== sender.moduleId) return { kind: 'other-instance', moduleId };
    return isKeyReplaced(sender.key, keyOf(moduleId)) ? { kind: 'key-replaced' } : { kind: 'send' };
  }

  /** Reads the key a module runs on right now, or nothing while the vault is locked. */
  private freewayKeyReader(sessionId: string | undefined): FreewayKeyReader {
    return (moduleId) => {
      if (!moduleId) return undefined;
      const vaultKey = this.moduleRegistry.getMetadata?.(moduleId, sessionId, true)?.vaultKey;
      return vaultKey === undefined ? undefined : credentialStore.getOptional(vaultKey, sessionId);
    };
  }

  /**
   * Where a module writes its log lines. A request that was held back isn't in
   * there: the module takes it for a failed one, but the provider never saw it.
   */
  private moduleLogSink(): (
    level: 'info' | 'warn' | 'error',
    message: string,
    metadata?: Record<string, unknown>,
  ) => void {
    return (level, message, metadata) => {
      if (metadata?.error !== REQUEST_WITHHELD_MESSAGE) this.logger[level](message, metadata);
    };
  }

  /**
   * The project's own module settings as they are now, from the same place a run
   * reads them at its start. If they can't be read, `before` still counts.
   */
  private async projectEntriesNow(
    projectId: string,
    before: Record<string, ProjectModuleConfigEntry | undefined>,
  ): Promise<Record<string, ProjectModuleConfigEntry | undefined>> {
    try {
      const project = await this.projectStore.loadProject(projectId);
      return project.moduleConfigs as Record<string, ProjectModuleConfigEntry | undefined>;
    } catch (err) {
      this.logger.warn('translation:freeway-project-settings-unavailable', {
        projectId,
        error: toErrorMessage(err),
      });
      return before;
    }
  }

  /**
   * Resolve this run's `freeway` decisions against live quota and turn each
   * assignment into dispatch groups tagged with the bucket they were planned
   * on. Pairs no bucket can ever serve become controlled failures; pairs that
   * only lack quota right now are parked on `waitingForQuota` and excluded from
   * dispatch (they still count toward `total` — see
   * {@link finalizeTranslationTerminal}).
   */
  private async resolveFreewayGroups(args: {
    runId: string;
    status: RunStatus;
    decisions: RoutingDecision[];
    global: GlobalConfig;
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>;
    sessionId: string | undefined;
    isBatch: (moduleId: string | null) => boolean;
    resolveBatchMode: (moduleId: string) => ModuleBatchMode;
    bucketKeys: Map<RoutingDecision[], string>;
    /** Set for a batch whose band floor the plan relaxed one tier — see Addendum G. */
    degraded: Map<RoutingDecision[], Assignment['degraded']>;
    /** Populated per batch with its rate-governor admission descriptor. */
    admissions: Map<RoutingDecision[], Admission>;
    /** Populated per batch with the priority this plan captured. */
    priorities: Map<RoutingDecision[], FreewayPriority>;
  }): Promise<RoutingDecision[][]> {
    const {
      runId,
      status,
      decisions,
      isBatch,
      resolveBatchMode,
      bucketKeys,
      degraded,
      admissions,
      priorities,
    } = args;
    const priority = freewayPriorityOf(args.global);
    const now = Date.now();
    const deps = this.freewayBucketDeps(args.global, args.projectEntries, args.sessionId);
    // Read once for both, so that the check below asks about the account that
    // `loadBucketViews` sends the requests through.
    const bucketStates = await (deps.ledger ?? getFreewayLedgerStore()).listBuckets();
    const credentialFor = await this.credentialForFreewayProbe(args.sessionId, {
      ...deps,
      bucketStates,
    });
    // Best-effort, time-bounded correction against provider-authoritative
    // usage (DeepL/OpenRouter) before reading the ledger for this run's
    // resolution — never lets a slow/unreachable provider stall run start,
    // and never throws (awaitAllWithTimeout treats a rejection as settled).
    // The race only picks a winner, so the loser is cancelled here: its reply
    // would SET the window cell back over every dispatch this run records in
    // the meantime, and Node's fetch would otherwise hold the socket open.
    const probeAbort = new AbortController();
    await awaitAllWithTimeout(
      [
        syncAuthoritativeUsage(now, {
          ledger: deps.ledger,
          signal: probeAbort.signal,
          credentialFor,
        }),
      ],
      1500,
    );
    probeAbort.abort();
    const buckets = await loadBucketViews(now, { ...deps, bucketStates });
    const minBand = freewayMinBand(status.request);
    const resolution = resolveFreewayDecisions(decisions, buckets, now, {
      ...(minBand !== undefined ? { minBand } : {}),
      priority,
      belowTarget:
        args.global.settings?.freewayAlwaysContinueBelowTarget || status.belowTargetAccepted
          ? 'allow'
          : 'ask',
    });
    this.logger.info('translation:freeway-resolved', {
      runId,
      assigned: resolution.assignedGroups.map((g) => ({
        bucketKey: g.bucketKey,
        jobs: g.decisions.length,
        batchSize: g.batchSize,
      })),
      deferred: resolution.deferred?.pairs.length ?? 0,
      needsConfirmation: resolution.needsConfirmation.length,
      blocked: resolution.blocked.length,
    });
    for (const assignment of resolution.assignedGroups) {
      const lang = assignment.decisions[0]?.targetLanguage ?? '?';
      const view = buckets.find((b) => b.bucketKey === assignment.bucketKey);
      this.recordFreewayDetail(
        runId,
        `${lang}×${assignment.decisions.length} → ${assignment.bucketKey} (batch ${assignment.batchSize}, ${formatBucketHeadroom(view)})`,
      );
    }
    if (resolution.blocked.length > 0) {
      await this.recordFreewayBlocked(
        runId,
        status,
        resolution.blocked,
        buckets,
        args.global,
        args.sessionId,
      );
    }
    // Cancelled during one of the waits above: a run that is over parks nothing.
    if (status.status === RunStatusCode.Cancelled) return [];
    if (resolution.deferred) {
      this.deferPairsForQuota(
        status,
        resolution.deferred.pairs,
        resolution.deferred.resumeAt,
        resolution.deferred.reason ?? 'quota',
      );
      this.recordFreewayDetail(
        runId,
        formatDeferralDetail(
          resolution.deferred.pairs.length,
          resolution.deferred.resumeAt,
          resolution.deferred.reason,
        ),
      );
    }
    for (const confirmation of resolution.needsConfirmation) {
      this.parkBelowTarget(status, confirmation);
    }
    // Seed the governor with the live headroom this plan was resolved against,
    // for exactly the buckets the plan actually assigned — an unassigned
    // bucket has nothing dispatching against it this pass, so seeding it would
    // only cost a map entry no admission check will ever consult.
    // `requireTenant().userId` is the governor's tenant id — the same value
    // `freeway_usage` is RLS-scoped on.
    const tenantId = requireTenant().userId;
    for (const assignment of resolution.assignedGroups) {
      const view = buckets.find((b) => b.bucketKey === assignment.bucketKey);
      if (view === undefined) continue;
      this.governor.seed(
        { tenantId, bucketKey: view.bucketKey, poolKey: view.poolKey },
        {
          rpm: view.rpm,
          tpm: view.tpm,
          poolRpm: view.poolRpm,
          minuteRequests: view.remainingMinuteRequests,
          minuteTokens: view.remainingMinuteTokens,
          poolMinuteRequests: view.poolRemainingMinuteRequests,
          minuteResetAt: view.minuteResetAt,
        },
        now,
      );
    }
    const groups: RoutingDecision[][] = [];
    // Same-(bucket, band) assignments a mixed-batch-capable provider can serve
    // in one request are merged first; everything else passes through as its
    // own assignment (see packAssignedGroups).
    for (const group of packAssignedGroups(resolution.assignedGroups, buckets)) {
      // A merged group must NOT go through groupDecisions: its language-mode
      // partitioning would split the languages straight back apart.
      const batches = group.packedLanguages
        ? chunkPackedDecisions(group.decisions, group.batchSize)
        : groupDecisions(group.decisions, isBatch, resolveBatchMode, {
            customBatchSize: group.batchSize,
          });
      if (group.packedLanguages) {
        this.recordFreewayDetail(
          runId,
          formatPackDetail(group.packedLanguages, batches.length, group.bucketKey),
        );
      }
      const view = buckets.find((b) => b.bucketKey === group.bucketKey);
      for (const batch of batches) {
        bucketKeys.set(batch, group.bucketKey);
        priorities.set(batch, priority);
        if (group.degraded) degraded.set(batch, group.degraded);
        // The projection is the batch's OWN combined size, not per-decision:
        // `avgChars` is the mean source length across the batch, so
        // multiplying back by its length recovers the batch total —
        // `projectedRequestTokens` estimates tokens for the ONE provider
        // call this batch will make.
        const avgChars =
          batch.length === 0
            ? 0
            : Math.round(
                batch.reduce((sum, d) => sum + d.entry.sourceText.length, 0) / batch.length,
              );
        admissions.set(batch, {
          key: { tenantId, bucketKey: group.bucketKey, poolKey: view?.poolKey },
          projectedTokens: projectedRequestTokens(view ?? {}, avgChars * batch.length),
        });
        groups.push(batch);
      }
    }
    status.freewayStats ??= {
      plannedRequests: groups.length,
      actualRequests: 0,
      splits: 0,
      moves: [],
      salvagedStrings: 0,
      byModel: {},
    };
    await this.runStore.updateRun(status.projectId, status);
    return groups;
  }

  private parkBelowTarget(
    status: RunStatus,
    confirmation: ReturnType<typeof resolveFreewayDecisions>['needsConfirmation'][number],
  ): void {
    this.deferPairsForQuota(
      status,
      confirmation.pairs.map((pair) => ({
        ...pair,
        belowTargetNeededTier: confirmation.neededTier,
        ...(confirmation.bestIsTooSlow ? { belowTargetSlowModelId: confirmation.bestModelId } : {}),
      })),
      confirmation.resumeAt ?? NO_FLOOR_RESUME_AT,
      'below-target',
      {
        strings: new Set(confirmation.pairs.map((pair) => pair.entryId)).size,
        languages: [...new Set(confirmation.pairs.map((pair) => pair.targetLanguage))],
        bestTier: confirmation.bestTier,
        neededTier: confirmation.neededTier,
        bestModelId: confirmation.bestModelId,
        resumeAt: confirmation.resumeAt,
      },
    );
  }

  /**
   * Record (entry, language) pairs Freeway can never serve as controlled
   * failures — same accounting and aggregated logging as the pre-dispatch
   * reasons, so the UI's per-entry error list and fix hint stay complete.
   *
   * `buckets` are the views the pairs were found blocked against. When one of
   * them would take the language but for its rejected key, the pairs fail as
   * `freeway-bad-credentials` (code `auth`, naming that provider), and when only
   * the project's own switches keep a provider away as `freeway-off-in-project`
   * (naming the instance): the fix is the key or that switch then, not another
   * provider, which is what `freeway-no-buckets` asks for.
   */
  private async recordFreewayBlocked(
    runId: string,
    status: RunStatus,
    pairs: RunEntryLanguagePair[],
    buckets: readonly BucketView[] | undefined,
    global: GlobalConfig,
    sessionId: string | undefined,
  ): Promise<void> {
    if (pairs.length === 0) return;
    // Without any project rows only the workspace's switches count. If they can't
    // be read, that only costs the better reason: the pairs still have to fail.
    const workspace = await loadBucketViews(
      Date.now(),
      this.freewayBucketDeps(global, {}, sessionId),
    ).catch(() => []);
    // Somebody can have cancelled the run meanwhile. Its last state is saved then
    // and must not get failed strings afterwards.
    if (status.status === RunStatusCode.Cancelled) return;
    const causeFor = (language: string): Pick<ControlledFailureGroup, 'reason' | 'moduleId'> => {
      const rejected = buckets && badCredentialModule(buckets, language);
      if (rejected) return { reason: 'freeway-bad-credentials', moduleId: rejected };
      const off = buckets && offInProjectModule(buckets, workspace, language);
      if (off) return { reason: 'freeway-off-in-project', moduleId: off };
      return { reason: 'freeway-no-buckets', moduleId: FREEWAY_MODULE_ID };
    };
    const groups = new Map<string, ControlledFailureGroup>();
    for (const { entryId, targetLanguage } of pairs) {
      let group = groups.get(targetLanguage);
      if (!group) {
        group = { ...causeFor(targetLanguage), targetLanguage, count: 0, entryIds: [] };
        groups.set(targetLanguage, group);
      }
      group.count++;
      group.entryIds.push(entryId);
      this.recordFailure(
        status,
        entryId,
        targetLanguage,
        group.reason,
        controlledFailureCode(group.reason),
      );
    }
    this.logAggregatedControlledFailures(runId, status, [...groups.values()]);
  }

  /**
   * Park (entry, language) pairs until free quota returns. Merges with any
   * pairs a sibling batch already parked (dedup by pair, earliest resume wins);
   * the pairs count toward neither `completed` nor `failed`.
   *
   * Feedback takes precedence over provider errors, which take precedence
   * over quota. A pair's target tier stays with it for the resume sweep.
   */
  private deferPairsForQuota(
    status: RunStatus,
    pairs: Array<
      RunEntryLanguagePair & { belowTargetNeededTier?: number; belowTargetSlowModelId?: string }
    >,
    resumeAt: number,
    reason?: 'quota' | 'provider-error' | 'below-target',
    belowTarget?: NonNullable<RunStatus['waitingForQuota']>['belowTarget'],
  ): void {
    if (pairs.length === 0) return;
    const pendingPairs = pairs.map((pair) => ({
      ...pair,
      ...this.foundFor(status.runId, pair.entryId, pair.targetLanguage),
      ...(reason === 'below-target'
        ? {}
        : { quotaResumeAt: resumeAt, quotaReason: reason ?? 'quota' }),
    }));
    const existing = status.waitingForQuota;
    if (!existing) {
      const slowModelIds = belowTarget ? slowModelIdsOf(pendingPairs) : [];
      status.waitingForQuota = {
        resumeAt,
        pairs: pendingPairs,
        ...(reason ? { reason } : {}),
        ...(belowTarget
          ? {
              belowTarget: {
                ...belowTarget,
                ...(slowModelIds.length > 0 ? { slowModelIds } : {}),
              },
            }
          : {}),
      };
      this.refreshWaitingResumeAt(status);
      return;
    }
    const seen = new Map(existing.pairs.map((p) => [`${p.entryId}\0${p.targetLanguage}`, p]));
    for (const pair of pendingPairs) {
      const key = `${pair.entryId}\0${pair.targetLanguage}`;
      const previous = seen.get(key);
      if (previous) {
        if (pair.belowTargetSlowModelId !== undefined) {
          previous.belowTargetSlowModelId = pair.belowTargetSlowModelId;
        }
        if (pair.belowTargetNeededTier !== undefined) {
          previous.belowTargetNeededTier = Math.max(
            previous.belowTargetNeededTier ?? 0,
            pair.belowTargetNeededTier,
          );
        }
        if ('quotaResumeAt' in pair && pair.quotaResumeAt !== undefined) {
          previous.quotaResumeAt = Math.min(
            previous.quotaResumeAt ?? pair.quotaResumeAt,
            pair.quotaResumeAt,
          );
          previous.quotaReason = pair.quotaReason;
        }
        continue;
      }
      seen.set(key, pair);
      existing.pairs.push(pair);
    }
    existing.resumeAt = Math.min(existing.resumeAt, resumeAt);
    this.refreshWaitingResumeAt(status);
    if (
      reason === 'below-target' ||
      (existing.reason !== 'below-target' && existing.reason !== 'provider-error' && reason)
    ) {
      existing.reason = reason;
    }
    if (belowTarget) {
      const previous = existing.belowTarget;
      const pending = existing.pairs.filter((pair) => pair.belowTargetNeededTier !== undefined);
      const representative =
        !previous ||
        belowTarget.neededTier > previous.neededTier ||
        (belowTarget.neededTier === previous.neededTier && belowTarget.bestTier < previous.bestTier)
          ? belowTarget
          : previous;
      const slowModelIds = slowModelIdsOf(pending);
      existing.belowTarget = {
        ...(slowModelIds.length > 0 ? { slowModelIds } : {}),
        strings: new Set(pending.map((pair) => pair.entryId)).size,
        languages: [...new Set(pending.map((pair) => pair.targetLanguage))],
        bestTier: representative.bestTier,
        neededTier: representative.neededTier,
        bestModelId: representative.bestModelId,
        resumeAt:
          previous?.resumeAt == null
            ? belowTarget.resumeAt
            : belowTarget.resumeAt == null
              ? previous.resumeAt
              : Math.min(previous.resumeAt, belowTarget.resumeAt),
      };
    }
  }

  /**
   * The Freeway job group a set of decisions represents, derived from the
   * FIRST job's language and band. That derivation is only sound for a group
   * that is homogeneous in (target language, band) — true of a planner
   * assignment and of every call site here (all pass a single decision, or a
   * single-language part), but NOT of a packed mixed-target chunk. Anything
   * holding more than one language must be unpacked before it reaches this
   * (see dispatchFreewayBatch's unpack, and processBatchJob's entry-time
   * split).
   */
  private freewayJobGroup(decisions: RoutingDecision[]): JobGroup {
    const jobs = decisions.map(toFreewayJob);
    return {
      targetLanguage: jobs[0].targetLanguage,
      band: difficultyBand(jobs[0]),
      jobs,
    };
  }

  /**
   * Fresh bucket views + one re-validation of a batch's planned bucket.
   * `degradedFloor` re-validates a degraded batch (see Addendum G) against
   * the relaxed tier the plan already accepted, not the group's natural
   * (higher) floor — otherwise every degraded assignment would bounce
   * straight back to deferred the moment it reaches this coarse re-check,
   * since the bucket the plan chose is by construction below the natural floor.
   * `minBand` is the run's own tier floor and moves the OTHER way — it raises
   * the band, exactly as planning did — so the two are threaded separately and
   * never collapsed into one value.
   */
  private async revalidateFreewayBatch(
    decisions: RoutingDecision[],
    bucketKey: string,
    deps: BucketSourceDeps,
    now: number,
    degradedFloor?: DifficultyBand,
    minBand?: DifficultyBand,
    priority?: FreewayPriority,
    belowTargetConsent?: boolean,
  ): Promise<ReturnType<typeof revalidateGroup>> {
    const buckets = await loadBucketViews(now, deps);
    return revalidateGroup(
      { decisions, bucketKey, batchSize: decisions.length },
      buckets,
      now,
      freewayBandOpts(degradedFloor, minBand, priority, belowTargetConsent),
    );
  }

  /** Cool a bucket after a 429. Never fails the batch (a ledger write that
   * threw here would escape into the dispatch catch-all and FAIL pairs that
   * should only have been parked). `scope: 'pool'` cools the whole
   * account-wide pool a rate limit speaks for (see {@link coolBucket}). */
  private async coolFreewayBucket(
    bucketKey: string,
    now: number,
    retryAfterMs: number | undefined,
    deps: BucketSourceDeps,
    scope: 'bucket' | 'pool' = 'bucket',
    opts?: Parameters<typeof coolBucket>[5],
  ): Promise<void> {
    try {
      await coolBucket(bucketKey, now, retryAfterMs, deps, scope, opts);
    } catch (err) {
      this.logger.warn('translation:freeway-ledger-write-failed', {
        bucketKey,
        error: toErrorMessage(err),
      });
    }
  }

  /**
   * Ledger accounting for one provider call by default — `requests` overrides
   * that when the caller counted more (or fewer) actual provider calls, e.g.
   * a dispatch the provider layer split. Never fails the batch.
   */
  private async recordFreewayDispatch(
    bucketKey: string,
    results: readonly (TranslationResult | undefined)[],
    deps: BucketSourceDeps,
    requests = 1,
  ): Promise<void> {
    try {
      await recordDispatch(bucketKey, Date.now(), freewayUsageOf(results), deps, requests);
    } catch (err) {
      this.logger.warn('translation:freeway-ledger-write-failed', {
        bucketKey,
        error: toErrorMessage(err),
      });
    }
  }

  /** Chunk bounds [start, end) covering 0..len at the given size. */
  private static partBounds(len: number, size: number): Array<[number, number]> {
    const bounds: Array<[number, number]> = [];
    for (let start = 0; start < len; start += size) {
      bounds.push([start, Math.min(start + size, len)]);
    }
    return bounds;
  }

  /**
   * Bounds [start, end) of each contiguous run of one target language. A
   * mixed-target chunk keeps its languages in blocks (assignments concatenate
   * whole and chunkPackedDecisions only slices), so this is the chunk's own
   * language segmentation — one bound for a single-language batch.
   */
  private static languageBounds(
    jobs: readonly { targetLanguage: string }[],
  ): Array<[number, number]> {
    const bounds: Array<[number, number]> = [];
    let start = 0;
    for (let i = 1; i <= jobs.length; i++) {
      if (i === jobs.length || jobs[i].targetLanguage !== jobs[start].targetLanguage) {
        bounds.push([start, i]);
        start = i;
      }
    }
    return bounds;
  }

  /**
   * {@link TranslationEngine.partBounds} applied WITHIN each language segment,
   * so a forced re-chunk (strike cap, rescue-bucket char cap) never carves a
   * mixed part out of a packed chunk — a part that spans two languages would
   * be a mixed batch nobody planned for the bucket it lands on. Degenerates to
   * exactly `partBounds(jobs.length, size)` for a single-language batch.
   */
  private static cappedLanguageBounds(
    jobs: readonly { targetLanguage: string }[],
    size: number,
  ): Array<[number, number]> {
    const bounds: Array<[number, number]> = [];
    for (const [segmentStart, segmentEnd] of TranslationEngine.languageBounds(jobs)) {
      for (const [start, end] of TranslationEngine.partBounds(segmentEnd - segmentStart, size)) {
        bounds.push([segmentStart + start, segmentStart + end]);
      }
    }
    return bounds;
  }

  /**
   * Take a governor slot on the bucket a rerouted batch now targets, waiting
   * for its pacing slot / window as a queued batch would. Bounded: past
   * {@link REROUTE_ADMISSION_MAX_WAIT_MS} the call is charged to the governor
   * as a deficit and goes out anyway, so a saturated bucket delays a reroute
   * rather than stranding it. Returns the instant the call was admitted, and
   * whether it had to wait for that.
   */
  private async admitReroutedCall(
    admission: Admission,
    signal?: AbortSignal,
  ): Promise<{ at: number; waited: boolean }> {
    const deadline = Date.now() + REROUTE_ADMISSION_MAX_WAIT_MS;
    let waited = false;
    for (;;) {
      const now = Date.now();
      if (this.governor.tryAcquire(admission.key, admission.projectedTokens, now)) {
        return { at: now, waited };
      }
      // A cancelled run makes no call, so it is not charged.
      if (signal?.aborted) return { at: now, waited };
      if (now >= deadline) {
        this.governor.forceAcquire(admission.key, admission.projectedTokens, now);
        return { at: now, waited };
      }
      waited = true;
      const at = this.governor.nextAdmitAtFor(admission.key, now, admission.projectedTokens) ?? now;
      await abortableSleep(Math.min(Math.max(at - now, 50), 5_000, deadline - now), signal);
    }
  }

  /**
   * Fold a per-minute 429 into the rate governor (the provider's own usage
   * count and retry delay) and wake the dispatch queue when the cooldown ends,
   * so waiting work starts then instead of at the next window rollover.
   */
  private observeFreewayRateLimit(
    err: unknown,
    bucketKey: string,
    admission: Admission | undefined,
    cooldownMs: number | undefined,
    now: number,
  ): void {
    const tenantId = admission?.key.tenantId ?? requireTenant().userId;
    const key: GovernorKey =
      admission && admission.key.bucketKey === bucketKey ? admission.key : { tenantId, bucketKey };
    const usage = rateLimitUsageOf(err);
    const retryAfterMs = rateLimitRetryHintMs(err);
    if (usage !== undefined || retryAfterMs !== undefined) {
      this.governor.observeRateLimit(
        key,
        {
          ...(usage ? { kind: usage.kind, limit: usage.limit, used: usage.used } : {}),
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        },
        now,
      );
    }
    if (cooldownMs !== undefined && cooldownMs <= MAX_WAKE_COOLDOWN_MS) {
      this.queue.wakeAt(now + cooldownMs);
    }
  }

  /**
   * Fire `onThrottle` for `bucketKey` when that bucket's own rate-governor
   * window is more than 5s from its next rollover — a forced (ungoverned)
   * call spent quota on a bucket that is not about to refill, so the run is
   * genuinely pacing, not stuck. Deliberately not gated on whether the
   * FORCED call itself was denied: `forceAcquire` never fails, so "still far
   * from refill" is the only signal available for "this bucket is currently
   * saturated." Uses the governor's PER-KEY accessor, never the process-wide
   * `nextRefillAt` — that one is the soonest rollover across every entry
   * (every bucket, every tenant), which would both name the wrong number for
   * THIS bucket and, in cloud, leak another tenant's window into a detail
   * line.
   */
  private reportThrottleIfSlow(
    bucketKey: string,
    tenantId: string,
    now: number,
    onThrottle: FreewayDispatchArgs['onThrottle'],
  ): void {
    const at = this.governor.nextRefillAtFor({ tenantId, bucketKey }, now);
    if (at === undefined) return;
    const waitMs = at - now;
    if (waitMs > 5_000) onThrottle?.({ bucketKey, waitMs });
  }

  /** Seed a rescue bucket and its shared pool before charging an unadmitted call. */
  private seedFreewayRescue(view: BucketView, tenantId: string, now: number): void {
    this.governor.seed(
      { tenantId, bucketKey: view.bucketKey, poolKey: view.poolKey },
      {
        rpm: view.rpm,
        tpm: view.tpm,
        poolRpm: view.poolRpm,
        minuteRequests: view.remainingMinuteRequests,
        minuteTokens: view.remainingMinuteTokens,
        poolMinuteRequests: view.poolRemainingMinuteRequests,
        minuteResetAt: view.minuteResetAt,
      },
      now,
    );
  }

  /**
   * Dispatch `args.jobs` as a sequence of {@link TranslationEngine.dispatchFreewayBatch}
   * calls over the given `bounds`, in order, merging their results
   * positionally. Shared by the parse-failure split (halves), the mixed-chunk
   * unpack, and the proactive re-chunk paths (strike cap, rescue-bucket char
   * cap) — same order-preserving merge, length guard, and replay-before-bubble
   * every way.
   *
   * When the parts span MORE THAN ONE target language — the mixed-chunk unpack,
   * and a forced re-chunk of a packed chunk — every part starts from the state
   * the batch was PLANNED on, restored before each part runs. A failover is a
   * decision one part made for ITS OWN jobs, re-validated against its own
   * language; letting the next language inherit it would dispatch onto a bucket
   * nothing ever checked THAT language against (blocked/weak languages and
   * ranking are per-language). When every part shares ONE language the failover
   * does transfer, as it always has: same language, same band (a group is
   * homogeneous in band by construction), so the sibling part's re-validation
   * would reach the same answer — and re-starting it on the bucket that just
   * failed would only spend a second doomed request. The restore is per PART,
   * not per language run, so consecutive same-language parts of a
   * cross-language re-chunk do NOT inherit each other's failover — each starts
   * from the planned bucket and can re-pay one doomed call. Accepted: the
   * alternative is tracking a per-language cursor through the bounds for a case
   * only a capped re-chunk of a packed batch produces. `splitCaps` stays shared
   * either way: it is a run-scoped learning, not per-part routing state. Each
   * language in a mixed batch has its own hop budget; all parts share their
   * original packed batch's request budget. The admission's `key` is
   * restored right alongside `state` for the same
   * reason: it names the bucket `state` is about to dispatch on, so a sibling
   * part's reroute must not leak into a part that never earned it.
   *
   * The state object is reused rather than cloned on purpose: `processBatchJob`
   * holds a reference to it and reads the LIVE model off it as results arrive,
   * so handing parts detached clones would silently stale that read.
   *
   * What is never restored is the look at the instance: a sibling's request went
   * out since, and its key can have been rejected or marked as billed.
   */
  private async dispatchFreewayInParts(
    args: FreewayDispatchArgs,
    bounds: ReadonlyArray<readonly [number, number]>,
    opts?: {
      /** Parts re-validate their own group before their first call (unpack only). */
      revalidateFirst?: boolean;
      /** Why the mixed chunk failed, for the parts' reroute detail lines. */
      unpackReason?: FreewayMoveReason;
    },
  ): Promise<FreewayDispatchOutcome> {
    const { jobs, decisions, state, translateOptions, signal, admission } = args;
    const crossLanguage = new Set(jobs.map((job) => job.targetLanguage)).size > 1;
    const languageBudgets = new Map<string, FreewayDispatchArgs['batchBudget']>();
    const planned: FreewayBatchState = { ...state };
    // Restored per part alongside `state` (below) — same reasoning: a
    // sibling part's reroute (which re-points `admission.key`, see
    // dispatchFreewayBatch) must not leak into a part that never earned it,
    // or that part debits/reconciles the WRONG bucket relative to the one
    // `state` (correctly restored) is about to dispatch on.
    const plannedKey: GovernorKey | undefined = admission ? { ...admission.key } : undefined;
    const plannedRerouted = admission?.rerouted;
    const merged: TranslationResult[] = [];
    for (const [start, end] of bounds) {
      if (signal?.aborted) {
        return { kind: 'error', error: new Error('cancelled'), authCancel: false };
      }
      if (crossLanguage) {
        Object.assign(state, planned, start > 0 ? { lookedAt: undefined } : {});
        if (admission && plannedKey) {
          admission.key = { ...plannedKey };
          admission.rerouted = plannedRerouted;
        }
      }
      const language = jobs[start]!.targetLanguage;
      let batchBudget = args.batchBudget;
      if (crossLanguage) {
        batchBudget = languageBudgets.get(language) ?? {
          requests: args.batchBudget.requests,
          hopUsed: false,
        };
        languageBudgets.set(language, batchBudget);
      }
      const partDecisions = decisions.slice(start, end);
      if (!crossLanguage) {
        // A prior part may have moved the shared state to another bucket.
        // Attribute this part to the bucket it will actually use.
        for (const decision of partDecisions) {
          decision.moduleId = state.moduleId;
          decision.modelOverride = state.modelId ?? undefined;
          decision.freewayTier = state.qualityTier;
          decision.freewayBucketKey = state.bucketKey;
        }
      }
      const part = await this.dispatchFreewayBatch({
        ...args,
        jobs: jobs.slice(start, end),
        decisions: partDecisions,
        batchBudget,
        ...(opts?.revalidateFirst ? { revalidateFirst: true } : {}),
        ...(opts?.unpackReason ? { unpackReason: opts.unpackReason } : {}),
      });
      if (part.kind !== 'results') {
        // A non-streaming module's earlier part-results only exist in
        // `merged` — settle them before bubbling, or the caller's
        // batch-failed handling records translated pairs as failures.
        // Streaming modules already delivered them (processedIndices
        // dedupes), and the provisional-error guard keeps error results
        // from finalizing here.
        for (const r of merged) await translateOptions.onJobComplete?.(r);
        if (
          crossLanguage &&
          (part.kind === 'blocked' ||
            (part.kind === 'error' && !signal?.aborted && !isAbortError(part.error))) &&
          args.batchBudget.requests.count >= FREEWAY_BATCH_REQUEST_CAP
        ) {
          return { kind: 'defer', resumeAt: Date.now() + 60_000, reason: 'provider-error' };
        }
        return part;
      }
      const partJobs = jobs.slice(start, end);
      if (part.results.length !== partJobs.length) {
        // Positional integrity is what the caller's targetResults mapping
        // depends on — a short part must not shift later results onto the
        // wrong entries.
        merged.push(
          ...partJobs.map((job) => ({
            entryId: job.entryId,
            targetLanguage: job.targetLanguage,
            translatedText: '',
            error: 'incomplete batch result',
          })),
        );
      } else {
        merged.push(...part.results);
      }
    }
    return { kind: 'results', results: merged };
  }

  /**
   * Keep parsed results and retry missing strings once on the same bucket,
   * splitting them at most once. The original batch and its parts share one
   * failover hop and a request cap. Provider failures still cool or mark the
   * bucket and re-validate the group before moving or parking it.
   *
   * A MIXED-TARGET chunk (several languages packed onto one bucket) never
   * takes that hop as one unit: the languages were merged only because THIS
   * bucket could serve them together, so the hop-0 handler unpacks the chunk
   * into single-language parts and lets each re-enter this method with its own
   * hop budget. Each part starts from the PLANNED bucket (no part inherits a
   * sibling's failover) and runs `revalidateFirst`: it re-validates its own
   * (language, band) group against fresh views BEFORE its first call, so a
   * language is only ever dispatched to a bucket eligible for IT, and no part
   * re-pays a probing call on the bucket that just failed.
   */
  private async dispatchFreewayBatch(args: FreewayDispatchArgs): Promise<FreewayDispatchOutcome> {
    const {
      state,
      loadDeps,
      keyOf,
      createModule,
      translateOptions,
      signal,
      onReroute,
      splitDepth = 0,
      onSplit,
      degradedFloor,
      minBand,
      priority,
      onRechunk,
      onUnpack,
      unpackReason,
      admission,
      onThrottle,
      onProviderFailure,
      batchBudget,
    } = args;
    let { jobs, decisions, deps } = args;
    const originalJobs = jobs;
    const retained = new Map<string, TranslationResult>();
    const resultKey = (result: { entryId: string; targetLanguage: string }): string =>
      `${result.entryId}::${result.targetLanguage}`;
    const mergeRetained = (results: TranslationResult[]): TranslationResult[] => {
      if (retained.size === 0) return results;
      const byKey = new Map(results.map((result) => [resultKey(result), result]));
      return originalJobs.map((job) => retained.get(resultKey(job)) ?? byKey.get(resultKey(job))!);
    };
    const bandOpts = freewayBandOpts(degradedFloor, minBand, priority, args.allowBelowTarget);
    const allowLowerTier = (
      result: ReturnType<typeof revalidateGroup>,
      buckets: BucketView[],
      now: number,
    ): ReturnType<typeof revalidateGroup> => {
      if (!args.allowBelowTarget || (result.kind !== 'defer' && result.kind !== 'blocked')) {
        return result;
      }
      const resolution = resolveFreewayDecisions(decisions, buckets, now, {
        ...(minBand !== undefined ? { minBand } : {}),
        belowTarget: 'allow',
        ...(priority !== undefined ? { priority } : {}),
      });
      const assignment = resolution.assignedGroups[0];
      if (
        resolution.assignedGroups.length !== 1 ||
        !assignment?.degraded ||
        assignment.decisions.length !== decisions.length
      )
        return result;
      const decision = assignment.decisions[0]!;
      return {
        kind: 'reroute',
        bucketKey: assignment.bucketKey,
        moduleId: decision.moduleId!,
        modelId: decision.modelOverride!,
        qualityTier: decision.freewayTier!,
        batchSize: assignment.batchSize,
      };
    };
    /**
     * The bucket stays, but maybe through another instance: somebody chose one
     * since the last look, or marked a key as billed, or the default instance's
     * own key was just rejected and the global one goes on. Sending the old key
     * again would be wrong or only fail again. The decisions follow, because the
     * text and its quality checks are credited to the instance they name.
     * Returns whether there is a module to go on with.
     */
    const serveThrough = (
      moduleId: string,
      movedBy: FreewayBatchState['movedBy'] = 'dispatch-failure',
    ): boolean => {
      if (moduleId === state.moduleId) return true;
      const next = createModule(moduleId, state.modelId ?? '', state.bucketKey);
      if (!next) return false;
      state.module = next;
      state.moduleId = moduleId;
      state.movedBy = movedBy;
      for (const decision of decisions) decision.moduleId = moduleId;
      return true;
    };
    const parkAtLimit = async (): Promise<FreewayDispatchOutcome> => {
      const now = Date.now();
      // A mixed group's first language cannot decide whether the others are
      // permanently blocked. Replan them individually after the short floor.
      if (new Set(jobs.map((job) => job.targetLanguage)).size > 1) {
        return { kind: 'defer', resumeAt: now + 60_000, reason: 'provider-error' };
      }
      const buckets = await loadBucketViews(now, deps);
      const revalidated = allowLowerTier(
        revalidateGroup(
          { decisions, bucketKey: state.bucketKey, batchSize: jobs.length },
          buckets,
          now,
          bandOpts,
        ),
        buckets,
        now,
      );
      if (revalidated.kind === 'blocked') return { kind: 'blocked' };
      return { kind: 'defer', resumeAt: now + 60_000, reason: 'provider-error' };
    };
    /**
     * Decides where this group goes from here, before anything is sent, and moves
     * it there. `deps` have to be fresh. Returns an outcome when the batch ends
     * with that, or undefined when it can go on. A move nobody's failure caused
     * doesn't cost the batch its one hop.
     */
    const placeGroup = async (
      reason: FreewayMoveReason,
    ): Promise<FreewayDispatchOutcome | undefined> => {
      const movedBy = reason === 'revalidate' ? 'revalidate' : 'dispatch-failure';
      const spendsHop = reason !== 'revalidate' && batchBudget.requests.count > 0;
      const now = Date.now();
      const buckets = await loadBucketViews(now, deps);
      const revalidated = allowLowerTier(
        revalidateGroup(
          { decisions, bucketKey: state.bucketKey, batchSize: jobs.length },
          buckets,
          now,
          bandOpts,
        ),
        buckets,
        now,
      );
      state.lookedAt = now;
      if (revalidated.kind === 'blocked') return { kind: 'blocked' };
      if (revalidated.kind === 'defer') {
        return {
          kind: 'defer',
          resumeAt: revalidated.resumeAt,
          // Same two-valued convention as the hop-0 tail: a rate limit and an
          // auth failure both park the pairs on the OTHER buckets' quota (the
          // credential problem is surfaced by its own mark), and only a
          // provider failure is labelled as one.
          reason: reason === 'provider-error' ? 'provider-error' : 'quota',
        };
      }
      if (revalidated.kind === 'reroute') {
        const next = createModule(revalidated.moduleId, revalidated.modelId, revalidated.bucketKey);
        if (!next) {
          return {
            kind: 'error',
            error: new Error(`freeway: no module for ${revalidated.bucketKey}`),
            authCancel: false,
          };
        }
        if (spendsHop) batchBudget.hopUsed = true;
        onReroute?.({
          from: state.bucketKey,
          to: revalidated.bucketKey,
          reason,
        });
        state.module = next;
        state.moduleId = revalidated.moduleId;
        state.modelId = revalidated.modelId;
        state.bucketKey = revalidated.bucketKey;
        state.qualityTier = revalidated.qualityTier;
        state.movedBy = movedBy;
        for (const decision of decisions) {
          decision.moduleId = revalidated.moduleId;
          decision.modelOverride = revalidated.modelId;
          decision.freewayTier = revalidated.qualityTier;
          decision.freewayBucketKey = revalidated.bucketKey;
        }
        // Same guard the hop-0 reroute applies: a part sized for the planned
        // bucket's char budget can physically exceed the rescue bucket's.
        const rescue = buckets.find((bucket) => bucket.bucketKey === revalidated.bucketKey);
        if (admission) {
          if (rescue) this.seedFreewayRescue(rescue, admission.key.tenantId, now);
          // Re-point the admission at the bucket actually serving this part.
          // Never release the old bucket's permit — but NOT because this
          // part's own call already went out on it: revalidateFirst runs
          // BEFORE this part's first translate(), precisely to decide where
          // THIS language goes before spending anything on it. The debit
          // against the old bucket belongs to the enclosing mixed-language
          // chunk's own call, which already failed and spent that quota
          // before the unpack producing this part ran; handing it back here
          // would credit this part with a spend it was never charged for.
          // Mark `spent` explicitly rather than leave it to fall out of the
          // (currently always-already-true) inherited value: it is what
          // makes the single "permit spent" invariant at this part's own
          // next translate() call site force-acquire against this (now
          // current) key, instead of assuming the queue's tryAcquire — which
          // admitted the OLD bucket — covers it.
          admission.key = {
            tenantId: admission.key.tenantId,
            bucketKey: revalidated.bucketKey,
            poolKey: rescue?.poolKey,
          };
          admission.spent = true;
          admission.rerouted = true;
        }
        const rescueCap = rescue ? charCappedBatch(rescue, jobs) : jobs.length;
        if (rescueCap >= 1 && rescueCap < jobs.length) {
          const rescueBounds = TranslationEngine.cappedLanguageBounds(jobs, rescueCap);
          onRechunk?.({
            bucketKey: revalidated.bucketKey,
            size: jobs.length,
            parts: rescueBounds.length,
          });
          // The re-validation is spent: its sub-parts translate first, from the
          // rescue bucket this part just settled on.
          const outcome = await this.dispatchFreewayInParts(
            { ...args, deps, jobs, decisions, revalidateFirst: false, unpackReason: undefined },
            rescueBounds,
          );
          return outcome.kind === 'results'
            ? { kind: 'results', results: mergeRetained(outcome.results) }
            : outcome;
        }
      } else if (revalidated.moduleId !== state.moduleId) {
        if (!serveThrough(revalidated.moduleId, movedBy)) {
          return {
            kind: 'error',
            error: new Error(`freeway: no module for ${state.bucketKey}`),
            authCancel: false,
          };
        }
        if (spendsHop) batchBudget.hopUsed = true;
      }
      return undefined;
    };
    /** For a slot no request went out on. */
    const giveSlotBack = (): void => {
      if (admission) this.governor.refund(admission.key, admission.projectedTokens);
    };
    const lookHolds = (lookedAt: number | undefined): boolean =>
      lookedAt !== undefined && Date.now() - lookedAt < FREEWAY_LOOK_HOLDS_MS;
    /**
     * Looks whether the instance may still send, and goes on with the right one if
     * not. The slot for the request is taken by then; it goes back if this batch
     * can't use it here. Returns an outcome when the batch ends with that, `send`
     * when the request can go out, or `again` when it has to line up elsewhere.
     */
    const lookAgain = async (): Promise<FreewayDispatchOutcome | 'send' | 'again'> => {
      deps = await loadDeps();
      // The next call reads the key when it begins, so there is none to compare.
      const verdict = await this.freewayVerdict(state.bucketKey, state, deps, keyOf);
      state.lookedAt = Date.now();
      if (verdict.kind === 'other-instance') {
        if (serveThrough(verdict.moduleId, 'revalidate')) return 'send';
        giveSlotBack();
        return {
          kind: 'error',
          error: new Error(`freeway: no module for ${state.bucketKey}`),
          authCancel: false,
        };
      }
      if (verdict.kind !== 'left-out') return 'send';
      giveSlotBack();
      if (new Set(jobs.map((job) => job.targetLanguage)).size > 1) {
        const outcome = await this.dispatchFreewayInParts(
          { ...args, deps, jobs, decisions },
          TranslationEngine.languageBounds(jobs),
          { revalidateFirst: true, unpackReason: 'revalidate' },
        );
        return outcome.kind === 'results'
          ? { kind: 'results', results: mergeRetained(outcome.results) }
          : outcome;
      }
      return (await placeGroup('revalidate')) ?? 'again';
    };
    if (batchBudget.requests.count >= FREEWAY_BATCH_REQUEST_CAP) return parkAtLimit();
    const learnedCap = args.splitCaps?.get(state.bucketKey);
    const strikeCap =
      learnedCap !== undefined && args.sizeCap !== undefined
        ? Math.min(learnedCap, args.sizeCap)
        : (learnedCap ?? args.sizeCap);
    if (strikeCap !== undefined && strikeCap >= 1 && strikeCap < jobs.length) {
      const bounds = TranslationEngine.cappedLanguageBounds(jobs, strikeCap);
      onRechunk?.({ bucketKey: state.bucketKey, size: jobs.length, parts: bounds.length });
      // `revalidateFirst`/`unpackReason` deliberately propagate here, unlike at
      // the post-call recursion sites below: this pre-chunk runs BEFORE the
      // re-validation block, so an unpacked part reaching it has not
      // re-validated yet and its sub-parts are the ones that must. Clearing the
      // flag here would send them straight onto the bucket whose failure caused
      // the unpack — re-paying exactly the probing call the unpack exists to
      // avoid — and their reroutes really are that unpack's, so the reason
      // label still applies. (Narrow by construction: a part is smaller than
      // the chunk that passed this same check, so only a concurrent batch
      // lowering the shared run-scoped cap mid-flight can put an unpacked part
      // here at all.)
      return this.dispatchFreewayInParts(args, bounds);
    }
    if (args.revalidateFirst) {
      // An unpacked part: the bucket this chunk was planned on has just failed
      // for the chunk as a whole, so decide where THIS language goes before
      // spending anything. 'keep' means the bucket is still eligible for this
      // part's own group (the strike raced a state that recovered, the cooldown
      // does not apply to it, or another instance goes on where a key was
      // rejected) and the part dispatches there; a reroute swaps it once, here,
      // instead of paying a call that is known to be failing and reaching the
      // same decision from the catch.
      deps = await loadDeps();
      const placed = await placeGroup(unpackReason ?? 'provider-error');
      if (placed) return placed;
    }
    // A slot no request went out on, because the request was held back.
    let slotHeld = false;
    // Every round without a request needs somebody to change something in that
    // very moment. Whoever keeps doing that can't hold the batch in here.
    let roundsWithoutRequest = 0;
    for (;;) {
      if (
        batchBudget.requests.count >= FREEWAY_BATCH_REQUEST_CAP ||
        roundsWithoutRequest > FREEWAY_BATCH_REQUEST_CAP
      ) {
        if (slotHeld) giveSlotBack();
        return parkAtLimit();
      }
      // The single "permit spent" invariant every unadmitted call this
      // dispatch accounts for (a same-bucket retry, a reroute's own call, a
      // split half) relies on: the admission covers exactly ONE real call,
      // on whichever bucket `admission.key` currently names (a reroute
      // re-points the key above, never this flag). The first translate()
      // this admission ever reaches just marks itself spent — the queue's
      // own tryAcquire already covers it. Every call after that
      // force-acquires first, so the governor never assumes one admission
      // covers more than the one call it was actually granted for.
      if (slotHeld) {
        slotHeld = false;
      } else if (admission) {
        if (admission.spent) {
          // A call on a rescue bucket the queue never admitted waits for that
          // bucket's own governor slot; same-bucket extras are charged as before.
          let forcedAt = Date.now();
          if (admission.rerouted) {
            const admitted = await this.admitReroutedCall(admission, signal);
            forcedAt = admitted.at;
            if (admitted.waited) state.lookedAt = undefined;
          } else {
            this.governor.forceAcquire(admission.key, admission.projectedTokens, forcedAt);
          }
          this.reportThrottleIfSlow(
            admission.key.bucketKey,
            admission.key.tenantId,
            forcedAt,
            onThrottle,
          );
        } else {
          admission.spent = true;
        }
      }
      // Between a look and its request there is no other request and no wait.
      if (!signal?.aborted && !lookHolds(state.lookedAt)) {
        const next = await lookAgain();
        if (next === 'again') {
          roundsWithoutRequest++;
          continue;
        }
        if (next !== 'send') return next;
      }
      const { lookedAt } = state;
      state.lookedAt = undefined;
      const heldKey = keyOf(state.moduleId);
      const keyReplaced = (): boolean => isKeyReplaced(heldKey, keyOf(state.moduleId));
      let results: TranslationResult[] | undefined;
      let limitReached = false;
      // Set when a request inside the call was held back, because its instance may
      // not send any more. The rest of the batch then looks where it goes.
      let withheld = false;
      const nothingSent = (): void => {
        slotHeld = true;
        roundsWithoutRequest++;
      };
      let moduleStarted = false;
      // Captured via onSettled so the catch below can see it too: a call that
      // throws still rejects the whole runCountingProviderCalls promise, and
      // the count has to escape that rejection some way other than the
      // (unreachable, on a throw) return value.
      let calls = 0;
      let providerMs: number | undefined;
      const streamedUsage: TranslationResult[] = [];
      try {
        // Counted, not assumed: one translate() call can make several provider
        // requests when the provider layer halves a failing batch, and the
        // ledger has to debit what was actually spent.
        // A mixed call can regroup internally by language; all its parts share
        // the original packed batch's request budget.
        const started = performance.now();
        let callbackMs = 0;
        const jobKeys = new Set(jobs.map(resultKey));
        const delivered = new Set<string>();
        const countResult = (result: TranslationResult | undefined) => {
          if (
            result &&
            !result.error &&
            result.translatedText?.trim() &&
            jobKeys.has(resultKey(result))
          ) {
            delivered.add(resultKey(result));
          }
        };
        let outcome: Awaited<ReturnType<typeof runCountingProviderCalls<TranslationResult[]>>>;
        try {
          outcome = await runCountingProviderCalls(
            () => {
              moduleStarted = true;
              const call = () =>
                state.module.translate(jobs, signal, {
                  ...translateOptions,
                  onJobComplete: async (result) => {
                    if (result.usage) streamedUsage.push(result);
                    countResult(result);
                    const callbackStarted = performance.now();
                    try {
                      await translateOptions.onJobComplete?.(result);
                    } finally {
                      callbackMs += performance.now() - callbackStarted;
                    }
                  },
                });
              // Tagged with the bucket serving this call, so after a reroute a
              // slowdown names the provider and model actually called.
              const model = freewayBucketModelId(state.bucketKey);
              const tag: ProviderCallTag = {
                moduleId: freewayBucketBaseModuleId(state.bucketKey),
                ...(model !== undefined ? { model } : {}),
                freeway: true,
              };
              return args.trackCall ? args.trackCall(tag, call) : call();
            },
            (settledCalls, measuredMs) => {
              calls = settledCalls;
              providerMs = measuredMs;
              if (withheld && settledCalls === 0) return;
              batchBudget.requests.count += Math.max(1, settledCalls);
            },
            {
              maxCalls: FREEWAY_BATCH_REQUEST_CAP - batchBudget.requests.count,
              onLimit: () => {
                limitReached = true;
              },
              // The provider layer waits for its own limits and repeats a request
              // after a passing fault, which this loop can't see.
              mayCall: async (callsSoFar) => {
                if (callsSoFar === 0 && lookHolds(lookedAt) && !keyReplaced()) return true;
                try {
                  const sender = { moduleId: state.moduleId, key: heldKey };
                  const { kind } = await this.freewayVerdict(
                    state.bucketKey,
                    sender,
                    await loadDeps(),
                    keyOf,
                  );
                  if (kind === 'send' || kind === 'locked') return true;
                } catch {
                  // Held back: the look before the next request reports what is wrong.
                }
                withheld = true;
                return false;
              },
            },
          );
          for (let i = 0; i < jobs.length; i++) {
            const result = outcome.result[i];
            if (result && resultKey(result) === resultKey(jobs[i])) countResult(result);
          }
        } finally {
          if (moduleStarted && !(withheld && calls === 0)) {
            await args.onCall?.({
              bucketKey: state.bucketKey,
              model: state.modelId ?? state.moduleId,
              requests: Math.max(1, calls),
              translateMs: Math.max(0, providerMs ?? performance.now() - started - callbackMs),
              strings: delivered.size,
            });
          }
        }
        results = outcome.result;
        args.onUsage?.(state.moduleId, results);
        if (withheld && calls === 0) nothingSent();
        else await this.recordFreewayDispatch(state.bucketKey, results, deps, outcome.calls);
        if (admission && outcome.calls > 1) {
          // The ledger write above already debits every real call this ONE
          // translate() made, but the governor permit taken above (spend or
          // forceAcquire) only ever accounts for exactly one. A provider-layer
          // internal split (splitAndRetry, an in-SDK transient retry) can
          // turn one translate() into several real HTTP requests with no
          // separate call site of its own to force-acquire at — debit the
          // rest here as request-only: the one projection this call was
          // admitted under already covers their token cost.
          this.governor.forceAcquireRequests(admission.key, outcome.calls - 1, Date.now());
        }
        // A module that flattens a 429 into a per-result `error` string still
        // has to trigger the failover — surface it as a throw (mirrors the
        // non-Freeway `withRateLimitRetry` path).
        const singleLanguage = new Set(jobs.map((job) => job.targetLanguage)).size === 1;
        const retainOthers = async (retry: boolean[]): Promise<void> => {
          for (let i = 0; i < jobs.length; i++) {
            const result = results![i];
            if (retry[i] || !result) continue;
            retained.set(resultKey(jobs[i]), result);
            if (!result.error) await translateOptions.onJobComplete?.(result);
          }
          jobs = jobs.filter((_, i) => retry[i]);
          decisions = decisions.filter((_, i) => retry[i]);
        };
        if (limitReached || withheld) {
          const retry = jobs.map((job, i) => {
            const result = results![i];
            return !result || resultKey(result) !== resultKey(job) || !!result.error;
          });
          if (retry.some(Boolean)) {
            await retainOthers(retry);
            if (limitReached) return parkAtLimit();
            continue;
          }
        }
        const rateLimited = results.find((r) => r?.error && isRateLimitError(r.error));
        if (rateLimited?.error) {
          if (singleLanguage) {
            const retry = jobs.map((job, i) => {
              const result = results![i];
              return !result || resultKey(result) !== resultKey(job) || !!result.error;
            });
            if (retry.some(Boolean)) await retainOthers(retry);
          }
          throw new Error(rateLimited.error);
        }
        // An all-errored batch is bucket-shaped, not content-shaped: a dead
        // model, an exhausted quota, or a bad credential takes out every job
        // at once, while a content refusal fails one. Surface it as a throw
        // so the same classify → cool → failover hop that handles a thrown
        // module error runs.
        const allErrored =
          results.length > 0 && results.every((r) => r?.error !== undefined && r.error !== '');
        const missing =
          singleLanguage || !allErrored
            ? jobs.map((job, i) => {
                const result = results![i];
                return (
                  !result ||
                  resultKey(result) !== resultKey(job) ||
                  (!!result.error && isParseFailureMessage(result.error))
                );
              })
            : [];
        if (missing.some(Boolean)) {
          // Deliver readable entries before any retry can change the serving
          // bucket or park the batch. Streaming callbacks are deduped upstream.
          args.onSalvaged?.(
            results.filter(
              (result, i) =>
                !missing[i] && result && !result.error && result.translatedText?.trim(),
            ).length,
          );
          await retainOthers(missing);
          if (splitDepth >= 1) {
            const parseError = results.find(
              (result) => result?.error && isParseFailureMessage(result.error),
            );
            throw new Error(
              parseError?.error ?? 'parseBatchResponse: malformed JSON from provider',
            );
          }
          const failedBucketKey = state.bucketKey;
          const mid = Math.ceil(jobs.length / 2);
          if (jobs.length >= 2) onSplit?.({ bucketKey: state.bucketKey, size: jobs.length });
          const outcome = await this.dispatchFreewayInParts(
            {
              ...args,
              jobs,
              decisions,
              splitDepth: splitDepth + 1,
              revalidateFirst: false,
              unpackReason: undefined,
            },
            jobs.length >= 2
              ? [
                  [0, mid],
                  [mid, jobs.length],
                ]
              : [[0, jobs.length]],
          );
          if (
            jobs.length >= 2 &&
            outcome.kind === 'results' &&
            args.splitCaps &&
            state.bucketKey === failedBucketKey &&
            outcome.results.every((result) => !result.error)
          ) {
            // Only credit the failed bucket itself: `state.bucketKey` is
            // mutated in place on a reroute, so a mismatch here means a part
            // succeeded by failing over to a DIFFERENT bucket, not by
            // parsing at half size on this one — nothing was demonstrated
            // about this bucket's own reliability at `mid`.
            const prior = args.splitCaps.get(failedBucketKey);
            // Remember the size that parsed, so later batches this run
            // pre-chunk instead of re-paying the failed full-size call.
            args.splitCaps.set(failedBucketKey, Math.min(prior ?? Number.MAX_SAFE_INTEGER, mid));
          }
          return outcome.kind === 'results'
            ? { kind: 'results', results: mergeRetained(outcome.results) }
            : outcome;
        }
        if (allErrored) throw new Error(results[0]!.error);
        await resetBucketFlap(state.bucketKey, deps);
        if (admission) {
          // The one place actual usage is known: correct the projection this
          // call was admitted under against what it really spent, so the
          // next window's pacing is governed by reality rather than
          // compounding an estimate. `admission.key` may have been re-pointed
          // above (a reroute), so this always lands on whichever bucket
          // actually served the call.
          //
          // `freewayUsageOf` accumulates from a starting 0 and always
          // returns a number, never `undefined` — so a dispatch where NOT
          // ONE result carried a TOKEN figure (Copilot's own aggregator does
          // this; DeepL-shaped `usage` objects that report only `characters`/
          // `sourceChars` do too) would otherwise release() the FULL
          // projection back as "actual usage of 0", crediting the governor
          // tokens the call may well have spent but never reported. Checking
          // for `usage !== undefined` alone is not enough — a usage object
          // that reports characters but no tokens would still pass that and
          // trigger the same false-zero credit. Only pass a real figure when
          // at least one result actually reports a TOKEN count; otherwise
          // `release` gets no third argument and stays the no-op it is
          // without one — the projection simply stands uncorrected, same as
          // any other call this dispatch cannot observe the true cost of.
          const hadUsage = results.some(
            (r) => r?.usage?.inputTokens !== undefined || r?.usage?.outputTokens !== undefined,
          );
          const actual = hadUsage ? freewayUsageOf(results) : undefined;
          this.governor.release(
            admission.key,
            admission.projectedTokens,
            actual === undefined
              ? undefined
              : (actual.inputTokens ?? 0) + (actual.outputTokens ?? 0),
          );
        }
        return { kind: 'results', results: mergeRetained(results) };
      } catch (err) {
        const aborted = isAbortError(err) || signal?.aborted;
        // A call that threw still spent whatever requests it made before
        // throwing (2-6 is routine: a 429, or a 5xx then a 429, each burn a
        // counted attempt) — observed via `calls`, not assumed to be one.
        // `results === undefined` keeps this from double-debiting the success
        // path above; `recordDispatch`'s own floor keeps a genuinely uncounted
        // dispatch at 1 rather than dropping to 0 when a module does not
        // reach a counted provider-call seam.
        if (results === undefined && (!aborted || moduleStarted)) {
          if (streamedUsage.length > 0) args.onUsage?.(state.moduleId, streamedUsage);
          if (withheld && calls === 0) nothingSent();
          else await this.recordFreewayDispatch(state.bucketKey, streamedUsage, deps, calls);
          if (admission && calls > 1) {
            // Same request-only catch-up as the success path above: the
            // permit taken at the top of this hop's try only ever accounts
            // for one call, but a thrown attempt can still have made several
            // real requests before failing (a 429 after a retry, e.g.).
            this.governor.forceAcquireRequests(admission.key, calls - 1, Date.now());
          }
        }
        if (aborted) return { kind: 'error', error: err, authCancel: false };
        if (limitReached) return parkAtLimit();
        if (withheld) continue;
        deps = await loadDeps();
        const rateLimited = isRateLimitError(err);
        const authFailure = !rateLimited && isRunCancellingAuthError(err);
        // The refused key is gone already, so nothing is wrong with the instance.
        if (authFailure && keyReplaced()) continue;
        // Everything else the provider can throw — 5xx, timeout, or a model it
        // has retired ("unavailable for free") — is a SICK BUCKET, not a sick
        // batch: it earns the same single failover hop plus a cooldown, so one
        // dead model cannot drain a run while healthy buckets sit idle.
        const providerFailure = !rateLimited && !authFailure;
        if (countsAsProviderFailure(err)) {
          onProviderFailure?.({
            model: state.modelId ?? state.moduleId,
            error: err,
            pairKeys: jobs.map((job) => `${job.entryId}::${job.targetLanguage}`),
          });
        }
        const languages = new Set(jobs.map((job) => job.targetLanguage));
        // A mixed chunk that came back all-errored with a PARSE message is a
        // format problem, not a sick bucket: the shared provider core already
        // regrouped it per language internally and those calls answered — they
        // just did not parse. It still cools (the run should stop feeding a
        // bucket that is mangling output), but without the flap ladder, which
        // exists to escalate a SUSTAINED provider outage toward the day reset.
        const parseShapedMixed =
          languages.size > 1 && providerFailure && isParseFailureMessage(toErrorMessage(err));
        if (batchBudget.hopUsed || batchBudget.requests.count >= FREEWAY_BATCH_REQUEST_CAP) {
          // Record the failure, but do not spend another request or hop.
          const strikeAt = Date.now();
          if (providerFailure) {
            // Cool it too (so later batches skip it) — a provider that isn't
            // answering is not a quota wait.
            const cooling = parseShapedMixed
              ? { retryAfterMs: FREEWAY_PROVIDER_ERROR_COOLDOWN_MS, transient: false }
              : providerFailureCooling(err);
            await this.coolFreewayBucket(
              state.bucketKey,
              strikeAt,
              cooling.retryAfterMs,
              deps,
              'bucket',
              {
                escalateOnFlap: !parseShapedMixed,
                transient: cooling.transient,
                minCooldownMs: cooling.minCooldownMs,
                reason: 'provider-error',
              },
            );
            // A spent budget parks on the short floor while any bucket can
            // still serve the group. Only a blocked group gets the error.
            const freshBuckets = await loadBucketViews(strikeAt, deps);
            const revalidated = revalidateGroup(
              { decisions, bucketKey: state.bucketKey, batchSize: jobs.length },
              freshBuckets,
              strikeAt,
              bandOpts,
            );
            if (revalidated.kind === 'blocked') {
              return { kind: 'error', error: err, authCancel: false };
            }
            return {
              kind: 'defer',
              resumeAt: strikeAt + 60_000,
              reason: 'provider-error',
            };
          }
          if (!rateLimited) {
            await markFreewayCredentialBad(state.moduleId, deps);
            const buckets = await loadBucketViews(strikeAt, deps);
            const revalidated = revalidateGroup(
              { decisions, bucketKey: state.bucketKey, batchSize: jobs.length },
              buckets,
              strikeAt,
              bandOpts,
            );
            if (revalidated.kind === 'blocked') {
              return { kind: 'error', error: err, authCancel: false };
            }
            return { kind: 'defer', resumeAt: strikeAt + 60_000, reason: 'provider-error' };
          }
          const strikeCooldown = rateLimitCooldownMs(err, bucketRateLimits(state.bucketKey));
          await this.coolFreewayBucket(state.bucketKey, strikeAt, strikeCooldown, deps, 'pool');
          this.observeFreewayRateLimit(err, state.bucketKey, admission, strikeCooldown, strikeAt);
          const buckets = await loadBucketViews(strikeAt, deps);
          const parked = revalidateGroup(
            { decisions, bucketKey: state.bucketKey, batchSize: jobs.length },
            buckets,
            strikeAt,
            bandOpts,
          );
          if (parked.kind === 'blocked') return { kind: 'blocked' };
          if (batchBudget.requests.count >= FREEWAY_BATCH_REQUEST_CAP) {
            return { kind: 'defer', resumeAt: strikeAt + 60_000, reason: 'provider-error' };
          }
          // 'defer' carries the soonest useful reset. 'reroute'/'keep' (another
          // bucket could take this batch, but the one hop per batch is spent)
          // parks on a short floor instead: soon enough that the re-plan picks
          // that bucket up quickly, far enough out that a bucket whose cooldown
          // cannot be honoured (no snapshot entry ⇒ cooled until `now`) cannot
          // spin dispatch→429→park on every sweep tick.
          return {
            kind: 'defer',
            resumeAt: parked.kind === 'defer' ? parked.resumeAt : strikeAt + 60_000,
            reason: 'quota',
          };
        }
        const now = Date.now();
        if (rateLimited) {
          const hopCooldown = rateLimitCooldownMs(err, bucketRateLimits(state.bucketKey));
          await this.coolFreewayBucket(state.bucketKey, now, hopCooldown, deps, 'pool');
          this.observeFreewayRateLimit(err, state.bucketKey, admission, hopCooldown, now);
        } else if (providerFailure) {
          // A parse-shaped mixed chunk answered, so it is never a passing fault.
          const cooling = parseShapedMixed
            ? { retryAfterMs: FREEWAY_PROVIDER_ERROR_COOLDOWN_MS, transient: false }
            : providerFailureCooling(err);
          await this.coolFreewayBucket(state.bucketKey, now, cooling.retryAfterMs, deps, 'bucket', {
            escalateOnFlap: !parseShapedMixed,
            transient: cooling.transient,
            minCooldownMs: cooling.minCooldownMs,
            reason: 'provider-error',
          });
        } else {
          await markFreewayCredentialBad(state.moduleId, deps);
        }
        // Unpack on deviation: a mixed-target chunk lives and dies on its
        // planned bucket. The re-validation below derives ONE band and ONE
        // language from the group's first job, so keeping or rerouting a mixed
        // chunk as a unit would move languages onto a bucket nothing checked
        // them against. Hand each language its own part instead: parts start
        // from the planned bucket (no part inherits another's failover) and
        // re-validate their own group before spending anything, so this
        // failure costs exactly the one call that already happened.
        if (languages.size > 1) {
          onUnpack?.({
            bucketKey: state.bucketKey,
            languages: languages.size,
            reason: parseShapedMixed
              ? 'parse-failure'
              : rateLimited
                ? 'rate-limit'
                : providerFailure
                  ? 'provider-error'
                  : 'auth',
          });
          return this.dispatchFreewayInParts(args, TranslationEngine.languageBounds(jobs), {
            revalidateFirst: true,
            unpackReason: rateLimited ? 'rate-limit' : providerFailure ? 'provider-error' : 'auth',
          });
        }
        const buckets = await loadBucketViews(now, deps);
        const revalidated = allowLowerTier(
          revalidateGroup(
            { decisions, bucketKey: state.bucketKey, batchSize: jobs.length },
            buckets,
            now,
            bandOpts,
          ),
          buckets,
          now,
        );
        // Only a reroute rescues a generic provider failure: with nothing else
        // able to serve the group, the honest outcome is the provider's own
        // error on these pairs — never a quota park (this is not a quota
        // problem) and never the 'add a free key' hint.
        if (providerFailure && revalidated.kind !== 'reroute') {
          // 'keep' here is never a genuine reprieve: the cool above just wrote
          // this bucket's cooldown, so a fresh read reporting it still
          // eligible means the read raced ahead of that write (concurrent
          // sibling batches hitting the same dead bucket within milliseconds
          // of each other). Park instead of failing the pairs — the write
          // did land, so the next planning pass sees the cooldown and routes
          // around it.
          if (revalidated.kind === 'keep') {
            return { kind: 'defer', resumeAt: now + 60_000, reason: 'provider-error' };
          }
          // 'defer' means every other candidate is merely cooling (or
          // minute-starved), not gone for good — the normal state of a
          // minute-paced saturated run. Park on the revalidation's own
          // estimate instead of failing pairs that would have rerouted
          // themselves once a sibling's cooldown clears; only a truly empty
          // field ('blocked', handled below) earns the provider's own error.
          if (revalidated.kind === 'defer') {
            return { kind: 'defer', resumeAt: revalidated.resumeAt, reason: 'provider-error' };
          }
          return { kind: 'error', error: err, authCancel: false };
        }
        // Rate-limited AND hop-0 auth-failure share this tail (auth falls
        // through here because `providerFailure` is false for it too). Both
        // are deliberately labeled 'quota', not a third reason: for the auth
        // case, markFreewayCredentialBad already sidelined the bad
        // credential above, so what the run is actually parked on now is the
        // OTHER buckets' quota/cooldowns — the credential problem itself is
        // surfaced separately (the credential mark), not through the park
        // reason. The enum stays two-valued on purpose.
        if (revalidated.kind === 'defer') {
          return { kind: 'defer', resumeAt: revalidated.resumeAt, reason: 'quota' };
        }
        if (revalidated.kind === 'blocked') {
          // An auth failure that leaves NO usable bucket at all is the classic
          // doomed-credential case the run-cancel exists for; a blocked group
          // with other buckets still standing only fails this group's pairs.
          const stranded = buckets.every((bucket) => bucket.disabledReason !== undefined);
          return authFailure && stranded
            ? { kind: 'error', error: err, authCancel: true }
            : { kind: 'blocked' };
        }
        if (revalidated.kind === 'reroute') {
          const next = createModule(
            revalidated.moduleId,
            revalidated.modelId,
            revalidated.bucketKey,
          );
          if (!next) return { kind: 'error', error: err, authCancel: false };
          batchBudget.hopUsed = true;
          onReroute?.({
            from: state.bucketKey,
            to: revalidated.bucketKey,
            reason: rateLimited ? 'rate-limit' : providerFailure ? 'provider-error' : 'auth',
            ...(rateLimited ? { retryAfterMs: retryAfterMsOf(err) } : {}),
          });
          state.module = next;
          state.moduleId = revalidated.moduleId;
          state.modelId = revalidated.modelId;
          state.bucketKey = revalidated.bucketKey;
          state.qualityTier = revalidated.qualityTier;
          state.movedBy = 'dispatch-failure';
          for (const decision of decisions) {
            decision.moduleId = revalidated.moduleId;
            decision.modelOverride = revalidated.modelId;
            decision.freewayTier = revalidated.qualityTier;
            decision.freewayBucketKey = revalidated.bucketKey;
          }
          const rescue = buckets.find((b) => b.bucketKey === revalidated.bucketKey);
          if (admission) {
            if (rescue) this.seedFreewayRescue(rescue, admission.key.tenantId, now);
            // Re-point the admission at the bucket actually serving this
            // batch. Never release the old bucket's permit: the call it was
            // admitted for already went out and spent that provider's real
            // quota, 429 or not — handing the permit back would let the run
            // re-spend it this window. No forceAcquire here either: the
            // single "permit spent" invariant at the next translate() call
            // site handles it, against this (now current) key — set `spent`
            // explicitly (this hop's own try block already set it before the
            // call that just failed, but stating it here too means this site
            // stays correct by construction, not merely because every path
            // that reaches it today happens to have spent the admission
            // already).
            admission.key = {
              tenantId: admission.key.tenantId,
              bucketKey: revalidated.bucketKey,
              poolKey: rescue?.poolKey,
            };
            admission.spent = true;
            admission.rerouted = true;
          }
          const rescueCap = rescue ? charCappedBatch(rescue, jobs) : jobs.length;
          if (rescueCap >= 1 && rescueCap < jobs.length) {
            // A batch grown for the failed bucket's char budget can
            // physically exceed the rescue bucket's — dispatch it in
            // cap-sized parts instead of letting an oversized call fail
            // (or split) its way down.
            const bounds = TranslationEngine.cappedLanguageBounds(jobs, rescueCap);
            onRechunk?.({
              bucketKey: revalidated.bucketKey,
              size: jobs.length,
              parts: bounds.length,
            });
            // Post-call recursion: the re-validation that produced this rescue
            // bucket is the parts' re-validation, so they must not repeat it —
            // and the unpack reason labelled the mixed chunk's failure, not
            // this one.
            const outcome = await this.dispatchFreewayInParts(
              { ...args, jobs, decisions, revalidateFirst: false, unpackReason: undefined },
              bounds,
            );
            return outcome.kind === 'results'
              ? { kind: 'results', results: mergeRetained(outcome.results) }
              : outcome;
          }
        } else {
          // 'keep' retries the same bucket once. After an auth failure that
          // normally means another instance: where nobody chose one and the
          // default instance had a key of its own, Freeway goes on with the
          // global key. (The one exception: markFreewayCredentialBad swallows
          // ledger write failures, so if the note never landed the same id can
          // come back and is simply tried again.) After a rate limit its state
          // moved back in our favour, e.g. a 429 elsewhere cleared before this
          // hop ran.
          batchBudget.hopUsed = true;
          if (!serveThrough(revalidated.moduleId)) {
            return { kind: 'error', error: err, authCancel: false };
          }
        }
      }
    }
  }

  /**
   * Every strictly-higher-tier bucket with quota for a gate-failed entry,
   * ranked best first, or an empty array when the ladder is exhausted (the
   * caller then falls back to a same-module corrective retry). The caller
   * walks the list past any candidate whose module can't take corrective
   * feedback (DeepL).
   */
  private async selectFreewayEscalation(
    failedBucketKey: string,
    decision: RoutingDecision,
    deps: BucketSourceDeps,
    priority?: FreewayPriority,
  ): Promise<
    Array<{
      moduleId: string;
      modelId: string;
      bucketKey: string;
      qualityTier: number;
      /**
       * The live view the candidate was selected from — carried through so a
       * caller that force-acquires this bucket against the governor (the LQA
       * corrective retry, which dispatches outside the queue's own admission)
       * can seed it first. An escalation target is by construction a bucket
       * the RUN PLAN did not assign (`resolveFreewayGroups` only seeds
       * assigned groups), so without this the governor has no entry for it
       * at all and a force-acquire against it is a silent no-op.
       */
      bucket: BucketView;
    }>
  > {
    const now = Date.now();
    const buckets = await loadBucketViews(now, deps);
    const group = this.freewayJobGroup([decision]);
    const candidates = selectEscalationCandidates(failedBucketKey, group, buckets, now, {
      ...(priority !== undefined ? { priority } : {}),
    });
    if (candidates.length === 0) {
      // Distinguish the two ways the ladder comes back empty. Ordinary
      // exhaustion (no higher tier, a cooldown, a weak-language exclusion, or
      // no day-scale stock) is expected and stays silent. Minute starvation is
      // not: the bucket refills within seconds, the entry silently gets a
      // same-module corrective retry instead of a better model, and nothing
      // else records that it happened.
      const starved = findMinuteStarvedEscalation(failedBucketKey, group, buckets, now);
      if (starved) {
        this.logger.warn('translation:freeway-escalation-minute-starved', {
          failedBucketKey,
          starvedBucketKey: starved.bucketKey,
          minuteResetAt: starved.minuteResetAt,
        });
      }
      return [];
    }
    return candidates.map((selection) => ({
      // Dispatch through the resolved instance, not the bare base — see
      // BucketView.dispatchModuleId.
      moduleId: selection.bucket.dispatchModuleId ?? selection.bucket.moduleId,
      modelId: selection.bucket.modelId,
      bucketKey: selection.bucket.bucketKey,
      qualityTier: selection.bucket.qualityTier,
      bucket: selection.bucket,
    }));
  }

  /** Fold a settled batch's gate outcomes into bucket stats: one write per bucket. */
  private async flushFreewayGateOutcomes(
    outcomes: Map<string, Array<{ language: string; passed: boolean }>>,
    deps: BucketSourceDeps,
  ): Promise<void> {
    for (const [bucketKey, entries] of outcomes) {
      if (entries.length === 0) continue;
      try {
        await recordGateOutcomes(bucketKey, Date.now(), entries, deps);
      } catch (err) {
        this.logger.warn('translation:freeway-stats-write-failed', {
          bucketKey,
          error: toErrorMessage(err),
        });
      }
    }
    outcomes.clear();
  }

  private async processBatchJob(
    runId: string,
    projectId: string,
    decisions: RoutingDecision[],
    sourceLanguage: string,
    moduleConfigs: Record<string, unknown>,
    sessionId: string | undefined,
    tmPolicy: TmMatchPolicy = 'disabled',
    referenceLanguage?: string,
    examplesByLanguage?: ExamplesByLanguage,
    dispatchOptions?: BatchDispatchOptions,
    project?: Project,
    achievementPairMap: Map<string, StringEntry[]> = new Map(),
    /** Set for a Freeway-managed batch: the bucket its jobs were planned on. */
    freewayBucketKey?: string,
    /** Set when the plan relaxed this batch's band floor one tier (Addendum G). */
    freewayDegraded?: Assignment['degraded'],
    /** Set for a Freeway-managed batch: its rate-governor admission descriptor. */
    admission?: Admission,
    /** Shared by every segment unpacked from the same original packed batch. */
    freewayBatchRequests: { count: number } = { count: 0 },
    /** The speed/quality priority captured when this batch was planned. */
    plannedPriority?: FreewayPriority,
  ): Promise<void> {
    /**
     * Undo this batch's queue admission on a pre-dispatch short-circuit — a
     * no-route/disabled/missing module, a Freeway park or block, or every
     * decision absorbed by a trivial/glossary/TM hit before a provider call
     * was ever made. The queue's own `tryAcquire` already spent one request
     * permit and the full projected token cost before this task even started
     * running (see JobQueue.canStart), and nothing else gives either back —
     * left alone, a run where TM/glossary/trivial hits absorb most batches
     * would pace itself against calls it is barely making. Callers must
     * never reach this after `dispatchFreewayBatch` has actually been
     * invoked: from that point its own "permit spent" invariant owns the
     * accounting, and refunding on top of it would return a permit a real
     * call already spent.
     *
     * `admission.spent` already true ON ENTRY to this call is a SEPARATE
     * case from that: it means this admission is not the queue's own — it is
     * a per-language segment's synthetic stand-in (built a few frames up,
     * for `i > 0` of a multi-language reroute split), pre-marked `spent`
     * precisely because the queue never ran `tryAcquire` on it at all. Its
     * permits are meant to be taken later, by the "permit spent" invariant
     * at its own eventual dispatch — never here. A real queue admission is
     * never spent yet at any point this function can reach it (spent is set
     * only once `dispatchFreewayBatch`'s hop loop actually runs, strictly
     * after every site that calls this), so checking `spent` reliably tells
     * the two apart.
     */
    const refundUnusedAdmission = (): void => {
      if (admission && !admission.spent)
        this.governor.refund(admission.key, admission.projectedTokens);
    };
    const status = this.runs.get(runId);
    if (!status || status.status === RunStatusCode.Cancelled) {
      refundUnusedAdmission();
      return;
    }
    const signal = this.controllers.get(runId)?.signal;
    /** Gate outcomes observed on each bucket this batch touched (flushed once, at settle). */
    const freewayGateOutcomes = new Map<string, Array<{ language: string; passed: boolean }>>();
    let freewayDeps: BucketSourceDeps | undefined;

    // Per-call record of which of THIS batch's decisions have already been
    // counted (recordFailure or countCompleted). The run-global
    // completed/failed counters are shared across concurrently-running sibling
    // batches/singles of the same run, so the outer catch below must fail only
    // the decisions this call left unsettled — never a "total − completed −
    // failed" delta, which would steal in-flight sibling decisions.
    const settled = new Set<string>();
    const settleKey = (d: RoutingDecision): string => `${d.entry.id}::${d.targetLanguage}`;
    /** Overflow verdicts seen in this batch; logged as one line at settle. */
    const overflowSeen = { count: 0, worstRatio: 0, languages: new Set<string>() };
    const gateBatch: LqaGate = async (entry, result, gateProjectId, targetLanguage, ...rest) => {
      const verdict = await this.lqaGate(entry, result, gateProjectId, targetLanguage, ...rest);
      if (verdict?.overflow) {
        overflowSeen.count++;
        overflowSeen.worstRatio = Math.max(overflowSeen.worstRatio, verdict.overflowRatio ?? 0);
        if (targetLanguage) overflowSeen.languages.add(targetLanguage);
      }
      return verdict;
    };

    try {
      const moduleLog = this.moduleLogSink();

      const first = decisions[0];
      if (!first) {
        refundUnusedAdmission();
        return;
      }

      const { moduleId: routedModuleId } = first;
      // Null-routed decisions (router found no rule) fail authoritatively
      // here with the 'no-route' contract. Every group — including the
      // single-element groups groupDecisions emits for null-routed or
      // non-batch-capable modules — flows through this one dispatch path.
      if (routedModuleId === null) {
        for (const d of decisions) {
          this.recordFailure(status, d.entry.id, d.targetLanguage, 'no-route', 'no-route');
          settled.add(settleKey(d));
          this.logger.warn('translation:failed', {
            runId,
            entryId: d.entry.id,
            targetLanguage: d.targetLanguage,
            error: 'no-route',
            code: 'no-route',
            context: d.entry.context ?? null,
          });
        }
        this.emitProgress(runId, status);
        refundUnusedAdmission();
        return;
      }
      let projectEntries = moduleConfigs as Record<string, ProjectModuleConfigEntry | undefined>;
      let global = await this.globalConfigStore.load();
      // Freeway goes by the switches of right now, the project's and the workspace's.
      const loadFreewayDeps = async (): Promise<BucketSourceDeps> => {
        const latest = await this.globalConfigStore.load().catch(() => undefined);
        projectEntries = await this.projectEntriesNow(projectId, projectEntries);
        if (latest) global = latest;
        freewayDeps = this.freewayBucketDeps(global, projectEntries, sessionId);
        return freewayDeps;
      };
      const freewayPriority = plannedPriority ?? freewayPriorityOf(global);
      if (!global.settings?.freewayAlwaysContinueBelowTarget && !status.belowTargetAccepted) {
        freewayDegraded = undefined;
      }

      // A Freeway batch re-validates its planned bucket here: run-start
      // eligibility is deliberately coarse, and the shared free quota may have
      // moved between planning and this batch's turn in the queue. A reroute
      // rewrites the batch's target in place; a deferral parks its pairs; a
      // block fails them with the Freeway hint.
      let moduleId: string = routedModuleId;
      let bucketKey = freewayBucketKey;
      let freewayLookedAt: number | undefined;
      if (bucketKey !== undefined) {
        projectEntries = await this.projectEntriesNow(projectId, projectEntries);
        freewayDeps = this.freewayBucketDeps(global, projectEntries, sessionId);
        const lookingAt = Date.now();
        let revalidated = await this.revalidateFreewayBatch(
          decisions,
          bucketKey,
          freewayDeps,
          lookingAt,
          freewayDegraded?.toTier as DifficultyBand | undefined,
          freewayMinBand(status.request),
          freewayPriority,
          !!(global.settings?.freewayAlwaysContinueBelowTarget || status.belowTargetAccepted),
        );
        // A packed mixed-target batch is valid only on the bucket it was
        // planned for. `revalidateGroup` derives one band and one language
        // from the group's FIRST decision, so anything other than 'keep' —
        // rerouting to a substitute bucket, parking, or blaming the whole
        // batch — would decide for languages it never examined. Split into
        // single-language segments and run each through this same path, which
        // then revalidates (and reroutes/defers/blocks) per language.
        if (
          revalidated.kind !== 'keep' &&
          new Set(decisions.map((d) => d.targetLanguage)).size > 1
        ) {
          const targetBucketKey = bucketKey;
          const segments = TranslationEngine.languageBounds(decisions).map(([start, end]) =>
            decisions.slice(start, end),
          );
          // This turns ONE admitted batch into `segments.length` recursive
          // dispatches, each making its own provider call: segment 0 is the
          // call the admission was actually for, but every segment after it
          // is a call the admission check never saw. Threading the SAME
          // shared `admission` to every segment would let each one
          // independently reconcile the SAME projected debit on success,
          // crediting the governor (segments − 1) × projectedTokens it never
          // spent. Instead, each segment beyond the first gets its OWN fresh
          // admission (a copied key plus that segment's own projection),
          // pre-marked `spent` so the "permit spent" invariant in
          // dispatchFreewayBatch force-acquires its first call rather than
          // treating it as the one the queue already admitted. The key is
          // only a placeholder here — each segment's OWN pre-dispatch
          // revalidation (this same recursive call, one language down) may
          // land it on a DIFFERENT bucket than this one started on, and the
          // sync right before that segment's own dispatch (below, where
          // `state` is built) re-points it there before anything forces.
          let projectionView: BucketView | undefined;
          if (segments.length > 1 && admission) {
            const buckets = await loadBucketViews(Date.now(), freewayDeps, {
              onlyBucketKey: targetBucketKey,
            });
            projectionView = buckets.find((b) => b.bucketKey === targetBucketKey);
          }
          for (let i = 0; i < segments.length; i++) {
            const segment = segments[i]!;
            let segmentAdmission = admission;
            if (i > 0 && admission) {
              const segChars = segment.reduce((sum, d) => sum + d.entry.sourceText.length, 0);
              const avgChars = segment.length === 0 ? 0 : Math.round(segChars / segment.length);
              segmentAdmission = {
                key: { ...admission.key },
                projectedTokens: projectedRequestTokens(
                  projectionView ?? {},
                  avgChars * segment.length,
                ),
                spent: true,
              };
            }
            await this.processBatchJob(
              runId,
              projectId,
              segment,
              sourceLanguage,
              projectEntries,
              sessionId,
              tmPolicy,
              referenceLanguage,
              examplesByLanguage,
              dispatchOptions,
              project,
              achievementPairMap,
              bucketKey,
              freewayDegraded,
              segmentAdmission,
              freewayBatchRequests,
              freewayPriority,
            );
            // The segment's own call has counted (or parked) every pair in it;
            // record that here so this call's catch-all cannot fail them twice.
            for (const d of segment) settled.add(settleKey(d));
          }
          return;
        }
        // The views a 'blocked' verdict below was reached against, so the
        // failure can say why nothing is left.
        let blockedViews: BucketView[] | undefined;
        if (revalidated.kind === 'defer' || revalidated.kind === 'blocked') {
          const now = Date.now();
          const views = await loadBucketViews(now, freewayDeps);
          blockedViews = views;
          const minBand = freewayMinBand(status.request);
          const resolution = resolveFreewayDecisions(decisions, views, now, {
            ...(minBand !== undefined ? { minBand } : {}),
            priority: freewayPriority,
            belowTarget:
              global.settings?.freewayAlwaysContinueBelowTarget || status.belowTargetAccepted
                ? 'allow'
                : 'ask',
          });
          if (
            resolution.needsConfirmation.reduce((count, group) => count + group.pairs.length, 0) ===
            decisions.length
          ) {
            for (const confirmation of resolution.needsConfirmation) {
              this.parkBelowTarget(status, confirmation);
            }
            for (const d of decisions) settled.add(settleKey(d));
            this.emitProgress(runId, status);
            refundUnusedAdmission();
            return;
          }
          const assignment = resolution.assignedGroups[0];
          if (
            resolution.assignedGroups.length === 1 &&
            assignment?.degraded &&
            assignment.decisions.length === decisions.length
          ) {
            const firstDecision = assignment.decisions[0]!;
            freewayDegraded = assignment.degraded;
            revalidated = {
              kind: 'reroute',
              bucketKey: assignment.bucketKey,
              moduleId: firstDecision.moduleId!,
              modelId: firstDecision.modelOverride!,
              qualityTier: firstDecision.freewayTier!,
              batchSize: assignment.batchSize,
            };
          }
        }
        if (revalidated.kind === 'reroute') {
          if (revalidated.degraded) freewayDegraded = revalidated.degraded;
          this.logger.info('translation:freeway-rerouted', {
            runId,
            from: bucketKey,
            to: revalidated.bucketKey,
            reason: 'revalidate',
          });
          this.recordFreewayDetail(
            runId,
            formatRerouteDetail({
              from: bucketKey,
              to: revalidated.bucketKey,
              reason: 'revalidate',
            }),
          );
          this.recordFreewayMove(status, bucketKey, revalidated.bucketKey, 'revalidate');
          moduleId = revalidated.moduleId;
          bucketKey = revalidated.bucketKey;
          for (const d of decisions) {
            d.moduleId = revalidated.moduleId;
            d.modelOverride = revalidated.modelId;
            d.freewayTier = revalidated.qualityTier;
            d.freewayBucketKey = revalidated.bucketKey;
          }
        } else if (revalidated.kind === 'defer') {
          this.deferPairsForQuota(
            status,
            decisions.map((d) => ({ entryId: d.entry.id, targetLanguage: d.targetLanguage })),
            revalidated.resumeAt,
            revalidated.reason ?? 'quota',
          );
          for (const d of decisions) settled.add(settleKey(d));
          this.logger.info('translation:freeway-deferred', {
            runId,
            bucketKey,
            pairs: decisions.length,
            resumeAt: revalidated.resumeAt,
          });
          this.recordFreewayDetail(
            runId,
            formatDeferralDetail(decisions.length, revalidated.resumeAt, revalidated.reason),
          );
          this.emitProgress(runId, status);
          refundUnusedAdmission();
          return;
        } else if (revalidated.kind === 'blocked') {
          await this.recordFreewayBlocked(
            runId,
            status,
            decisions.map((d) => ({ entryId: d.entry.id, targetLanguage: d.targetLanguage })),
            blockedViews,
            global,
            sessionId,
          );
          for (const d of decisions) settled.add(settleKey(d));
          refundUnusedAdmission();
          return;
        } else if (revalidated.moduleId !== moduleId) {
          // The same model of the same provider, only through another instance.
          // So the plan still holds, also for a batch in several languages.
          this.logger.info('translation:freeway-instance-swapped', {
            runId,
            from: moduleId,
            to: revalidated.moduleId,
            bucketKey,
            reason: 'revalidate',
          });
          moduleId = revalidated.moduleId;
          for (const d of decisions) d.moduleId = revalidated.moduleId;
        }
        freewayLookedAt = lookingAt;
      }

      const projectEntry = projectEntries[moduleId];
      const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntry);
      let metricsModel =
        first.modelOverride ??
        (typeof effective.config.model === 'string' ? effective.config.model : null);

      if (!effective.enabled || effective.active === false) {
        for (const d of decisions) {
          this.recordFailure(
            status,
            d.entry.id,
            d.targetLanguage,
            'module-disabled',
            'module-disabled',
          );
          settled.add(settleKey(d));
          metricsCollector.recordFailure(moduleId, metricsModel);
          this.logger.error('translation:failed', {
            runId,
            entryId: d.entry.id,
            targetLanguage: d.targetLanguage,
            error: 'module-disabled',
            code: 'module-disabled',
            moduleId,
            context: d.entry.context ?? null,
          });
        }
        this.emitProgress(runId, status);
        refundUnusedAdmission();
        return;
      }

      if (bucketKey !== undefined && freewayDegraded) {
        // Reaching here means the batch WILL dispatch ('keep' or 'reroute')
        // while its band floor is relaxed (Addendum G) — surface why a
        // lower-tier bucket serves a hard-band entry, whichever revalidation
        // branch routed it. `bucketKey` is already the post-reroute key at this
        // point, so the log names the bucket that is actually about to serve
        // the batch. After the module-disabled gate, too: a batch that fails
        // there dispatches nothing, and a degrade line for it would describe a
        // routing decision no bucket ever acted on.
        this.logger.info('translation:freeway-degraded', {
          runId,
          bucketKey,
          band: freewayDegraded.fromTier,
          fromTier: freewayDegraded.fromTier,
          toTier: freewayDegraded.toTier,
          waitedAlternativeMs: freewayDegraded.waitedAlternativeMs,
        });
        this.recordFreewayDetail(runId, formatDegradedDetail(freewayDegraded));
      }

      const batchOverrides: Record<string, unknown> = {};
      if (first.modelOverride) batchOverrides.model = first.modelOverride;
      if (first.reasoningEffortOverride)
        batchOverrides.reasoningEffort = first.reasoningEffortOverride;

      // Freeway manages a handful of dispatch settings itself, from snapshot
      // facts about the chosen model — applied after the batch overrides so
      // they win over the user's config. Empty (and therefore inert) for a
      // batch this run routed directly rather than through Freeway.
      const freewayOverrides =
        bucketKey === undefined
          ? {}
          : freewayModuleOverrides(freewayBucketBaseModuleId(bucketKey), first.modelOverride ?? '');

      const routedModule = this.moduleRegistry.createWithConfig(
        moduleId,
        {
          ...effective.config,
          ...this.rateLimitConfig(global),
          ...batchOverrides,
          ...freewayOverrides,
          log: moduleLog,
        },
        sessionId,
      );
      // Builds the module instance a Freeway failover/escalation target needs:
      // that bucket's own module config plus its model as the override, and
      // the new bucket's own Freeway-managed dispatch settings (the hop may
      // cross from a model that wants structured output to one that must not).
      // `nextModuleId` is the resolved dispatch id (base or instance) — the
      // module is actually built from it — while `nextBucketKey` (always
      // base-keyed) recovers the snapshot's base id for the overrides lookup.
      const createFreewayModule = (
        nextModuleId: string,
        modelId: string,
        nextBucketKey: string,
      ): TranslationModule | undefined => {
        const nextEffective = resolveEffectiveModuleConfig(
          nextModuleId,
          global,
          projectEntries[nextModuleId],
        );
        return this.moduleRegistry.createWithConfig(
          nextModuleId,
          {
            ...nextEffective.config,
            ...this.rateLimitConfig(global),
            model: modelId,
            ...freewayModuleOverrides(freewayBucketBaseModuleId(nextBucketKey), modelId),
            log: moduleLog,
          },
          sessionId,
        );
      };
      if (!routedModule) {
        for (const d of decisions) {
          this.recordFailure(
            status,
            d.entry.id,
            d.targetLanguage,
            'module-not-found',
            'module-not-found',
          );
          settled.add(settleKey(d));
          metricsCollector.recordFailure(moduleId, metricsModel);
          this.logger.error('translation:failed', {
            runId,
            entryId: d.entry.id,
            targetLanguage: d.targetLanguage,
            error: 'module-not-found',
            code: 'module-not-found',
            moduleId,
            context: d.entry.context ?? null,
          });
        }
        this.emitProgress(runId, status);
        refundUnusedAdmission();
        return;
      }
      // Mutable: a Freeway failover can move this batch to another bucket's
      // module mid-flight (see dispatchFreewayBatch).
      let module: TranslationModule = routedModule;

      for (const d of decisions) {
        this.logger.info('translation:start', {
          runId,
          entryId: d.entry.id,
          targetLanguage: d.targetLanguage,
          moduleId,
          context: d.entry.context ?? null,
        });
      }

      const glossaryCache = await this.fetchGlossariesForBatch(projectId, decisions);

      // --- Trivial matcher short-circuit (processBatchJob) ---
      const { trivialResults, remaining } = this.findTrivialMatches(
        decisions,
        sourceLanguage,
        glossaryCache,
      );

      for (const { decision: d, matcherId, translatedText } of trivialResults) {
        await this.persistTrivialResult(projectId, status, d, matcherId, translatedText, project);
        settled.add(settleKey(d));
      }

      if (remaining.length === 0) {
        refundUnusedAdmission();
        return;
      }

      type MaskedEntry = {
        decision: RoutingDecision;
        masked: string;
        plan: ReturnType<typeof maskText>['plan'];
        trivial: boolean;
        referenceTerms: GlossaryTerm[];
        glossaryById: Map<string, GlossaryTerm>;
        tmFingerprint: TmFingerprint;
        /** "Similar prior translation" hints appended to the job context. */
        tmHints?: string;
        /** Reference translation attached to the job as LLM prompt context. */
        reference?: TranslationJob['reference'];
      };
      const maskedEntries: MaskedEntry[] = remaining.map((d) => {
        const glossary = glossaryCache.get(this.glossaryEntryKey(d.targetLanguage, d.entry));
        const { masked, plan, trivial } = maskText(
          d.entry.sourceText,
          glossary?.constantTerms ?? [],
          { runtimePlaceholders: d.entry.collection === 'client' },
        );
        const reference = this.jobReference(d.entry, d.targetLanguage, referenceLanguage);
        return {
          decision: d,
          masked,
          plan,
          trivial,
          referenceTerms: glossary?.referenceTerms ?? [],
          glossaryById: glossary?.glossaryById ?? new Map<string, GlossaryTerm>(),
          tmFingerprint: buildTmFingerprint(d.entry, d.promptOptions),
          ...(reference ? { reference } : {}),
        };
      });

      const nonTrivialEntries = maskedEntries.filter((e) => !e.trivial);
      const trivialEntries = maskedEntries.filter((e) => e.trivial);
      for (const e of trivialEntries) {
        const restored = restoreFinal(
          e.decision.entry.sourceText,
          e.masked,
          e.plan,
          e.glossaryById,
          e.decision.targetLanguage,
        );
        const result: TranslationResult = {
          entryId: e.decision.entry.id,
          targetLanguage: e.decision.targetLanguage,
          translatedText: restored,
        };
        // A glossary-constant short-circuit never reaches a bucket — even for
        // a Freeway-routed decision the plan already stamped — so the tier
        // and its bucket key must be explicitly cleared, not inherited via
        // the spread above.
        const persistDecision: RoutingDecision = {
          ...e.decision,
          moduleId: 'glossary-constant',
          freewayTier: undefined,
          freewayBucketKey: undefined,
        };
        const isSaved = await this.persistResult(
          projectId,
          e.decision.entry,
          e.decision.targetLanguage,
          result,
          persistDecision,
          runId,
        );
        if (!isSaved) {
          settled.add(settleKey(e.decision));
          this.keepTextOfOthers(status, e.decision);
          continue;
        }
        const constantVerdict = await gateBatch(
          e.decision.entry,
          result,
          projectId,
          e.decision.targetLanguage,
          [],
          project,
        );
        this.countCompleted(status, e.decision.targetLanguage, constantVerdict?.passed === false);
        settled.add(settleKey(e.decision));
        this.logger.info('translation:done', {
          runId,
          entryId: e.decision.entry.id,
          targetLanguage: e.decision.targetLanguage,
          moduleId: 'glossary-constant',
          context: e.decision.entry.context ?? null,
        });
        this.emitProgress(runId, status);
      }

      if (nonTrivialEntries.length === 0) {
        refundUnusedAdmission();
        return;
      }

      // --- Translation-memory consult (after masking, like trivial matchers) ---
      const tmMisses: MaskedEntry[] = [];
      for (const e of nonTrivialEntries) {
        if ((status.status as RunStatusCode) === RunStatusCode.Cancelled || signal?.aborted) {
          refundUnusedAdmission();
          return;
        }
        let tmLookup = await this.tmLookupSafe(
          e.masked,
          e.decision.targetLanguage,
          e.tmFingerprint,
          tmPolicy,
          e.decision.entry,
        );
        // Never auto-apply a TM hit over an explicit reference-informed
        // request — keep the hints only.
        if (e.reference && tmLookup.autoApply) {
          tmLookup = { autoApply: null, hints: tmLookup.hints };
        }
        if (tmLookup.autoApply) {
          const tmRestored = restoreFinal(
            e.decision.entry.sourceText,
            tmLookup.autoApply.translatedText,
            e.plan,
            e.glossaryById,
            e.decision.targetLanguage,
          );
          const tmResult: TranslationResult = {
            entryId: e.decision.entry.id,
            targetLanguage: e.decision.targetLanguage,
            translatedText: tmRestored,
          };
          // Gate BEFORE persisting: a rejected hit is demoted to a hint and
          // the entry joins the module batch.
          const tmLqaResult = await gateBatch(
            e.decision.entry,
            tmResult,
            projectId,
            e.decision.targetLanguage,
            [],
            project,
          );
          if (!tmLqaResult || tmLqaResult.passed) {
            const isSaved = await this.persistResult(
              projectId,
              e.decision.entry,
              e.decision.targetLanguage,
              tmResult,
              {
                ...e.decision,
                moduleId: TM_MODULE_ID,
                // A translation-memory hit never touched a bucket either —
                // clear a tier (and its bucket key) the plan may have
                // stamped, same as the glossary-constant short-circuit above.
                freewayTier: undefined,
                freewayBucketKey: undefined,
              },
              runId,
            );
            if (!isSaved) {
              settled.add(settleKey(e.decision));
              this.keepTextOfOthers(status, e.decision);
              continue;
            }
            // Persisted only when the gate passed (or had no verdict).
            this.countCompleted(status, e.decision.targetLanguage, false);
            settled.add(settleKey(e.decision));
            this.logger.info('translation:done', {
              runId,
              entryId: e.decision.entry.id,
              targetLanguage: e.decision.targetLanguage,
              moduleId: TM_MODULE_ID,
              tmHit: true,
              context: e.decision.entry.context ?? null,
            });
            this.emitProgress(runId, status);
            continue;
          }
          this.logger.info('translation:tm-rejected', {
            runId,
            entryId: e.decision.entry.id,
            targetLanguage: e.decision.targetLanguage,
            issues: tmLqaResult.issues.length,
          });
          tmLookup = {
            autoApply: null,
            hints: [
              { variant: tmLookup.autoApply, reason: tmRejectionReason(tmLqaResult) },
              ...tmLookup.hints,
            ].slice(0, MAX_TM_HINTS),
          };
        }
        e.tmHints = formatTmHints(tmLookup.hints, (text) =>
          restoreText(text, e.plan, e.glossaryById, e.decision.targetLanguage),
        );
        tmMisses.push(e);
      }

      if (tmMisses.length === 0) {
        // Translation-memory/glossary/trivial hits absorbed the whole batch —
        // no provider call will ever happen for the admission this batch was
        // queued under.
        refundUnusedAdmission();
        return;
      }

      const uncachedNonTrivialEntries = tmMisses;

      const isEntryBatchMode = effective.config.batchMode === 'entry';
      const targetLanguages = Array.from(new Set(decisions.map((d) => d.targetLanguage)));
      // A multi-language FREEWAY batch is a packed mixed-target chunk (M9's
      // packAssignedGroups merges languages only onto a bucket whose provider
      // declares supportsMixedBatch, and sizes the batch as ONE request), so it
      // dispatches mixed whatever batch mode the workspace configured — Freeway
      // owns its own dispatch shape, like the rest of freewayModuleOverrides.
      const shouldDispatchMixedTargetChunk =
        targetLanguages.length > 1 && (isEntryBatchMode || bucketKey !== undefined);
      const jobsByTargetLanguage = new Map<string, Array<{ index: number; job: TranslationJob }>>();
      const indexedJobs: Array<{ index: number; job: TranslationJob }> = [];
      for (let index = 0; index < uncachedNonTrivialEntries.length; index++) {
        const entry = uncachedNonTrivialEntries[index];
        const lengthLimit = lengthLimitForJob(entry.decision.entry, entry.decision.targetLanguage);
        const examples = examplesByLanguage?.get(entry.decision.targetLanguage);
        const achievement = project
          ? buildAchievementPromptContext(
              entry.decision.entry,
              entry.decision.targetLanguage,
              project,
              achievementPairMap,
            )
          : undefined;
        const job: TranslationJob = {
          entryId: entry.decision.entry.id,
          sourceText: entry.masked,
          sourceLanguage,
          targetLanguage: entry.decision.targetLanguage,
          glossary: entry.referenceTerms,
          glossaryId: entry.decision.entry.assignedGlossaryIds?.[0] ?? 'project',
          promptOptions: achievement
            ? {
                ...effectivePromptOptions(entry.decision.entry, entry.decision.promptOptions),
                achievement,
              }
            : effectivePromptOptions(entry.decision.entry, entry.decision.promptOptions),
          context: appendTmHints(entry.decision.entry.context, entry.tmHints),
          ...(entry.reference ? { reference: entry.reference } : {}),
          ...(lengthLimit ? { lengthLimit } : {}),
          ...(examples?.length ? { examples } : {}),
        };
        const indexedJob = { index, job };
        indexedJobs.push(indexedJob);
        if (!shouldDispatchMixedTargetChunk) {
          const targetJobs = jobsByTargetLanguage.get(entry.decision.targetLanguage);
          if (targetJobs) {
            targetJobs.push(indexedJob);
          } else {
            jobsByTargetLanguage.set(entry.decision.targetLanguage, [indexedJob]);
          }
        }
      }

      const dispatchBatches = shouldDispatchMixedTargetChunk
        ? [indexedJobs]
        : Array.from(jobsByTargetLanguage.values());

      const moduleResults: Array<TranslationResult | undefined> = new Array(
        uncachedNonTrivialEntries.length,
      );
      // Indices whose dispatch batch failed outright — already recorded as
      // failures, so the persistence loop below must skip them.
      const dispatchFailed = new Set<number>();
      // Indices parked for quota (or blocked) by a Freeway failover: neither
      // dispatched nor failed, so the persistence loop must skip them too.
      const deferredIndices = new Set<number>();
      // Persists + LQA-gates + records progress for ONE entry's result. Called
      // either from onJobComplete (as soon as a module reports a job mid-batch)
      // or from the fallback loop after the whole dispatch batch resolves (for
      // modules that don't report incrementally). Returns true when the run
      // was just cancelled for an auth failure — the caller must stop.
      const finalizeEntryResult = async (i: number): Promise<boolean> => {
        const e = uncachedNonTrivialEntries[i];
        const moduleResult = moduleResults[i];
        // Empty/whitespace output with no error is a failure, not a success —
        // otherwise it persists as `translated` and a reTranslate overwrites
        // good text with ''. Empty/whitespace SOURCE never reaches dispatch
        // (trivial `emptyMatcher` short-circuits it), so this is always genuine.
        const emptyOutput =
          !!moduleResult && !moduleResult.error && !moduleResult.translatedText?.trim();
        // A batch can move to another instance or model on its way, and results
        // arrive before `moduleId` follows. The decision names who served it.
        const servingModuleId = e.decision.moduleId ?? moduleId;
        const servingModel =
          bucketKey === undefined ? metricsModel : (e.decision.modelOverride ?? metricsModel);
        if (!moduleResult || moduleResult.error || emptyOutput) {
          // Freeway partial-batch: a transient-shaped per-result error (a
          // passing 5xx, timeout, or "high demand"/"try again later"
          // provider messaging) parks once instead of failing, so one flaky
          // call in an otherwise-healthy batch doesn't strand the pair.
          // Only a GENUINE error (not empty-output-only) qualifies, and
          // only when none of the more specific classifiers
          // — rate-limit (which never reaches here: a per-result rate limit
          // is surfaced as a throw earlier in dispatchFreewayBatch), auth,
          // or model-unavailable — claim it first, mirroring the precedence
          // every other call site in this engine follows. And only the
          // FIRST time this (entry, language) pair sees one in this run: a
          // second transient hit fails it like any other error, capping the
          // extra spend at one retry per pair. Never cools the bucket — the
          // bucket's OTHER jobs in this very batch are proof it works.
          if (
            bucketKey !== undefined &&
            freewayDeps &&
            moduleResult?.error &&
            !isRunCancellingAuthError(moduleResult.error) &&
            !isModelUnavailableError(moduleResult.error) &&
            isTransientProviderError(moduleResult.error)
          ) {
            const pairKey = `${e.decision.entry.id}\0${e.decision.targetLanguage}`;
            let parkedOnce = this.freewayTransientParkedPairs.get(runId);
            if (!parkedOnce) {
              parkedOnce = new Set<string>();
              this.freewayTransientParkedPairs.set(runId, parkedOnce);
            }
            if (!parkedOnce.has(pairKey)) {
              parkedOnce.add(pairKey);
              this.deferPairsForQuota(
                status,
                [{ entryId: e.decision.entry.id, targetLanguage: e.decision.targetLanguage }],
                Date.now() + 60_000,
                'provider-error',
              );
              settled.add(settleKey(e.decision));
              deferredIndices.add(i);
              this.emitProgress(runId, status);
              return false;
            }
          }
          // A module-provided error string may echo a raw credential (e.g. a
          // provider auth failure quoting the key) — sanitize before it's
          // recorded/logged (pattern-strip + live-vault value scrub), same as
          // the batch-uncaught catch below.
          const rawErr = moduleResult?.error
            ? moduleResult.error
            : emptyOutput
              ? 'empty translation'
              : 'empty result';
          // Classify from the raw value — sanitizing can mask the signal.
          const code = classifyFailure(rawErr);
          const errMsg = moduleResult?.error
            ? sanitizeLogObject({ m: toErrorMessage(moduleResult.error) }).m
            : rawErr;
          this.logger.warn('translation:failed', {
            runId,
            entryId: e.decision.entry.id,
            targetLanguage: e.decision.targetLanguage,
            moduleId: servingModuleId,
            error: errMsg,
            code,
            context: e.decision.entry.context ?? null,
          });
          if (moduleResult?.error && countsAsProviderFailure(moduleResult.error)) {
            this.noteProviderFailure(
              runId,
              status,
              servingModel ?? servingModuleId,
              moduleResult.error,
              1,
            );
          }
          this.recordFailure(status, e.decision.entry.id, e.decision.targetLanguage, errMsg, code);
          settled.add(settleKey(e.decision));
          metricsCollector.recordFailure(servingModuleId, servingModel);
          this.emitProgress(runId, status);
          // Per-result auth failure (modules that surface 401/403 as an error
          // string rather than throwing) — cancel the run.
          // Mixed-auth accounting: this fires on the FIRST result whose error
          // string signals auth and returns immediately; since cancel() flips
          // the whole run Cancelled (idempotent) and callers check status
          // before invoking this again, sibling results are not lost, but a
          // result[k>0]-only auth error is acted on only after earlier
          // results persisted.
          if (moduleResult?.error) {
            // A Freeway credential belongs to the modules that run on it, not
            // to the bucket it's dispatching: mark it there and let the run go
            // on without it instead of cancelling.
            if (
              bucketKey !== undefined &&
              freewayDeps &&
              isRunCancellingAuthError(moduleResult.error)
            ) {
              await markFreewayCredentialBad(servingModuleId, freewayDeps);
              return false;
            }
            if (await this.maybeCancelForAuth(runId, servingModuleId, moduleResult.error)) {
              return true;
            }
          }
          return false;
        }

        const diagnostics = verifyMaskedTranslation(moduleResult.translatedText, e.plan);
        const maskIssues: import('@zercade-dev/narn-shared').LQAIssue[] = [];
        if (diagnostics.hasIssues) {
          metricsCollector.recordMaskMismatch(servingModuleId, servingModel);
          this.logger.warn('translation:mask-mismatch', {
            runId,
            entryId: e.decision.entry.id,
            targetLanguage: e.decision.targetLanguage,
            moduleId: servingModuleId,
            missing: diagnostics.missing,
            unknown: diagnostics.unknown,
            duplicated: diagnostics.duplicated,
          });
          maskIssues.push(...maskDiagnosticsToIssues(diagnostics));
        }

        const restored = restoreFinal(
          e.decision.entry.sourceText,
          moduleResult.translatedText,
          e.plan,
          e.glossaryById,
          e.decision.targetLanguage,
        );
        const result: TranslationResult = {
          entryId: e.decision.entry.id,
          targetLanguage: e.decision.targetLanguage,
          translatedText: restored,
          rawResponse: moduleResult.rawResponse,
        };
        const withIgnored = await this.storedWithIgnored(
          projectId,
          e.decision.entry,
          e.decision.targetLanguage,
        );
        // The stale-result-after-cancel race: re-check abort/cancel before
        // persisting a batch entry's result. A cancel between dispatch and
        // this finalize frees the project slot and may have started the next
        // run; a late batch result must not overwrite newer data under the
        // cancelled runId. Returning false (not an auth-cancel) leaves the
        // run terminal without counting this entry.
        if (signal?.aborted || this.runs.get(runId)?.status === RunStatusCode.Cancelled) {
          return false;
        }
        const isSaved = await this.persistResult(
          projectId,
          e.decision.entry,
          e.decision.targetLanguage,
          result,
          e.decision,
          runId,
        );
        if (!isSaved) {
          settled.add(settleKey(e.decision));
          this.keepTextOfOthers(status, e.decision);
          return false;
        }
        const batchLqaResult = await gateBatch(
          e.decision.entry,
          result,
          projectId,
          e.decision.targetLanguage,
          maskIssues,
          project,
        );
        // The bucket's quality signal for this language, folded into its stats
        // once the whole batch has settled.
        if (bucketKey !== undefined && batchLqaResult) {
          const outcomes = freewayGateOutcomes.get(bucketKey);
          const outcome = { language: e.decision.targetLanguage, passed: batchLqaResult.passed };
          if (outcomes) outcomes.push(outcome);
          else freewayGateOutcomes.set(bucketKey, [outcome]);
        }
        // No TM auto-record (memory holds only approved variants). On LQA
        // failure, defer a corrective pass to the end of the run when the
        // serving module can take corrective feedback.
        const deferCorrection =
          batchLqaResult &&
          !batchLqaResult.passed &&
          e.decision.moduleId !== null &&
          (typeof module.correctBatch === 'function' ||
            typeof module.retryWithFeedback === 'function')
            ? batchLqaResult
            : undefined;
        // Mark this decision settled unconditionally: its first pass DID persist,
        // so the outer catch must never double-fail it (load-bearing).
        settled.add(settleKey(e.decision));
        if (deferCorrection && e.decision.moduleId !== null) {
          // DEFER the completion accounting (completed++/recordSuccess/
          // translation:done) to the corrective pass: counting the string here
          // would let `completed` reach `total` while its correction is still
          // pending, making the run look idle to every per-project guard. It
          // stays pending (and persisted with the run) until the correction
          // settles. The MASKED first-pass output is what the correction
          // replays as the rejected attempt (see TranslationModule.retryWithFeedback).
          this.queueCorrection(status, {
            entryId: e.decision.entry.id,
            targetLanguage: e.decision.targetLanguage,
            previousText: moduleResult.translatedText,
            writtenText: restored,
            ...(withIgnored && withIgnored.text !== restored ? { replaced: withIgnored } : {}),
            issues: deferCorrection.issues,
            moduleId: e.decision.moduleId,
            ...(e.decision.modelOverride ? { modelOverride: e.decision.modelOverride } : {}),
            ...(e.decision.reasoningEffortOverride
              ? { reasoningEffortOverride: e.decision.reasoningEffortOverride }
              : {}),
            ...(e.decision.promptOptions ? { promptOptions: e.decision.promptOptions } : {}),
            ...((e.decision.freewayBucketKey ?? bucketKey) !== undefined
              ? { freewayBucketKey: (e.decision.freewayBucketKey ?? bucketKey) as string }
              : {}),
            ...(e.decision.freewayTier !== undefined
              ? { freewayTier: e.decision.freewayTier }
              : {}),
          });
        } else {
          // No correction possible: a failed verdict stays for review.
          this.countCompleted(status, e.decision.targetLanguage, batchLqaResult?.passed === false);
          metricsCollector.recordSuccess(servingModuleId, servingModel);
          this.logger.info('translation:done', {
            runId,
            entryId: e.decision.entry.id,
            targetLanguage: e.decision.targetLanguage,
            moduleId: servingModuleId,
            context: e.decision.entry.context ?? null,
            glossaryId: moduleResult.usedGlossaryId ?? null,
          });
        }
        this.emitProgress(runId, status);
        return false;
      };

      // Format-strike caps this RUN has learned, keyed by bucketKey (see
      // RunDetailsAcc.freewaySplitCaps): a Freeway group's planned batches
      // each run as their OWN `processBatchJob` call, so this must come from
      // the run-scoped accumulator (not a local declared here) or a bucket
      // that mis-parsed a full-size call in an earlier batch could never
      // teach a later one to pre-chunk instead of re-paying the same failure.
      // Undefined only when the run has no accumulator (e.g. after a
      // restart) — dispatchFreewayBatch treats that as "no caps known".
      const freewaySplitCaps = this.details.get(runId)?.freewaySplitCaps;
      // Maps a streamed result back to its index in uncachedNonTrivialEntries,
      // so onJobComplete (fired by the module mid-dispatch) can persist it
      // immediately instead of waiting for the whole dispatch batch to resolve.
      const keyToIndex = new Map<string, number>();
      for (let i = 0; i < uncachedNonTrivialEntries.length; i++) {
        const e = uncachedNonTrivialEntries[i];
        keyToIndex.set(`${e.decision.entry.id}::${e.decision.targetLanguage}`, i);
      }
      // Indices already finalized via onJobComplete — the fallback loop after
      // the dispatch loop must skip them to avoid double-persisting / double
      // counting status.completed.
      const processedIndices = new Set<number>();
      const onJobComplete = async (result: TranslationResult): Promise<void> => {
        if ((status.status as RunStatusCode) === RunStatusCode.Cancelled) return;
        const idx = keyToIndex.get(`${result.entryId}::${result.targetLanguage}`);
        if (idx === undefined || processedIndices.has(idx)) return;
        // A Freeway per-result ERROR is provisional: the dispatch layer may
        // still rescue those pairs (parse-failure split, all-errored
        // failover), and finalizing here would turn the rescue's streamed
        // result into a dedupe no-op. The post-dispatch loops finalize
        // whatever the OUTCOME carries — for a partial-batch error that is
        // this same error result, via the positional targetResults mapping.
        if (bucketKey !== undefined && freewayDeps && result.error) return;
        moduleResults[idx] = result;
        processedIndices.add(idx);
        await finalizeEntryResult(idx);
      };

      // A FREEWAY batch (`bucketKey !== undefined`) always has exactly ONE
      // entry in `dispatchBatches`, which is what makes the post-dispatch sync
      // below safe: it moves the outer module/moduleId/metricsModel after a
      // failover, while only the dispatched batch's own decisions are
      // re-pointed (inside dispatchFreewayBatch) — and persistResult /
      // retryLqaFailure attribute the text by `decision.moduleId`. A second
      // batch here would therefore persist a stale producer. It cannot occur:
      // a single-language Freeway group takes the `jobsByTargetLanguage` path
      // with exactly one language in it, and a PACKED mixed-target group takes
      // the `shouldDispatchMixedTargetChunk` path, which is one batch by
      // construction — packing is the only way a Freeway group holds more than
      // one language, and it merges only what one bucket serves in one
      // request. Should that ever change, attribution is not the first thing
      // that breaks (revalidateGroup still derives ONE band and language from
      // the first decision — which is why a mixed chunk must be unpacked
      // before any re-validation — and the per-group bucket/batchSize plan and
      // freewayModuleOverrides are per assignment too), so this is recorded as
      // an invariant rather than defended with a silent fix-up.
      for (const batchJobs of dispatchBatches) {
        if ((status.status as RunStatusCode) === RunStatusCode.Cancelled || signal?.aborted) break;
        let targetResults: TranslationResult[] = [];
        let batchError: unknown;
        /** Set when a Freeway failover ended in a park/block instead of results. */
        let batchAuthCancel = true;
        /**
         * Set when a degraded batch changed bucket mid-dispatch. The degrade is
         * re-stated only once the hop actually produces results — a hop that
         * ends in a park or a block served nothing, so naming its bucket would
         * credit it with text it never produced.
         */
        let degradedHop = false;
        const batchStartedAt = Date.now();
        if (bucketKey !== undefined && freewayDeps) {
          const callDeps = freewayDeps;
          // Sync the admission onto the bucket actually about to dispatch.
          // processBatchJob's OWN pre-dispatch revalidation (above) can
          // reroute `bucketKey` away from the one `admission.key` was built
          // for — the group's original plan-time bucket, or a multi-language
          // split segment's placeholder copy of it — before this call is
          // ever reached. Without this, the "permit spent" invariant inside
          // dispatchFreewayBatch (and its eventual release()) would
          // force-acquire/reconcile against a bucket nothing is actually
          // dispatching to.
          // A batch planned for another bucket may be larger than this one takes.
          const movedOffPlan = bucketKey !== freewayBucketKey;
          let rerouteSizeCap: number | undefined;
          if ((admission && admission.key.bucketKey !== bucketKey) || movedOffPlan) {
            const rebased = await loadBucketViews(Date.now(), freewayDeps, {
              onlyBucketKey: bucketKey,
            });
            const view = rebased.find((b) => b.bucketKey === bucketKey);
            if (view && movedOffPlan) {
              rerouteSizeCap = charCappedBatch(
                view,
                batchJobs.map(({ job }) => job),
              );
            }
            if (admission && admission.key.bucketKey !== bucketKey) {
              if (view) this.seedFreewayRescue(view, admission.key.tenantId, Date.now());
              admission.key = {
                tenantId: admission.key.tenantId,
                bucketKey,
                poolKey: view?.poolKey,
              };
              admission.rerouted = true;
              // The queue's tryAcquire admitted the ORIGINAL (now-stale)
              // bucket, not this one. If no call has happened on this
              // admission yet, the imminent first call is still unadmitted —
              // on the new bucket — so mark it spent here, BEFORE dispatch,
              // so the "permit spent" invariant force-acquires it (request AND
              // token cost) instead of treating it as already covered. Without
              // this, the new bucket goes un-debited AND gets credited on
              // success — manufactured headroom on the bucket the run is
              // actually spending on. The stale bucket's original debit stays
              // stranded on purpose: that call never happened there, and
              // handing it back would let the run re-spend headroom it was
              // never really promised on the bucket serving it.
              admission.spent = true;
            }
          }
          // Freeway batches never retry a 429 in place: the free quota they hit
          // is a day-scale budget, not a momentary burst, so the bucket is
          // cooled and the batch fails over to another one (once).
          const state: FreewayBatchState = {
            module,
            moduleId,
            modelId: metricsModel,
            bucketKey,
            qualityTier: first.freewayTier,
            lookedAt: freewayLookedAt,
          };
          // Held until the batch settles, so a notice is only ever first seen
          // saying what actually became of the requests.
          const heldFailures: HeldProviderFailure[] = [];
          // Which model served each entry. Read from `state` as results arrive,
          // because a later language part overwrites it.
          const servedBy = new Map<string, string>();
          const settleHeldFailures = (settled?: FreewayDispatchOutcome): void => {
            if (heldFailures.length === 0) return;
            try {
              if (settled?.kind === 'results') {
                const decided = batchJobs.map(
                  ({ index }) => uncachedNonTrivialEntries[index].decision,
                );
                for (const result of settled.results) {
                  if (result?.error || !result?.translatedText) continue;
                  const key = `${result.entryId}::${result.targetLanguage}`;
                  if (servedBy.has(key)) continue;
                  const decision = decided.find(
                    (d) =>
                      d.entry.id === result.entryId && d.targetLanguage === result.targetLanguage,
                  );
                  if (decision?.modelOverride) servedBy.set(key, decision.modelOverride);
                }
              }
              for (const failure of heldFailures) {
                this.noteProviderFailure(
                  runId,
                  status,
                  failure.model,
                  failure.error,
                  failure.pairKeys.length,
                  routingForHeldFailure(failure, servedBy, settled?.kind, !!signal?.aborted),
                );
              }
              // A cancelled run has already made its final write.
              if ((status.status as RunStatusCode) === RunStatusCode.Cancelled) {
                this.emitProgress(runId, status);
              }
            } catch (err) {
              this.logger.warn('translation:provider-failure-record-failed', {
                runId,
                error: toErrorMessage(err),
              });
            }
          };
          const dispatched = this.dispatchFreewayBatch({
            jobs: batchJobs.map(({ job }) => job),
            decisions: batchJobs.map(({ index }) => uncachedNonTrivialEntries[index].decision),
            state,
            batchBudget: { requests: freewayBatchRequests, hopUsed: false },
            deps: freewayDeps,
            loadDeps: loadFreewayDeps,
            keyOf: this.freewayKeyReader(sessionId),
            createModule: createFreewayModule,
            translateOptions: {
              ...dispatchOptions,
              onJobComplete: async (result) => {
                if (!result.error && result.translatedText) {
                  servedBy.set(
                    `${result.entryId}::${result.targetLanguage}`,
                    state.modelId ?? state.moduleId,
                  );
                }
                await onJobComplete(result);
              },
            },
            signal,
            onReroute: (info) => {
              this.recordFreewayDetail(runId, formatRerouteDetail(info));
              this.recordFreewayMove(status, info.from, info.to, info.reason);
            },
            onProviderFailure: (info) => heldFailures.push(info),
            onSplit: (info) => {
              this.recordFreewayDetail(runId, formatSplitDetail(info));
              if (status.freewayStats) status.freewayStats.splits++;
            },
            onCall: (info) => this.recordFreewayCall(status, info, callDeps),
            onUsage: (servingModuleId, results) =>
              this.recordUsage(status, servingModuleId, results, { freeway: true }),
            trackCall: (tag, call) => this.trackProviderCall(runId, status, tag, call),
            onSalvaged: (count) => {
              if (status.freewayStats) status.freewayStats.salvagedStrings += count;
            },
            degradedFloor: freewayDegraded?.toTier as DifficultyBand | undefined,
            minBand: freewayMinBand(status.request),
            priority: freewayPriority,
            allowBelowTarget: !!(
              global.settings?.freewayAlwaysContinueBelowTarget || status.belowTargetAccepted
            ),
            splitCaps: freewaySplitCaps,
            onRechunk: (info) => this.recordFreewayDetail(runId, formatRechunkDetail(info)),
            onUnpack: (info) => this.recordFreewayDetail(runId, formatUnpackDetail(info)),
            admission,
            ...(rerouteSizeCap !== undefined ? { sizeCap: rerouteSizeCap } : {}),
            onThrottle: (info) => {
              // Once per (run, bucket): a saturated bucket can force several
              // calls in one run, and the point is to tell the user the run
              // is pacing, not to echo it once per forced call.
              const acc = this.details.get(runId);
              if (!acc || acc.freewayThrottled.has(info.bucketKey)) return;
              acc.freewayThrottled.add(info.bucketKey);
              this.recordFreewayDetail(runId, formatThrottleDetail(info.bucketKey, info.waitMs));
            },
          });
          let outcome: FreewayDispatchOutcome;
          try {
            outcome = await dispatched;
          } catch (err) {
            settleHeldFailures();
            throw err;
          }
          settleHeldFailures(outcome);
          // A same-bucket auth failover (a sibling instance took over, see
          // dispatchFreewayBatch's 'keep' handling) changes state.moduleId
          // without changing state.bucketKey — sync on EITHER moving, or the
          // next batch in this run would start back on the marked module.
          if (state.bucketKey !== bucketKey || state.moduleId !== moduleId) {
            const bucketChanged = state.bucketKey !== bucketKey;
            // A same-bucket instance swap is NOT a reroute — the bucket is
            // identical, only the credential behind it changed — so log it
            // under a distinct event that names the instances, or this reads
            // as a from===to no-op reroute in the logs.
            if (bucketChanged) {
              this.logger.info('translation:freeway-rerouted', {
                runId,
                from: bucketKey,
                to: state.bucketKey,
                fromModuleId: moduleId,
                toModuleId: state.moduleId,
                reason: state.movedBy ?? 'dispatch-failure',
              });
            } else {
              this.logger.info('translation:freeway-instance-swapped', {
                runId,
                from: moduleId,
                to: state.moduleId,
                bucketKey,
                reason: state.movedBy ?? 'dispatch-failure',
              });
            }
            if (freewayDegraded && bucketChanged) degradedHop = true;
            module = state.module;
            moduleId = state.moduleId;
            bucketKey = state.bucketKey;
            metricsModel = state.modelId;
          }
          if (outcome.kind === 'results') {
            targetResults = outcome.results;
            if (freewayDegraded && degradedHop) {
              // The degraded batch failed over mid-dispatch and the new bucket
              // served it: name that bucket, or the earlier degrade line
              // attributes the tier relaxation to one that never produced the
              // text. `bucketKey` is already the post-hop key here.
              this.logger.info('translation:freeway-degraded', {
                runId,
                bucketKey,
                band: freewayDegraded.fromTier,
                fromTier: freewayDegraded.fromTier,
                toTier: freewayDegraded.toTier,
                waitedAlternativeMs: freewayDegraded.waitedAlternativeMs,
              });
              this.recordFreewayDetail(runId, formatDegradedDetail(freewayDegraded));
            }
            metricsCollector.recordLatency(moduleId, metricsModel, Date.now() - batchStartedAt);
          } else if (outcome.kind === 'defer' || outcome.kind === 'blocked') {
            const pairs: RunEntryLanguagePair[] = [];
            const remainingDecisions: RoutingDecision[] = [];
            for (const { index } of batchJobs) {
              if (processedIndices.has(index)) continue;
              const e = uncachedNonTrivialEntries[index];
              remainingDecisions.push(e.decision);
              pairs.push({
                entryId: e.decision.entry.id,
                targetLanguage: e.decision.targetLanguage,
              });
              settled.add(settleKey(e.decision));
              deferredIndices.add(index);
            }
            let remainingPairs = pairs;
            // What a 'blocked' outcome is recorded against (see recordFreewayBlocked).
            let blockedViews: BucketView[] | undefined;
            if (
              remainingDecisions.length > 0 &&
              (outcome.kind === 'blocked' ||
                outcome.resumeAt - Date.now() > FREEWAY_DEGRADE_WAIT_MS)
            ) {
              const now = Date.now();
              const views = await loadBucketViews(now, freewayDeps);
              blockedViews = views;
              const minBand = freewayMinBand(status.request);
              const resolution = resolveFreewayDecisions(remainingDecisions, views, now, {
                ...(minBand !== undefined ? { minBand } : {}),
                priority: freewayPriority,
                belowTarget:
                  global.settings?.freewayAlwaysContinueBelowTarget || status.belowTargetAccepted
                    ? 'allow'
                    : 'ask',
              });
              const feedbackPairs = new Set<string>();
              for (const confirmation of resolution.needsConfirmation) {
                this.parkBelowTarget(status, confirmation);
                for (const pair of confirmation.pairs) {
                  feedbackPairs.add(`${pair.entryId}\0${pair.targetLanguage}`);
                }
              }
              remainingPairs = pairs.filter(
                (pair) => !feedbackPairs.has(`${pair.entryId}\0${pair.targetLanguage}`),
              );
            }
            if (outcome.kind === 'defer') {
              this.deferPairsForQuota(status, remainingPairs, outcome.resumeAt, outcome.reason);
              this.logger.info('translation:freeway-deferred', {
                runId,
                bucketKey,
                pairs: pairs.length,
                resumeAt: outcome.resumeAt,
              });
              this.recordFreewayDetail(
                runId,
                formatDeferralDetail(pairs.length, outcome.resumeAt, outcome.reason),
              );
              this.emitProgress(runId, status);
            } else {
              await this.recordFreewayBlocked(
                runId,
                status,
                remainingPairs,
                blockedViews,
                global,
                sessionId,
              );
            }
            if (remainingPairs.length === 0) this.emitProgress(runId, status);
            continue;
          } else {
            batchError = outcome.error;
            batchAuthCancel = outcome.authCancel;
          }
        } else {
          try {
            targetResults = await withRateLimitRetry(
              async () => {
                const dispatched = await this.trackProviderCall(
                  runId,
                  status,
                  {
                    moduleId,
                    ...(metricsModel !== null ? { model: metricsModel } : {}),
                    freeway: false,
                  },
                  () =>
                    module.translate(
                      batchJobs.map(({ job }) => job),
                      signal,
                      { ...dispatchOptions, onJobComplete },
                    ),
                );
                // A module that flattens a 429 into a per-result `error` string
                // rather than throwing must still trigger the engine's 429
                // back-off. Surface it as a THROW so withRateLimitRetry re-sends
                // the whole batch (already-persisted jobs are deduped by
                // processedIndices in onJobComplete, so the count stays
                // exactly-once); otherwise a batch 429 would be recorded as N
                // plain failures with no retry.
                const rateLimited = dispatched.find((r) => r?.error && isRateLimitError(r.error));
                if (rateLimited?.error) throw new Error(rateLimited.error);
                return dispatched;
              },
              {
                baseDelayMs: this.retryBaseDelayMs,
                signal,
                isCancelled: () =>
                  (status.status as RunStatusCode) === RunStatusCode.Cancelled || !!signal?.aborted,
                onRetry: (attempt, delay) => {
                  metricsCollector.record429Retry(moduleId, metricsModel);
                  // The whole batch is re-sent, so each entry in it retried.
                  for (const { index } of batchJobs) {
                    const e = uncachedNonTrivialEntries[index];
                    this.recordRetry(
                      runId,
                      e.decision.entry.id,
                      e.decision.entry.sourceText,
                      e.decision.targetLanguage,
                    );
                  }
                  this.logger.warn('translation:retry', { runId, attempt: attempt + 1, delay });
                },
              },
            );
            metricsCollector.recordLatency(moduleId, metricsModel, Date.now() - batchStartedAt);
          } catch (err) {
            batchError = err;
          }
        }

        if (batchError !== undefined) {
          if (isAbortError(batchError) || signal?.aborted) {
            return;
          }
          // A Freeway batch already reported this from its dispatch hop.
          if (bucketKey === undefined && countsAsProviderFailure(batchError)) {
            this.noteProviderFailure(
              runId,
              status,
              metricsModel ?? moduleId,
              batchError,
              batchJobs.filter(({ index }) => !processedIndices.has(index)).length,
            );
          }
          // A failed dispatch batch only fails its own jobs; other batches in
          // the group proceed and their results are persisted normally.
          // Sanitize before recording/logging — a provider error can echo a raw
          // credential (pattern-strip + live-vault value scrub), same rationale
          // as the batch-uncaught catch below.
          const code = classifyFailure(batchError);
          const message = sanitizeLogObject({ m: toErrorMessage(batchError) }).m;
          this.logger.warn('translation:batch-failed', {
            runId,
            moduleId,
            batchSize: batchJobs.length,
            targetLanguages: Array.from(new Set(batchJobs.map(({ job }) => job.targetLanguage))),
            error: message,
            code,
            ...(batchError instanceof Error ? { errorName: batchError.name } : {}),
          });
          for (const { index } of batchJobs) {
            // A prior call inside this same translate() invocation may already
            // have reported this job via onJobComplete before the batch as a
            // whole ultimately rejected — don't re-fail an entry that already
            // succeeded and was persisted.
            if (processedIndices.has(index)) continue;
            const e = uncachedNonTrivialEntries[index];
            this.logger.warn('translation:failed', {
              runId,
              entryId: e.decision.entry.id,
              targetLanguage: e.decision.targetLanguage,
              moduleId,
              error: message,
              code,
              batchFailure: true,
              context: e.decision.entry.context ?? null,
            });
            this.recordFailure(
              status,
              e.decision.entry.id,
              e.decision.targetLanguage,
              message,
              code,
            );
            settled.add(settleKey(e.decision));
            metricsCollector.recordFailure(moduleId, metricsModel);
            this.emitProgress(runId, status);
            dispatchFailed.add(index);
          }
          // A 401/403 dooms every remaining batch in this run — cancel it. A
          // Freeway batch is the exception: its credential belongs to ONE
          // bucket, which the failover has already disabled, so the run only
          // cancels when that left no usable bucket at all.
          if (batchAuthCancel && (await this.maybeCancelForAuth(runId, moduleId, batchError))) {
            return;
          }
          continue;
        }

        if (freewayBucketKey === undefined) this.recordUsage(status, moduleId, targetResults);

        for (let index = 0; index < batchJobs.length; index++) {
          const batchJob = batchJobs[index];
          if (!batchJob) continue;
          if (!processedIndices.has(batchJob.index)) {
            moduleResults[batchJob.index] = targetResults[index];
          }
        }
      }

      for (let i = 0; i < uncachedNonTrivialEntries.length; i++) {
        if ((status.status as RunStatusCode) === RunStatusCode.Cancelled) break;
        if (dispatchFailed.has(i) || processedIndices.has(i) || deferredIndices.has(i)) continue;
        const authCancelled = await finalizeEntryResult(i);
        if (authCancelled) return;
      }
    } catch (err) {
      // Catch-all for the dispatch pipeline. Without this, an
      // unexpected throw from the batch body outside the dispatch try/catch —
      // persistResult, the injected lqaGate, globalConfigStore.load,
      // fetchGlossariesForBatch, or updateEntry (→ EntryNotFoundError when an
      // entry is deleted mid-run) — would escape uncaught, be swallowed by the
      // JobQueue pump, and leave this batch's decisions uncounted so
      // completed+failed never reaches total: the run stays Running forever and
      // blocks every later run for the project. Fail only THIS call's unsettled
      // decisions (see `settled`) so the finally's finalizeTranslationTerminal
      // can settle the run.
      if (isAbortError(err) || signal?.aborted) {
        return; // finally still finalizes
      }
      const message = sanitizeLogObject({ m: toErrorMessage(err) }).m;
      const stack = err instanceof Error ? err.stack : undefined;
      for (const d of decisions) {
        if (settled.has(settleKey(d))) continue;
        this.recordFailure(status, d.entry.id, d.targetLanguage, message, 'unknown');
        settled.add(settleKey(d));
      }
      this.logger.error('translation:batch-uncaught', {
        runId,
        error: message,
        code: 'unknown',
        ...(stack ? { stack } : {}),
      });
      this.emitProgress(runId, status);
    } finally {
      // Batch settle: one stats write per bucket this batch touched.
      if (overflowSeen.count > 0) {
        this.logger.warn('lqa:overflow', {
          runId,
          strings: overflowSeen.count,
          worstOverflowRatio: overflowSeen.worstRatio,
          languages: [...overflowSeen.languages],
        });
      }
      if (freewayGateOutcomes.size > 0) {
        await this.flushFreewayGateOutcomes(
          freewayGateOutcomes,
          freewayDeps ?? this.freewayOverrides,
        );
      }
      // Parked pairs that came due while this run kept working go back on the
      // queue BEFORE the drain test, so they can't be mistaken for a parked tail.
      await this.redispatchDueParks(projectId, runId).catch((err: unknown) => {
        this.logger.warn('translation:quota-redispatch-failed', {
          runId,
          error: toErrorMessage(err),
        });
      });
      await this.finalizeTranslationTerminal(status, projectId, runId);
    }
  }

  /** Queue a gate-failed string for the end-of-run corrective pass (one record per pair). */
  private queueCorrection(status: RunStatus, record: PendingCorrectionRecord): void {
    this.correctionListDirty.add(status.runId);
    const list = (status.pendingCorrections ??= []);
    const at = list.findIndex(
      (queued) =>
        queued.entryId === record.entryId && queued.targetLanguage === record.targetLanguage,
    );
    if (at >= 0) list[at] = record;
    else list.push(record);
  }

  private correctionHalted(status: RunStatus, signal?: AbortSignal): boolean {
    return signal?.aborted === true || (status.status as RunStatusCode) === RunStatusCode.Cancelled;
  }

  /**
   * Settle one pending correction: it leaves the pending list and counts
   * completed exactly once (the first pass deliberately did not count it).
   */
  private resolveCorrection(
    status: RunStatus,
    record: PendingCorrectionRecord,
    outcome: 'corrected' | 'kept' | 'stale',
    metricsModel: string | null,
    /**
     * The pair's final verdict failed: true for `'kept'` (the first pass stays),
     * the post-correction gate's verdict for `'corrected'`, false for `'stale'`
     * (the text was changed by someone else since).
     */
    needsReview: boolean,
    glossaryId?: string,
  ): void {
    const list = status.pendingCorrections;
    const at =
      list?.findIndex(
        (queued) =>
          queued.entryId === record.entryId && queued.targetLanguage === record.targetLanguage,
      ) ?? -1;
    if (!list || at < 0) return;
    this.correctionListDirty.add(status.runId);
    list.splice(at, 1);
    if (list.length === 0) delete status.pendingCorrections;
    this.countCompleted(status, record.targetLanguage, needsReview);
    metricsCollector.recordSuccess(record.moduleId, metricsModel);
    if (status.correctionPhase) {
      status.correctionPhase.done = Math.min(
        status.correctionPhase.total,
        status.correctionPhase.done + 1,
      );
    }
    this.logger.info('translation:done', {
      runId: status.runId,
      entryId: record.entryId,
      targetLanguage: record.targetLanguage,
      moduleId: record.moduleId,
      lqaRetried: true,
      correction: outcome,
      glossaryId: glossaryId ?? null,
    });
    this.emitProgress(status.runId, status);
  }

  /**
   * Plan the deferred corrective pass once the first pass has drained: rebuild
   * each pending record against the run's CURRENT session and config, group by
   * serving module + language, and queue every chunk as an ordinary task of
   * the run (same queue, pause and cancel semantics as first-pass dispatch).
   * Detached from the caller; never throws. `only` + `attempt` re-plan a chunk
   * whose bucket was rate limited, or whose instance wasn't the right one any
   * more when its turn came.
   */
  private async scheduleCorrections(
    status: RunStatus,
    projectId: string,
    runId: string,
    only?: PendingCorrectionRecord[],
    attempt = 1,
  ): Promise<void> {
    let state = this.correctionRuns.get(runId);
    if (!state) {
      if (
        only ||
        (status.status !== RunStatusCode.Running && status.status !== RunStatusCode.Paused)
      ) {
        return;
      }
      state = { outstanding: 0, countedRetries: new Set() };
      this.correctionRuns.set(runId, state);
      status.correctionPhase = { total: status.pendingCorrections?.length ?? 0, done: 0 };
      this.emitProgress(runId, status);
    } else if (!only) {
      return; // already scheduled; chunk completions finalize the run
    }
    const current = state;
    current.outstanding++; // planning pass
    const records = only ?? [...(status.pendingCorrections ?? [])];
    try {
      await this.planCorrections(status, projectId, runId, current, records, attempt);
    } catch (err) {
      if (!isAbortError(err)) {
        this.logger.warn('translation:lqa-correction-failed', {
          runId,
          error: toErrorMessage(err),
        });
      }
      // Whatever could not be planned keeps its first-pass text — unless this
      // pass was superseded (cancel + retry), whose records are not ours.
      if (this.correctionRuns.get(runId) === current) {
        for (const record of records) this.resolveCorrection(status, record, 'kept', null, true);
      }
    } finally {
      current.outstanding--;
      await this.afterCorrectionWork(status, projectId, runId, current);
    }
  }

  /** Finalize the run once its last correction task (or planning pass) is done. */
  private async afterCorrectionWork(
    status: RunStatus,
    projectId: string,
    runId: string,
    state: CorrectionRunState,
  ): Promise<void> {
    if (this.correctionRuns.get(runId) !== state || state.outstanding > 0) return;
    this.correctionRuns.delete(runId);
    if (this.correctionHalted(status, this.controllers.get(runId)?.signal)) return;
    // Nothing can be left pending without a task: settle strays so the run ends.
    for (const record of [...(status.pendingCorrections ?? [])]) {
      this.resolveCorrection(status, record, 'kept', null, true);
    }
    delete status.correctionPhase;
    await this.finalizeTranslationTerminal(status, projectId, runId);
  }

  private async planCorrections(
    status: RunStatus,
    projectId: string,
    runId: string,
    state: CorrectionRunState,
    records: PendingCorrectionRecord[],
    attempt: number,
  ): Promise<void> {
    const signal = this.controllers.get(runId)?.signal;
    const project = await this.projectStore.loadProject(projectId);
    const global = await this.globalConfigStore.load();
    const allEntries = await this.stringStore.load(projectId);
    const entries = new Map(allEntries.map((entry) => [entry.id, entry]));
    const achievementPairMap = buildAchievementPairMap(allEntries);
    const sessionId = this.runSessions.get(runId) ?? this.queuedSessions.get(runId);
    const projectEntries = project.moduleConfigs as Record<
      string,
      ProjectModuleConfigEntry | undefined
    >;
    const referenceLanguage = status.request?.referenceLanguage;
    // The same few-shot pairs the first pass carried, resolved against the run's request.
    const examplesByLanguage = buildExamplesByLanguage(
      allEntries,
      status.request?.exampleEntryIds,
      new Set(status.request?.entryIds ?? []),
      [...new Set(records.map((record) => record.targetLanguage))],
    );
    const priority = freewayPriorityOf(global);
    const tenant = this.runTenants.get(runId) ?? getCurrentTenant();
    const moduleLog = this.moduleLogSink();
    const glossaryCache = new Map<string, GlossaryGroup>();
    let deps: BucketSourceDeps | undefined;
    const freewayDeps = (): BucketSourceDeps =>
      (deps ??= this.freewayBucketDeps(global, projectEntries, sessionId));

    const buildFreewayModule = (
      moduleId: string,
      modelId: string,
      bucketKey: string,
    ): TranslationModule | undefined => {
      const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntries[moduleId]);
      return this.moduleRegistry.createWithConfig(
        moduleId,
        {
          ...effective.config,
          ...this.rateLimitConfig(global),
          model: modelId,
          ...freewayModuleOverrides(freewayBucketBaseModuleId(bucketKey), modelId),
          log: moduleLog,
        },
        sessionId,
      );
    };

    // Rebuild each record; drop what the user changed (or removed) since the
    // first pass.
    const items: PendingCorrection[] = [];
    for (const record of records) {
      const entry = entries.get(record.entryId);
      const stored = entry?.translations[record.targetLanguage];
      if (
        !entry ||
        !stored ||
        stored.status !== 'translated' ||
        stored.text !== record.writtenText ||
        stored.runId !== runId
      ) {
        this.logger.info('translation:lqa-correction-skipped', {
          runId,
          entryId: record.entryId,
          targetLanguage: record.targetLanguage,
          reason: entry ? 'changed-since-first-pass' : 'entry-removed',
        });
        this.resolveCorrection(status, record, 'stale', null, false);
        continue;
      }
      const glossaryKey = this.glossaryEntryKey(record.targetLanguage, entry);
      let glossary = glossaryCache.get(glossaryKey);
      if (!glossary) {
        const rawTerms = await this.glossaryProvider(projectId, record.targetLanguage, entry);
        const constantTerms = rawTerms.filter((t) => t.constant);
        glossary = {
          constantTerms,
          // Every term: a constant one only reaches the model where the source
          // spells it differently than the glossary (exact spellings are masked).
          referenceTerms: rawTerms,
          glossaryById: new Map(constantTerms.map((t) => [t.id, t])),
        };
        glossaryCache.set(glossaryKey, glossary);
      }
      const { masked, plan } = maskText(entry.sourceText, glossary.constantTerms, {
        runtimePlaceholders: entry.collection === 'client',
      });
      const reference = this.jobReference(entry, record.targetLanguage, referenceLanguage);
      items.push({
        record,
        decision: {
          entry,
          targetLanguage: record.targetLanguage,
          moduleId: record.moduleId,
          ruleId: null,
          ...(record.promptOptions ? { promptOptions: record.promptOptions } : {}),
          ...(record.modelOverride ? { modelOverride: record.modelOverride } : {}),
          ...(record.reasoningEffortOverride
            ? { reasoningEffortOverride: record.reasoningEffortOverride }
            : {}),
          ...(record.freewayTier !== undefined ? { freewayTier: record.freewayTier } : {}),
          ...(record.freewayBucketKey ? { freewayBucketKey: record.freewayBucketKey } : {}),
        },
        masked,
        plan,
        glossaryById: glossary.glossaryById,
        referenceTerms: glossary.referenceTerms,
        ...(reference ? { reference } : {}),
      });
    }
    if (items.length === 0) return;

    // Group by serving module, model, reasoning effort, origin bucket and language.
    const groups = new Map<string, PendingCorrection[]>();
    for (const item of items) {
      const r = item.record;
      const key = `${r.moduleId}|${r.modelOverride ?? ''}|${r.reasoningEffortOverride ?? ''}|${r.freewayBucketKey ?? ''}|${r.targetLanguage}`;
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }

    for (const group of groups.values()) {
      if (this.correctionHalted(status, signal)) return;
      const first = group[0]!;
      const origin = first.record;
      const keepGroup = (reason: string): void => {
        this.logger.warn('translation:lqa-correction-unavailable', {
          runId,
          moduleId: origin.moduleId,
          targetLanguage: origin.targetLanguage,
          strings: group.length,
          reason,
        });
        for (const item of group) this.resolveCorrection(status, item.record, 'kept', null, true);
      };
      const effective = resolveEffectiveModuleConfig(
        origin.moduleId,
        global,
        projectEntries[origin.moduleId],
      );
      const metricsModel =
        origin.modelOverride ??
        (typeof effective.config.model === 'string' ? effective.config.model : null);
      let module: TranslationModule | undefined;
      let servingBucketKey = origin.freewayBucketKey;
      let servingView: BucketView | undefined;
      let override: Partial<RoutingDecision> | undefined;
      let escalated = false;
      const freeway = origin.freewayBucketKey !== undefined;
      if (freeway && origin.freewayBucketKey !== undefined) {
        const bucketDeps = freewayDeps();
        // The hardest string decides the rung, so one escalation serves the group.
        const hardest = group.reduce((best, item) =>
          difficultyBand(toFreewayJob(item.decision)) > difficultyBand(toFreewayJob(best.decision))
            ? item
            : best,
        );
        const candidates = await this.selectFreewayEscalation(
          origin.freewayBucketKey,
          hardest.decision,
          bucketDeps,
          priority,
        );
        for (const candidate of candidates) {
          let built: TranslationModule | undefined;
          try {
            built = buildFreewayModule(candidate.moduleId, candidate.modelId, candidate.bucketKey);
          } catch {
            continue;
          }
          if (!built) continue;
          if (
            typeof built.correctBatch === 'function' ||
            typeof built.retryWithFeedback === 'function'
          ) {
            module = built;
            override = {
              moduleId: candidate.moduleId,
              modelOverride: candidate.modelId,
              freewayTier: candidate.qualityTier,
              freewayBucketKey: candidate.bucketKey,
            };
            servingBucketKey = candidate.bucketKey;
            servingView = candidate.bucket;
            escalated = true;
            break;
          }
          this.logger.info('translation:freeway-escalation-skipped-incapable', {
            bucketKey: candidate.bucketKey,
          });
        }
        if (escalated) {
          this.logger.info('translation:freeway-escalated', {
            runId,
            strings: group.length,
            targetLanguage: origin.targetLanguage,
            from: origin.freewayBucketKey,
            to: servingBucketKey,
          });
          this.recordFreewayDetail(
            runId,
            `${origin.targetLanguage} gate-failed on ${origin.freewayBucketKey} — escalated to ${servingBucketKey}`,
          );
        } else {
          // The first pass can be long over: its instance may have been switched
          // off since, or its key marked as billed.
          const instance = await this.freewayInstanceNow(origin.freewayBucketKey, bucketDeps);
          if ('leftOut' in instance) {
            keepGroup(`freeway-${instance.leftOut}`);
            continue;
          }
          const views = await loadBucketViews(Date.now(), bucketDeps, {
            onlyBucketKey: origin.freewayBucketKey,
          });
          servingView = views.find((view) => view.bucketKey === origin.freewayBucketKey);
          module = buildFreewayModule(
            instance.moduleId,
            origin.modelOverride ?? '',
            origin.freewayBucketKey,
          );
          override = { moduleId: instance.moduleId };
        }
      } else {
        if (!effective.enabled || effective.active === false) {
          keepGroup('module-disabled');
          continue;
        }
        module = this.moduleRegistry.createWithConfig(
          origin.moduleId,
          {
            ...effective.config,
            ...this.rateLimitConfig(global),
            ...(origin.modelOverride ? { model: origin.modelOverride } : {}),
            ...(origin.reasoningEffortOverride
              ? { reasoningEffort: origin.reasoningEffortOverride }
              : {}),
            log: moduleLog,
          },
          sessionId,
        );
      }
      if (
        !module ||
        (typeof module.correctBatch !== 'function' &&
          typeof module.retryWithFeedback !== 'function')
      ) {
        keepGroup('module-cannot-correct');
        continue;
      }

      // Chunks are always capped at the serving module's batch size, whatever
      // size or grouping the first pass used.
      const servingId = override?.moduleId ?? origin.moduleId;
      const { config: servingConfig } =
        servingId === origin.moduleId
          ? effective
          : resolveEffectiveModuleConfig(servingId, global, projectEntries[servingId]);
      const configured = (servingConfig as { maxBatchSize?: unknown }).maxBatchSize;
      const moduleCap = typeof configured === 'number' && configured > 0 ? configured : 20;
      // The module sends a larger chunk in several requests. On Freeway a chunk is
      // one request, because it looks at the instance only before it starts.
      const chunkSize = Math.max(
        1,
        Math.min(
          moduleCap,
          servingView
            ? charCappedBatch(
                servingView,
                group.map((item) => ({ sourceText: item.masked })),
              )
            : moduleCap,
        ),
      );
      const serving = module;
      for (let start = 0; start < group.length; start += chunkSize) {
        const chunk = group.slice(start, start + chunkSize);
        let admission: Admission | undefined;
        if (freeway && servingBucketKey !== undefined && servingView) {
          const key: GovernorKey = {
            tenantId: requireTenant().userId,
            bucketKey: servingBucketKey,
            ...(servingView.poolKey !== undefined ? { poolKey: servingView.poolKey } : {}),
          };
          {
            // An escalation target is a bucket the run plan never seeded, and after a
            // restart neither is the origin bucket: seed so the governor paces both.
            this.governor.seed(
              key,
              {
                rpm: servingView.rpm,
                tpm: servingView.tpm,
                poolRpm: servingView.poolRpm,
                minuteRequests: servingView.remainingMinuteRequests,
                minuteTokens: servingView.remainingMinuteTokens,
                poolMinuteRequests: servingView.poolRemainingMinuteRequests,
                minuteResetAt: servingView.minuteResetAt,
              },
              Date.now(),
            );
          }
          admission = {
            key,
            projectedTokens: projectedRequestTokens(
              servingView,
              chunk.reduce(
                (sum, item) => sum + item.masked.length + item.record.previousText.length,
                0,
              ),
            ),
          };
        }
        const body = this.trackTask(runId, () =>
          this.runCorrectionChunk({
            status,
            projectId,
            runId,
            state,
            chunk,
            module: serving,
            override,
            servingBucketKey,
            servingView,
            escalated,
            admission,
            loadDeps: freeway
              ? async () =>
                  this.freewayBucketDeps(
                    await this.globalConfigStore.load().catch(() => global),
                    await this.projectEntriesNow(projectId, projectEntries),
                    sessionId,
                  )
              : undefined,
            keyOf: this.freewayKeyReader(sessionId),
            sourceLanguage: project.sourceLanguage,
            project,
            achievementPairMap,
            examplesByLanguage,
            metricsModel,
            attempt,
          }),
        );
        state.outstanding++;
        this.queue.add(runId, tenant ? () => runWithTenant(tenant, body) : body, admission);
      }
    }
  }

  /** Cool a correction chunk's rate-limited bucket and fold the 429 into the governor. */
  private async coolCorrectionBucket(
    err: unknown,
    bucketKey: string,
    admission: Admission | undefined,
    deps: BucketSourceDeps,
  ): Promise<void> {
    const now = Date.now();
    const cooldown = rateLimitCooldownMs(err, bucketRateLimits(bucketKey));
    await this.coolFreewayBucket(bucketKey, now, cooldown, deps, 'pool');
    this.observeFreewayRateLimit(err, bucketKey, admission, cooldown, now);
  }

  /** One queued correction chunk: a single `correctBatch` call (or per-string fallback) and its results. */
  private async runCorrectionChunk(args: {
    status: RunStatus;
    projectId: string;
    runId: string;
    state: CorrectionRunState;
    chunk: PendingCorrection[];
    module: TranslationModule;
    override: Partial<RoutingDecision> | undefined;
    servingBucketKey: string | undefined;
    servingView?: BucketView;
    escalated: boolean;
    admission: Admission | undefined;
    /** Set for a Freeway chunk: what counts when its turn comes. */
    loadDeps: (() => Promise<BucketSourceDeps>) | undefined;
    keyOf: FreewayKeyReader;
    sourceLanguage: string;
    project: Project;
    achievementPairMap: Map<string, StringEntry[]>;
    examplesByLanguage: ExamplesByLanguage | undefined;
    metricsModel: string | null;
    attempt: number;
  }): Promise<void> {
    const { status, projectId, runId, state, chunk, module, admission } = args;
    const servingModuleId = args.override?.moduleId;
    const signal = this.controllers.get(runId)?.signal;
    let called = false;
    let permitOpen = admission !== undefined;
    let requeued = false;
    let hasCountedRetries = false;
    /**
     * For strings whose instance may not send any more. They're planned again, but
     * only once, like after a rate limit. After that their first text stays, and
     * the log says why.
     */
    const planAgainOrKeep = (reason: string): void => {
      const left = unresolved();
      if (left.length === 0) return;
      if (args.attempt < 2) {
        requeued = true;
        if (hasCountedRetries) {
          for (const record of left) {
            state.countedRetries.add(detailKey(record.entryId, record.targetLanguage));
          }
        }
        void this.scheduleCorrections(status, projectId, runId, left, args.attempt + 1);
        return;
      }
      this.logger.warn('translation:lqa-correction-unavailable', {
        runId,
        moduleId: left[0]!.moduleId,
        targetLanguage: left[0]!.targetLanguage,
        strings: left.length,
        reason: `freeway-${reason}`,
      });
    };
    const unresolved = (): PendingCorrectionRecord[] =>
      chunk
        .map((item) => item.record)
        .filter((record) =>
          status.pendingCorrections?.some(
            (queued) =>
              queued.entryId === record.entryId && queued.targetLanguage === record.targetLanguage,
          ),
        );
    try {
      if (this.correctionHalted(status, signal) || this.correctionRuns.get(runId) !== state) {
        if (admission) this.governor.refund(admission.key, admission.projectedTokens);
        permitOpen = false;
        return;
      }
      const deps = await args.loadDeps?.();
      if (deps && args.servingBucketKey !== undefined) {
        // This part can have waited minutes for its turn.
        const verdict = await this.freewayVerdict(
          args.servingBucketKey,
          { moduleId: servingModuleId },
          deps,
          args.keyOf,
        );
        if (verdict.kind !== 'send') {
          if (!this.correctionHalted(status, signal)) {
            planAgainOrKeep(verdict.kind === 'left-out' ? verdict.reason : verdict.kind);
          }
          return;
        }
      }
      const decisionFor = (item: PendingCorrection): RoutingDecision =>
        args.override ? { ...item.decision, ...args.override } : item.decision;
      const prepared = chunk.map((item) => {
        const decision = decisionFor(item);
        const { entry, targetLanguage } = decision;
        const achievement = buildAchievementPromptContext(
          entry,
          targetLanguage,
          args.project,
          args.achievementPairMap,
        );
        const feedback = buildLqaRetryFeedback(
          { passed: false, issues: item.record.issues, overflow: false, overflowRatio: 0 },
          targetLanguage,
          achievement,
        );
        const job: TranslationJob = {
          entryId: entry.id,
          sourceText: item.masked,
          sourceLanguage: args.sourceLanguage,
          targetLanguage,
          glossary: item.referenceTerms,
          glossaryId: entry.assignedGlossaryIds?.[0] ?? 'project',
          promptOptions: achievement
            ? { ...effectivePromptOptions(entry, decision.promptOptions), achievement }
            : effectivePromptOptions(entry, decision.promptOptions),
          context: entry.context,
          ...(item.reference ? { reference: item.reference } : {}),
          ...(args.examplesByLanguage?.get(targetLanguage)?.length
            ? { examples: args.examplesByLanguage.get(targetLanguage) }
            : {}),
        };
        if (!state.countedRetries.delete(detailKey(entry.id, targetLanguage))) {
          metricsCollector.recordLqaRetry(item.record.moduleId, args.metricsModel);
          this.recordRetry(runId, entry.id, entry.sourceText, targetLanguage);
          this.logger.info('translation:lqa-retry', {
            runId,
            entryId: entry.id,
            targetLanguage,
            moduleId: decision.moduleId,
            issues: item.record.issues.length,
          });
        }
        return { item, decision, job, feedback };
      });
      hasCountedRetries = true;

      // A Freeway chunk names the bucket actually serving it (an escalation
      // moves it); a directly routed one names the first pass's module and the
      // model it resolved (its override, else the configured one).
      const origin = chunk[0]?.record;
      const servingModel =
        args.servingBucketKey !== undefined
          ? freewayBucketModelId(args.servingBucketKey)
          : (args.metricsModel ?? undefined);
      const tag: ProviderCallTag = {
        moduleId:
          args.servingBucketKey !== undefined
            ? freewayBucketBaseModuleId(args.servingBucketKey)
            : (origin?.moduleId ?? ''),
        ...(servingModel !== undefined ? { model: servingModel } : {}),
        freeway: Boolean(origin?.freewayBucketKey),
      };

      // A per-string call that hits a rate limit or a run-cancelling auth error
      // ends this chunk's per-string calls; the items not yet corrected keep
      // their first-pass text.
      const singleStop: { kind?: 'rate-limit' | 'auth'; err?: unknown; moduleId?: string | null } =
        {};
      // Set by a look and used up by the request that follows it.
      let lookedAt: number | undefined = Date.now();
      // Why this chunk's instance may not send any more, once that is so.
      let stopped: string | undefined;
      const mayStillSend = async (key?: string): Promise<boolean> => {
        if (!args.loadDeps || args.servingBucketKey === undefined) return true;
        if (stopped !== undefined) return false;
        const verdict = await this.freewayVerdict(
          args.servingBucketKey,
          { moduleId: servingModuleId, ...(key !== undefined ? { key } : {}) },
          await args.loadDeps(),
          args.keyOf,
        );
        lookedAt = Date.now();
        if (verdict.kind === 'key-replaced') keyReplaced = true;
        else if (verdict.kind === 'left-out') stopped = verdict.reason;
        else if (verdict.kind === 'other-instance') stopped = verdict.kind;
        return stopped === undefined && !keyReplaced;
      };
      // The key the call that is going on began with, and whether it was replaced.
      let heldKey: string | undefined;
      let keyReplaced = false;
      /**
       * Makes a call again that was held back, or refused, only because the key was
       * replaced: the next call begins with the current one. That is no failure, so
       * nothing is planned again for it.
       */
      const withCurrentKey = async <T>(call: () => Promise<T>): Promise<T | undefined> => {
        for (let round = 0; round < FREEWAY_BATCH_REQUEST_CAP; round++) {
          keyReplaced = false;
          heldKey = args.loadDeps ? args.keyOf(servingModuleId) : undefined;
          let result: T | undefined;
          try {
            result = await call();
          } catch (err) {
            keyReplaced ||=
              isRunCancellingAuthError(err) && isKeyReplaced(heldKey, args.keyOf(servingModuleId));
            if (!keyReplaced) throw err;
          }
          if (!keyReplaced || stopped !== undefined || this.correctionHalted(status, signal)) {
            return result;
          }
        }
        stopped = 'key-replaced';
        return undefined;
      };
      // Strings that had their request of their own, whatever came of it.
      const triedAlone = new Set<number>();
      // Per-string calls already charged to the governor (one request plus
      // their projected tokens each).
      let singleCharged = 0;
      const singleCall = async (
        p: (typeof prepared)[number],
        charge: boolean,
      ): Promise<TranslationResult | undefined> => {
        if (charge && admission && args.servingView) {
          this.governor.forceAcquire(
            admission.key,
            projectedRequestTokens(
              args.servingView,
              p.item.masked.length + p.item.record.previousText.length,
            ),
            Date.now(),
          );
          singleCharged++;
        }
        try {
          const retry = module.retryWithFeedback?.bind(module);
          if (!retry) return undefined;
          return await withCurrentKey(() =>
            this.trackProviderCall(runId, status, tag, () =>
              retry(p.job, p.item.record.previousText, p.feedback, signal),
            ),
          );
        } catch (err) {
          if (isAbortError(err) || signal?.aborted) throw err;
          this.logger.warn('translation:lqa-retry-failed', {
            runId,
            entryId: p.decision.entry.id,
            targetLanguage: p.decision.targetLanguage,
            error: toErrorMessage(err),
          });
          if (isRateLimitError(err)) {
            Object.assign(singleStop, { kind: 'rate-limit', err, moduleId: p.decision.moduleId });
          } else if (isRunCancellingAuthError(err)) {
            Object.assign(singleStop, { kind: 'auth', err, moduleId: p.decision.moduleId });
          }
          return undefined;
        }
      };

      const started = performance.now();
      let providerMs: number | undefined;
      const counted = await runCountingProviderCalls(
        async () => {
          called = true;
          let results: Array<TranslationResult | undefined> = [];
          let thrown: unknown;
          try {
            if (typeof module.correctBatch === 'function') {
              const correctBatch = module.correctBatch.bind(module);
              results =
                (await withCurrentKey(() =>
                  this.trackProviderCall(runId, status, tag, () =>
                    correctBatch(
                      prepared.map((p) => ({
                        job: p.job,
                        previousText: p.item.record.previousText,
                        feedback: p.feedback,
                      })),
                      signal,
                    ),
                  ),
                )) ?? [];
              const decision0 = prepared[0]?.decision;
              if (decision0?.moduleId) {
                this.recordUsage(status, decision0.moduleId, results as TranslationResult[], {
                  freeway: decision0.freewayBucketKey !== undefined,
                });
              }
              // The batch never delivered a correction for an item that came back
              // errored, empty or missing (e.g. a malformed reply): give it its one
              // per-string attempt. Items that came back and failed the gate again
              // are not retried.
              if (typeof module.retryWithFeedback === 'function') {
                results = [...results];
                for (let i = 0; i < prepared.length; i++) {
                  const got = results[i];
                  if (got && !got.error && got.translatedText?.trim()) continue;
                  if (singleStop.kind || this.correctionHalted(status, signal)) break;
                  if (!(await mayStillSend())) break;
                  const p = prepared[i]!;
                  // The batch call used the chunk's admission; each extra call is charged.
                  const single = await singleCall(p, true);
                  if (stopped === undefined) triedAlone.add(i);
                  if (!single) continue;
                  if (p.decision.moduleId) {
                    this.recordUsage(status, p.decision.moduleId, [single], {
                      freeway: p.decision.freewayBucketKey !== undefined,
                    });
                  }
                  results[i] = single;
                }
              }
            } else {
              for (const [i, p] of prepared.entries()) {
                if (singleStop.kind || this.correctionHalted(status, signal)) break;
                // The look at the start of the chunk counts for the first one.
                if (i > 0 && !(await mayStillSend())) break;
                // The first call uses the chunk's admission; each later one is charged.
                const result = await singleCall(p, i > 0);
                if (stopped === undefined) triedAlone.add(i);
                if (result && p.decision.moduleId) {
                  this.recordUsage(status, p.decision.moduleId, [result], {
                    freeway: p.decision.freewayBucketKey !== undefined,
                  });
                }
                results.push(result);
              }
            }
          } catch (err) {
            thrown = err;
          }
          return { results, thrown };
        },
        (_calls, measuredMs) => {
          providerMs = measuredMs;
        },
        {
          // Also for what the provider layer sends again by itself, or only after
          // it waited for its own limits.
          mayCall: async (callsSoFar) => {
            // A look that said no doesn't let the next request through.
            const holds =
              stopped === undefined &&
              lookedAt !== undefined &&
              Date.now() - lookedAt < FREEWAY_LOOK_HOLDS_MS &&
              !isKeyReplaced(heldKey, args.keyOf(servingModuleId));
            if (!holds && !(await mayStillSend(heldKey))) {
              // The slot goes back below if not even the first request went out.
              if (callsSoFar === 0 && stopped !== undefined) called = false;
              return false;
            }
            lookedAt = undefined;
            return true;
          },
        },
      );
      const { results, thrown } = counted.result;
      const translateMs = providerMs ?? performance.now() - started;

      if (called && deps && args.servingBucketKey !== undefined && admission) {
        // The queue admitted one request and per-string calls were charged as
        // they went out; anything beyond that is charged here.
        const uncharged = counted.calls - 1 - singleCharged;
        if (uncharged > 0) {
          this.governor.forceAcquireRequests(admission.key, uncharged, Date.now());
        }
        const first = prepared[0];
        if (first) {
          await this.recordFreewayCall(
            status,
            {
              bucketKey: args.servingBucketKey,
              model:
                args.override?.modelOverride ??
                first.item.record.modelOverride ??
                first.item.record.moduleId,
              requests: Math.max(1, counted.calls),
              translateMs,
              strings: results.filter((r) => r && !r.error && r.translatedText?.trim()).length,
            },
            deps,
          );
          if (args.escalated && first.item.record.freewayBucketKey) {
            this.recordFreewayMove(
              status,
              first.item.record.freewayBucketKey,
              args.servingBucketKey,
              'lqa',
            );
          }
          await this.recordFreewayDispatch(args.servingBucketKey, [], deps, counted.calls);
        }
      }

      if (thrown !== undefined) {
        if (isAbortError(thrown) || signal?.aborted) return;
        // A rate-limited bucket cools and the chunk is planned again once, so
        // it lands on whichever bucket has headroom instead of being dropped.
        if (
          isRateLimitError(thrown) &&
          deps &&
          args.servingBucketKey !== undefined &&
          args.attempt < 2
        ) {
          await this.coolCorrectionBucket(thrown, args.servingBucketKey, admission, deps);
          requeued = true;
          void this.scheduleCorrections(status, projectId, runId, unresolved(), args.attempt + 1);
          return;
        }
        this.logger.warn('translation:lqa-retry-failed', {
          runId,
          targetLanguage: prepared[0]?.decision.targetLanguage,
          error: toErrorMessage(thrown),
        });
      }

      if (singleStop.kind === 'rate-limit' && deps && args.servingBucketKey !== undefined) {
        await this.coolCorrectionBucket(singleStop.err, args.servingBucketKey, admission, deps);
      }
      const authError =
        singleStop.kind === 'auth'
          ? singleStop.err
          : thrown !== undefined && isRunCancellingAuthError(thrown)
            ? thrown
            : undefined;
      if (authError !== undefined) {
        const moduleId = singleStop.moduleId ?? prepared[0]?.decision.moduleId ?? null;
        if (deps && args.servingBucketKey !== undefined) {
          // A Freeway credential is only sidelined, the run goes on without it.
          if (moduleId) await markFreewayCredentialBad(moduleId, deps);
        } else if (await this.maybeCancelForAuth(runId, moduleId, authError)) {
          return;
        }
      }

      for (let i = 0; i < prepared.length; i++) {
        if (this.correctionHalted(status, signal)) return;
        const p = prepared[i]!;
        const got = results[i];
        if (
          stopped !== undefined &&
          !triedAlone.has(i) &&
          !(got && !got.error && got.translatedText?.trim())
        ) {
          continue;
        }
        await this.applyCorrection(
          status,
          projectId,
          runId,
          p.item,
          p.decision,
          got,
          args.metricsModel,
          args.project,
          signal,
        );
      }
      if (stopped !== undefined && !this.correctionHalted(status, signal)) planAgainOrKeep(stopped);
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) {
        this.logger.warn('translation:lqa-correction-failed', {
          runId,
          error: toErrorMessage(err),
        });
      }
    } finally {
      if (!called && permitOpen && admission && !this.correctionHalted(status, signal)) {
        // Planned and admitted, but no call went out: give the permit back.
        this.governor.refund(admission.key, admission.projectedTokens);
      }
      if (
        !requeued &&
        !this.correctionHalted(status, signal) &&
        this.correctionRuns.get(runId) === state
      ) {
        // Anything this chunk did not settle keeps its first-pass text.
        for (const record of unresolved()) {
          this.resolveCorrection(status, record, 'kept', args.metricsModel, true);
        }
      }
      state.outstanding--;
      await this.afterCorrectionWork(status, projectId, runId, state);
    }
  }

  /**
   * Applies one correction result with the same post-processing the first pass
   * gets: an errored/empty/missing result keeps the first-pass text; otherwise
   * the mask is verified, the text unmasked and stored (only while the stored
   * text is still this run's first pass), and the gate re-run (its verdict
   * replaces the first pass's even when it fails again).
   */
  private async applyCorrection(
    status: RunStatus,
    projectId: string,
    runId: string,
    item: PendingCorrection,
    decision: RoutingDecision,
    corrected: TranslationResult | undefined,
    metricsModel: string | null,
    project: Project,
    signal?: AbortSignal,
  ): Promise<void> {
    const { entry, targetLanguage } = decision;
    try {
      if (!corrected || corrected.error || !corrected.translatedText?.trim()) {
        this.resolveCorrection(status, item.record, 'kept', metricsModel, true);
        return;
      }
      const diagnostics = verifyMaskedTranslation(corrected.translatedText, item.plan);
      if (this.correctionHalted(status, signal)) return;
      const maskIssues = maskDiagnosticsToIssues(diagnostics);
      const restored = restoreFinal(
        entry.sourceText,
        corrected.translatedText,
        item.plan,
        item.glossaryById,
        targetLanguage,
      );
      const result: TranslationResult = {
        entryId: entry.id,
        targetLanguage,
        translatedText: restored,
        rawResponse: corrected.rawResponse,
      };
      const isSaved = await this.persistResult(
        projectId,
        entry,
        targetLanguage,
        result,
        decision,
        runId,
        (stored) =>
          stored?.status === 'translated' &&
          stored.text === item.record.writtenText &&
          stored.runId === runId,
      );
      if (!isSaved) {
        this.logger.info('translation:lqa-correction-skipped', {
          runId,
          entryId: entry.id,
          targetLanguage,
          reason: 'changed-since-first-pass',
        });
        this.resolveCorrection(status, item.record, 'stale', metricsModel, false);
        return;
      }
      const correctedVerdict = await this.lqaGate(
        entry,
        result,
        projectId,
        targetLanguage,
        maskIssues,
        project,
      );
      const { replaced } = item.record;
      if (replaced?.text === restored) {
        await this.stringStore.mutateLqaResult(
          projectId,
          entry.id,
          targetLanguage,
          (current) => current && carryIgnored(replaced.lqaResult, current),
        );
      }
      this.resolveCorrection(
        status,
        item.record,
        'corrected',
        metricsModel,
        correctedVerdict?.passed === false,
        corrected.usedGlossaryId,
      );
    } catch (err) {
      if (isAbortError(err)) return;
      this.logger.warn('translation:lqa-retry-failed', {
        runId,
        entryId: entry.id,
        targetLanguage,
        error: toErrorMessage(err),
      });
      this.resolveCorrection(status, item.record, 'kept', metricsModel, true);
    }
  }

  /**
   * Consults the translation memory. TM failures must never fail a job, so
   * errors are logged and treated as a miss.
   */
  private async tmLookupSafe(
    maskedSource: string,
    targetLanguage: string,
    fingerprint: TmFingerprint,
    policy: TmMatchPolicy,
    entry: StringEntry,
  ): Promise<TmLookupResult> {
    // TM off for this project: report a clean miss (no auto-apply, no hints).
    if (policy === 'disabled') return { autoApply: null, hints: [] };
    try {
      return await this.tmStore.lookup({
        maskedSource,
        targetLanguage,
        fingerprint,
        policy,
        overflowLimit: entry.ignoreOverflow ? null : entry.overflowRatio,
      });
    } catch (err) {
      this.logger.warn('translation:tm-lookup-failed', {
        entryId: entry.id,
        targetLanguage,
        error: err instanceof Error ? err.message : `${err}`,
      });
      return { autoApply: null, hints: [] };
    }
  }

  /**
   * The pair's stored text and check result when warnings on it are ignored.
   * Storing another text drops that result, so a run that may come back to the
   * same text has to remember it. Read again instead of taken from `entry`, or
   * a warning somebody brought back since the run started would be ignored again.
   */
  private async storedWithIgnored(
    projectId: string,
    entry: StringEntry,
    targetLanguage: string,
  ): Promise<PendingCorrectionRecord['replaced']> {
    if (ignoredIssues(entry.lqaResults?.[targetLanguage]?.issues).length === 0) return undefined;
    const stored = await this.stringStore.getById(projectId, entry.id);
    const text = stored.translations[targetLanguage]?.text;
    const lqaResult = stored.lqaResults[targetLanguage];
    return text !== undefined && lqaResult ? { text, lqaResult } : undefined;
  }

  /**
   * @returns whether the text was saved. It isn't if somebody else has written or
   * approved one since the run loaded `entry`, or if `mayWrite` doesn't accept the
   * stored one.
   */
  private async persistResult(
    projectId: string,
    entry: StringEntry,
    targetLanguage: string,
    result: TranslationResult,
    decision: RoutingDecision,
    runId?: string,
    mayWrite = (stored: TranslationRecord | undefined): boolean =>
      mayReplace(stored, runId, entry.translations[targetLanguage]),
  ): Promise<boolean> {
    if (decision.moduleId === null) return true;
    const minTier = freewayMinBand(runId ? this.runs.get(runId)?.request : undefined) ?? 1;
    const belowTarget =
      decision.freewayTier !== undefined &&
      decision.freewayTier < Math.max(difficultyBand(toFreewayJob(decision)), minTier);
    // Use setTranslation so the read-merge-write happens atomically inside the
    // write lock. This prevents concurrent jobs for different target languages
    // on the same entry from overwriting each other's translations.
    try {
      await this.stringStore.setTranslation(
        projectId,
        entry.id,
        targetLanguage,
        {
          text: result.translatedText,
          status: 'translated',
          moduleId: decision.moduleId,
          timestamp: Date.now(),
          needsReview: true,
          ...(runId ? { runId } : {}),
          // Stamps the SERVING Freeway bucket's tier and ledger key (Addendum
          // H) — decision.freewayTier/.freewayBucketKey are threaded through
          // the exact same channel as moduleId/modelOverride above, kept in
          // sync on every failover/degrade/escalation re-point, and explicitly
          // cleared by every short-circuit persist path that never reached a
          // bucket at all.
          ...(decision.freewayTier !== undefined ? { freewayTier: decision.freewayTier } : {}),
          ...(belowTarget ? { freewayBelowTarget: true as const } : {}),
          ...(decision.freewayBucketKey !== undefined
            ? { freewayBucketKey: decision.freewayBucketKey }
            : {}),
        },
        {
          // Preserve a human 'reviewed' verdict when this run re-produces the exact
          // same text (re-translate / TM auto-apply). The check runs inside the
          // write lock against the current record, so a mid-run approval survives.
          preserveReviewedIfSameText: true,
          onlyIf: (stored) => {
            const status = runId === undefined ? undefined : this.runs.get(runId)?.status;
            // A cancel has already stored what the run replaced, so nothing may follow.
            if (status === RunStatusCode.Cancelled || !mayWrite(stored)) return false;
            // The last moment before this write replaces it.
            this.capturePreviousValue(runId, entry.id, targetLanguage, stored);
            return true;
          },
        },
      );
    } catch (err) {
      if (err instanceof StaleTranslationError) return false;
      throw err;
    }
    // Every successful translation flows through here (first-pass, trivial, and
    // LQA-retry re-persist), so this is the single place to record the run's
    // translated-entry detail (deduped per entry+language).
    this.recordDetailEntry(runId, entry.id, entry.sourceText, targetLanguage);
    return true;
  }

  /**
   * Fold module-reported usage from a set of results into the run's
   * per-(moduleId, model) aggregation. Modules attach batch-total usage to the
   * first result of each provider call, so summing across all results is the
   * correct (and only) way to aggregate.
   */
  private recordUsage(
    status: RunStatus,
    moduleId: string,
    results: readonly (TranslationResult | undefined)[],
    opts?: { freeway?: boolean },
  ): void {
    // Fold each call's character accounting into the run's detail totals. Done
    // separately from the token aggregation below because char-only usage (e.g.
    // the pseudo module, or any provider that reports no tokens) must still
    // count toward the character detail. recordUsage runs for first-pass AND
    // LQA-retry results, so retries are counted automatically ("incl. retries").
    const acc = this.details.get(status.runId);
    if (acc) {
      for (const result of results) {
        const usage = result?.usage;
        if (!usage) continue;
        acc.chars.inputTotal += usage.promptChars ?? 0;
        acc.chars.inputSource += usage.sourceChars ?? 0;
        acc.chars.outputTotal += usage.responseChars ?? 0;
        acc.chars.outputUsed += usage.outputChars ?? 0;
      }
    }
    // Token/character/reasoning aggregation into usageByModule is shared with
    // the AI-review engines via accumulateUsage.
    accumulateUsage(
      status,
      moduleId,
      results.map((r) => r?.usage),
      opts,
    );
  }

  /** Seed the detail accumulator for a starting run. */
  private initDetails(runId: string): void {
    this.details.set(runId, {
      entryKeys: new Set(),
      entries: [],
      retries: new Map(),
      chars: { inputTotal: 0, inputSource: 0, outputTotal: 0, outputUsed: 0 },
      previousValues: new Map(),
      found: new Map(),
      freewaySplitCaps: new Map(),
      freewayThrottled: new Set(),
      providerFailures: createProviderFailureTracker(),
    });
  }

  /**
   * Seed the in-memory detail accumulator from a run's existing
   * `details-<runId>.json` sidecar so an in-place retry ADDS to — rather than
   * replaces — the entries, retry counts, character totals, and captured
   * previous values already recorded. Falls back to a fresh accumulator when
   * no sidecar exists.
   */
  private async hydrateDetails(projectId: string, runId: string): Promise<void> {
    const existing = await this.runStore.getRunDetails(projectId, runId);
    if (!existing) {
      this.initDetails(runId);
      return;
    }
    const retries = new Map<
      string,
      { entryId: string; sourceText: string; targetLanguage: string; count: number }
    >();
    for (const r of existing.retries) {
      retries.set(detailKey(r.entryId, r.targetLanguage), { ...r });
    }
    const previousValues = new Map<string, RunDetailPreviousValue>();
    for (const pv of existing.previousValues ?? []) {
      previousValues.set(detailKey(pv.entryId, pv.targetLanguage), { ...pv });
    }
    this.details.set(runId, {
      entryKeys: new Set(existing.entries.map((e) => detailKey(e.entryId, e.targetLanguage))),
      entries: [...existing.entries],
      retries,
      chars: { ...existing.chars },
      previousValues,
      found: new Map(),
      freewaySplitCaps: new Map(),
      freewayThrottled: new Set(),
      providerFailures: createProviderFailureTracker(),
      ...(existing.freeway ? { freeway: [...existing.freeway] } : {}),
    });
  }

  /**
   * Record a successfully-translated (entry, target language) for the run's
   * detail sidecar. Deduplicated per pair so an LQA-retry re-persist (which
   * calls {@link persistResult} again) does not double-count.
   */
  private recordDetailEntry(
    runId: string | undefined,
    entryId: string,
    sourceText: string,
    targetLanguage: string,
  ): void {
    if (!runId) return;
    const acc = this.details.get(runId);
    if (!acc) return;
    const key = detailKey(entryId, targetLanguage);
    if (acc.entryKeys.has(key)) return;
    acc.entryKeys.add(key);
    acc.entries.push({ entryId, sourceText, targetLanguage });
  }

  /**
   * Snapshot a (entry, target language)'s translation record as it stood
   * immediately before {@link persistResult} overwrites it, so the run's
   * revert action can restore it. Deduplicated per pair (like {@link
   * recordDetailEntry}): only the FIRST call for a pair within a run's
   * lifetime (across retries too, via {@link hydrateDetails}) captures —
   * later LQA-retry re-persists for the same pair must not clobber the
   * "before this run touched it" snapshot with an in-run intermediate value.
   */
  private capturePreviousValue(
    runId: string | undefined,
    entryId: string,
    targetLanguage: string,
    stored: TranslationRecord | undefined,
  ): void {
    if (!runId) return;
    const acc = this.details.get(runId);
    if (!acc) return;
    const key = detailKey(entryId, targetLanguage);
    if (acc.previousValues.has(key)) return;
    acc.previousValues.set(key, { entryId, targetLanguage, previousValue: stored ?? null });
  }

  /**
   * Bump the retry count for a (entry, target language) in the run's detail
   * sidecar. Covers both 429 backoff retries and the LQA `retryWithFeedback`
   * pass; the source text is the original entry source for display.
   */
  private recordRetry(
    runId: string,
    entryId: string,
    sourceText: string,
    targetLanguage: string,
  ): void {
    const acc = this.details.get(runId);
    if (!acc) return;
    const key = detailKey(entryId, targetLanguage);
    const existing = acc.retries.get(key);
    if (existing) {
      existing.count++;
    } else {
      acc.retries.set(key, { entryId, sourceText, targetLanguage, count: 1 });
    }
  }

  /**
   * Append one "why routed" line to a Freeway run's detail log (resolution,
   * reroute, escalation, or quota deferral). No-op when the run has no
   * accumulator (e.g. after a restart) — the detail log is best-effort
   * explainability, never load-bearing for the run itself.
   */
  private recordFreewayDetail(runId: string, line: string): void {
    const acc = this.details.get(runId);
    if (!acc) return;
    (acc.freeway ??= []).push(line);
  }

  private recordFreewayMove(status: RunStatus, from: string, to: string, reason: string): void {
    const moves = status.freewayStats?.moves;
    if (moves && moves.length < 50) moves.push({ from, to, reason });
  }

  private async recordFreewayCall(
    status: RunStatus,
    call: {
      bucketKey: string;
      model: string;
      requests: number;
      translateMs: number;
      strings: number;
    },
    deps: BucketSourceDeps,
  ): Promise<void> {
    const stats = status.freewayStats;
    if (stats) {
      stats.actualRequests += call.requests;
      const model = (stats.byModel[call.model] ??= { translateMs: 0, strings: 0 });
      model.translateMs += call.translateMs;
      model.strings += call.strings;
      this.emitProgress(status.runId, status);
    }
    try {
      await recordSpeedOutcome(call.bucketKey, Date.now(), call, deps);
    } catch (err) {
      this.logger.warn('translation:freeway-stats-write-failed', {
        bucketKey: call.bucketKey,
        error: toErrorMessage(err),
      });
    }
  }

  /**
   * Flush the run's accumulated detail to its sidecar and drop the in-memory
   * accumulator. Best-effort: a failed write never fails the run. No-op when
   * the run has no accumulator (e.g. after a restart).
   */
  private async persistDetails(projectId: string, runId: string): Promise<void> {
    const acc = this.details.get(runId);
    this.details.delete(runId);
    if (!acc) return;
    const detail: RunDetails = {
      runId,
      entries: acc.entries,
      retries: [...acc.retries.values()],
      chars: acc.chars,
      previousValues: [...acc.previousValues.values()],
      ...(acc.freeway ? { freeway: acc.freeway } : {}),
    };
    await this.runStore.saveRunDetails(projectId, runId, detail).catch((err) => {
      this.logger.warn('translation:details-save-failed', {
        runId,
        error: err instanceof Error ? err.message : `${err}`,
      });
    });
  }

  /**
   * Terminal flip run in `processBatchJob`'s finally (every dispatch group,
   * batch or single): when the run has drained every job (a paused run whose
   * in-flight work finished counts too), mark it Completed, stamp `finishedAt`,
   * tear down its controller/queue marker, finalize cost, flush details, persist,
   * and start the next queued run. No-op if the run already left Running/Paused
   * (e.g. cancelled) or still has jobs outstanding. Centralizing it keeps the
   * exact await ordering identical across every group task.
   */
  // Deliberate mirror of M9/run-engine.ts:finalizeTerminal — apply behavioral fixes to both.
  private async finalizeTranslationTerminal(
    status: RunStatus | undefined,
    projectId: string,
    runId: string,
  ): Promise<void> {
    if (
      !status ||
      (status.status !== RunStatusCode.Running && status.status !== RunStatusCode.Paused)
    ) {
      return;
    }
    // Pairs parked for free quota are neither completed nor failed, so they
    // are what the run is still missing — it has drained once they account for
    // the remainder.
    const waitingPairs = status.waitingForQuota?.pairs.length ?? 0;
    // Gate-failed strings awaiting their corrective attempt are not counted
    // completed yet, but they are not outstanding first-pass work either.
    const pendingCorrections = status.pendingCorrections?.length ?? 0;
    if (status.completed + status.failed + waitingPairs + pendingCorrections < status.total) return;
    if (waitingPairs > 0) {
      // Not done — parked. The run stays the project's active run and resumes
      // (manually or by the quota sweep) with exactly these pairs. A run the
      // USER paused mid-flight is already Paused when its last batch parks:
      // skip the redundant transition but still persist the parked pairs.
      if (status.status !== RunStatusCode.Paused) {
        status.status = RunStatusCode.Paused;
        this.queue.pauseRun(runId);
      }
      this.refreshWaitingResumeAt(status);
      this.logger.info('translation:waiting-for-quota', {
        runId,
        pairs: waitingPairs,
        resumeAt: status.waitingForQuota?.resumeAt ?? null,
      });
      this.emitProgress(runId, status);
      // Flush the detail sidecar BEFORE the status write, exactly like the
      // completed and cancelled paths. A parked run's first pass already
      // produced entries, character totals, previous values (Revert reads
      // those) and its freeway routing lines; the resume re-seeds the
      // accumulator from this sidecar (`hydrateDetails`), so skipping it here
      // would drop all of it — and leave the details endpoint empty while the
      // run waits.
      await this.persistDetails(projectId, runId);
      await this.runStore.updateRun(projectId, status).catch((err: unknown) => {
        this.logger.warn('translation:finalize-store-update-failed', {
          runId,
          error: toErrorMessage(err),
        });
      });
      return;
    }
    // First pass drained with nothing parked: the deferred corrective pass runs
    // as ordinary queued tasks of this run, and its last task finalizes again.
    if (pendingCorrections > 0) {
      void this.trackTask(runId, () => this.scheduleCorrections(status, projectId, runId))().catch(
        (err: unknown) => {
          this.logger.warn('translation:lqa-correction-failed', {
            runId,
            error: toErrorMessage(err),
          });
        },
      );
      return;
    }
    status.status = RunStatusCode.Completed;
    status.finishedAt = Date.now();
    this.controllers.delete(runId);
    this.queue.cancelRun(runId); // clears any paused marker; no tasks remain
    await finalizeUsageCosts(status, this.pricing);
    await this.persistDetails(projectId, runId);
    // The final terminal-state persist is best-effort (a failed write can't
    // un-finalize the in-memory run), but a swallowed failure means the run store
    // never reflects the terminal status — surface it instead of dropping it
    // (mirrors the base BackgroundRunEngine's finalizeTerminal).
    await this.runStore.updateRun(projectId, status).catch((err: unknown) => {
      this.logger.warn('translation:finalize-store-update-failed', {
        runId,
        error: toErrorMessage(err),
      });
    });
    // The run's last natural store write is done; resolve its settled
    // deferred once no detached task is still executing (the finalizing task is
    // still counted here — its own `trackTask` finally resolves it).
    this.maybeResolveSettled(runId);
    this.startNextQueued(projectId);
    // The run just went terminal; drop any long-terminal siblings.
    this.evictTerminalRuns();
  }

  /**
   * Reconcile this project's crash/redeploy-orphaned runs the first
   * time it is touched this process. Best-effort — a transient store failure
   * never blocks the enqueue; it just leaves the sweep marked done (a boot
   * nicety, not a correctness gate). Marked before awaiting so two parallel
   * enqueues for the same project don't both sweep.
   */
  private async sweepOrphanedProjectRuns(projectId: string): Promise<void> {
    if (this.sweptProjects.has(projectId)) return;
    this.sweptProjects.add(projectId);
    try {
      const swept = await sweepOrphanedRuns(this.runStore, projectId);
      if (swept > 0) {
        this.logger.warn('translation:orphaned-runs-swept', { projectId, count: swept });
      }
    } catch (err) {
      this.logger.warn('translation:orphan-sweep-failed', {
        projectId,
        error: err instanceof Error ? err.message : `${err}`,
      });
    }
  }

  /**
   * Bound the in-memory run maps. They are a hot cache over the durable
   * RunStore, so a terminal run can be forgotten once clients have had a
   * grace window to observe its final status (the `/translate/status` poll
   * reads this map; `listRuns` reads the store). Evicts terminal runs
   * finished more than {@link TranslationEngine.TERMINAL_EVICT_GRACE_MS} ago;
   * if the map still exceeds {@link TranslationEngine.MAX_TRACKED_RUNS},
   * evicts the oldest-finished terminal runs as a backstop. NON-terminal
   * (active/queued) runs are never evicted, and an in-flight lookup for an
   * evicted run falls back to the store, so nothing is lost.
   */
  // Deliberate mirror of M9/run-engine.ts:evictTerminalRuns — apply behavioral fixes to both.
  private evictTerminalRuns(): void {
    const now = Date.now();
    const terminal: Array<{ runId: string; finishedAt: number }> = [];
    for (const [runId, status] of this.runs) {
      if (
        status.status !== RunStatusCode.Completed &&
        status.status !== RunStatusCode.Failed &&
        status.status !== RunStatusCode.Cancelled
      ) {
        continue; // active or queued — keep
      }
      const finishedAt = status.finishedAt ?? 0;
      if (now - finishedAt >= TranslationEngine.TERMINAL_EVICT_GRACE_MS) {
        this.forgetRun(runId);
      } else {
        terminal.push({ runId, finishedAt });
      }
    }
    const over = this.runs.size - TranslationEngine.MAX_TRACKED_RUNS;
    if (over > 0) {
      terminal.sort((a, b) => a.finishedAt - b.finishedAt);
      for (let i = 0; i < over && i < terminal.length; i++) {
        this.forgetRun(terminal[i].runId);
      }
    }
  }

  /** Drop every in-memory trace of a (terminal) run across the sidecar maps. */
  // Deliberate mirror of M9/run-engine.ts:forgetRun — apply behavioral fixes to both.
  private forgetRun(runId: string): void {
    this.runs.delete(runId);
    this.details.delete(runId);
    this.correctionRuns.delete(runId);
    this.correctionListDirty.delete(runId);
    this.controllers.delete(runId);
    this.slowdowns.get(runId)?.dispose();
    this.queuedSessions.delete(runId);
    this.runSessions.delete(runId);
    this.runTenants.delete(runId);
    this.lastQuotaResumeAttempt.delete(runId);
    this.freewayTransientParkedPairs.delete(runId);
    this.queuedTenants.delete(runId);
    // Resolve a dangling settled deferred before dropping it so any drain
    // still awaiting this (now-forgotten, terminal) run is never left hanging.
    this.tracker.forget(runId);
  }

  /**
   * Module-config fragment carrying the workspace-wide client-side rate
   * limit, injected into every module created for a translation job.
   */
  private rateLimitConfig(global: GlobalConfig): Record<string, unknown> {
    return rateLimitConfig(global);
  }

  private recordFailure(
    status: RunStatus,
    entryId: string,
    targetLanguage: string,
    message: string,
    code?: FailureCode,
  ): void {
    this.announceLanguageDone(
      status,
      targetLanguage,
      recordRunFailure(
        status,
        { entryId, targetLanguage, ...this.foundFor(status.runId, entryId, targetLanguage) },
        message,
        code,
      ),
    );
  }

  /** What a pair that waits or has failed remembers, see {@link RunEntryLanguagePair.found}. */
  private foundFor(
    runId: string,
    entryId: string,
    targetLanguage: string,
  ): Pick<RunEntryLanguagePair, 'found'> {
    const details = this.details.get(runId);
    if (!details) return {};
    return { found: details.found.get(detailKey(entryId, targetLanguage)) ?? null };
  }

  /**
   * Somebody else has written or approved the text of this pair while the run was
   * working on it. Theirs stays, and the pair leaves the run.
   */
  private keepTextOfOthers(status: RunStatus, { entry, targetLanguage }: RoutingDecision): void {
    // Its text wasn't written because of the cancel, and the numbers stay as they were.
    if (status.status === RunStatusCode.Cancelled) return;
    this.announceLanguageDone(status, targetLanguage, removeRunPair(status, targetLanguage));
    this.logger.info('translation:kept', {
      runId: status.runId,
      targetLanguage,
      entryId: entry.id,
      count: 1,
    });
    this.emitProgress(status.runId, status);
  }

  /** Count one pair completed, announcing its language if that settled it. */
  private countCompleted(status: RunStatus, targetLanguage: string, needsReview: boolean): void {
    this.announceLanguageDone(
      status,
      targetLanguage,
      recordRunCompleted(status, targetLanguage, { needsReview }),
    );
  }

  /**
   * Log `translation:language-done` for a language whose last pair of this
   * attempt just settled. The helpers return progress only on that one bump,
   * so each language is announced once per attempt.
   */
  private announceLanguageDone(
    status: RunStatus,
    targetLanguage: string,
    progress: LanguageProgress | null,
  ): void {
    if (!progress) return;
    this.logger.info('translation:language-done', {
      runId: status.runId,
      targetLanguage,
      total: progress.total,
      completed: progress.completed,
      failed: progress.failed,
      needsReview: progress.needsReview,
    });
  }

  /**
   * Classify a routing decision's controlled (pre-dispatch) failure reason, or
   * return null when the decision is dispatchable. These are the conditions the
   * engine can decide from routing + module config alone — no provider call:
   *
   *  - `no-route`         — the router matched no rule (`moduleId === null`).
   *  - `module-disabled`  — the routed module is disabled / inactive.
   *  - `module-not-found` — the routed module is not registered.
   *
   * The virtual `freeway` target is exempt — see the check below.
   *
   * Returns the resolved metrics model alongside the reason so the caller can
   * attribute the health-metric failure to the same `(moduleId, model)` key the
   * per-job paths used. Deterministic per run: every entry routing the same way
   * fails identically, so {@link partitionControlledFailures} can detect them up
   * front and the engine aggregates their logs instead of repeating one trace
   * per entry.
   */
  private classifyControlledFailure(
    decision: RoutingDecision,
    global: GlobalConfig,
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>,
  ): { reason: ControlledFailureReason; metricsModel: string | null } | null {
    if (decision.moduleId === null) return { reason: 'no-route', metricsModel: null };
    // `freeway` is a virtual target, not a registered module: its dispatchability
    // is decided by live quota at resolution time (which can still produce the
    // 'freeway-no-buckets' controlled failure), never by the module registry.
    if (decision.moduleId === FREEWAY_MODULE_ID) return null;
    const effective = resolveEffectiveModuleConfig(
      decision.moduleId,
      global,
      projectEntries[decision.moduleId],
    );
    const metricsModel =
      decision.modelOverride ??
      (typeof effective.config.model === 'string' ? effective.config.model : null);
    if (!effective.enabled || effective.active === false) {
      return { reason: 'module-disabled', metricsModel };
    }
    if (!this.moduleRegistry.getModule(decision.moduleId)) {
      return { reason: 'module-not-found', metricsModel };
    }
    return null;
  }

  /**
   * Split a run's decisions into dispatchable jobs and controlled pre-dispatch
   * failures (see {@link classifyControlledFailure}), recording EACH failed
   * (entry, targetLanguage) pair in run status so the UI's per-entry error list
   * stays complete. The failures are then logged in aggregate — see
   * {@link logAggregatedControlledFailures}. Only the routable decisions are
   * returned for normal dispatch.
   */
  private partitionControlledFailures(
    status: RunStatus,
    decisions: RoutingDecision[],
    global: GlobalConfig,
    projectEntries: Record<string, ProjectModuleConfigEntry | undefined>,
  ): { routable: RoutingDecision[]; controlled: ControlledFailureGroup[] } {
    const routable: RoutingDecision[] = [];
    // Keyed by `${targetLanguage}\0${reason}` so the aggregated trace is one per
    // (target language, reason); insertion order is preserved for stable logs.
    const groups = new Map<string, ControlledFailureGroup>();
    for (const decision of decisions) {
      const classified = this.classifyControlledFailure(decision, global, projectEntries);
      if (classified === null) {
        routable.push(decision);
        continue;
      }
      const { reason, metricsModel } = classified;
      this.recordFailure(
        status,
        decision.entry.id,
        decision.targetLanguage,
        reason,
        controlledFailureCode(reason),
      );
      // Mirror the per-job paths: a module-attributable failure (disabled /
      // not-found) bumps that module's health metric; `no-route` has no module
      // to attribute, so it records none.
      if (decision.moduleId !== null) {
        metricsCollector.recordFailure(decision.moduleId, metricsModel);
      }
      const key = `${decision.targetLanguage}\0${reason}`;
      const group = groups.get(key);
      if (group) {
        group.count++;
        group.entryIds.push(decision.entry.id);
      } else {
        groups.set(key, {
          reason,
          targetLanguage: decision.targetLanguage,
          moduleId: decision.moduleId,
          count: 1,
          entryIds: [decision.entry.id],
        });
      }
    }
    return { routable, controlled: [...groups.values()] };
  }

  /**
   * Emit ONE `translation:failed` warn per (targetLanguage, reason) group, each
   * carrying the aggregate `count` and a how-to-fix `hint`, then persist + emit
   * progress ONCE for the whole batch — rather than once per entry. The
   * per-entry error records were already pushed by
   * {@link partitionControlledFailures}, so this only collapses the logging.
   */
  private logAggregatedControlledFailures(
    runId: string,
    status: RunStatus,
    controlled: ControlledFailureGroup[],
  ): void {
    if (controlled.length === 0) return;
    for (const group of controlled) {
      this.logger.warn('translation:failed', {
        runId,
        targetLanguage: group.targetLanguage,
        error: group.reason,
        code: controlledFailureCode(group.reason),
        count: group.count,
        // The per-entry ids behind this aggregate, so the UI can rebuild the
        // per-entry recovery list and Retry-all from the (collapsed) log stream.
        entryIds: group.entryIds,
        hint: controlledFailureHint(group.reason, group.targetLanguage),
        ...(group.moduleId !== null ? { moduleId: group.moduleId } : {}),
        aggregated: true,
      });
    }
    this.emitProgress(runId, status);
  }

  /** Count a provider failure towards the run's repeated-failure notices. */
  private noteProviderFailure(
    runId: string,
    status: RunStatus,
    model: string,
    error: unknown,
    occurrences: number,
    routing?: ProviderFailureRouting,
  ): void {
    if (occurrences === 0) return;
    // A cancelled run's accumulator is already gone, and its last batches still
    // have real failures to report.
    const tracker = this.details.get(runId)?.providerFailures ?? createProviderFailureTracker();
    const message = sanitizeLogObject({ m: toErrorMessage(error) }).m;
    recordProviderFailure(status, tracker, { model, message, occurrences, routing });
  }

  /**
   * The run's provider-slowdown tracker, created on first use. Undefined for a
   * run that has already ended, so a late call can never start tracking a
   * finished run. A tracker built under an earlier attempt's cancel signal is
   * replaced, or a retried run would hear nothing.
   */
  private slowdownFor(runId: string, status: RunStatus): RunSlowdownTracker | undefined {
    if (
      status.status === RunStatusCode.Completed ||
      status.status === RunStatusCode.Failed ||
      status.status === RunStatusCode.Cancelled
    ) {
      return undefined;
    }
    const signal = this.controllers.get(runId)?.signal;
    const existing = this.slowdowns.get(runId);
    if (existing && existing.signal === signal) return existing;
    existing?.dispose();
    const tracker: RunSlowdownTracker = new RunSlowdownTracker(status, {
      emit: () => this.emitProgress(runId, status),
      signal,
      // A disposed tracker removes itself, so the next call starts a fresh one.
      onDispose: () => {
        if (this.slowdowns.get(runId) === tracker) this.slowdowns.delete(runId);
      },
    });
    this.slowdowns.set(runId, tracker);
    return tracker;
  }

  /**
   * Runs one provider call so the overloads, rate limits and timeouts it meets
   * land on the run's status, tagged with the provider and model it went to.
   * Entered at the call itself, inside the run's own execution, so the strain
   * scope is always this run's and never one inherited from whatever started it.
   */
  private trackProviderCall<T>(
    runId: string,
    status: RunStatus,
    tag: ProviderCallTag,
    call: () => Promise<T>,
  ): Promise<T> {
    const tagged = () => withProviderCallTag(tag, call);
    const slowdown = this.slowdownFor(runId, status);
    return slowdown ? slowdown.run(tagged) : tagged();
  }

  private emitProgress(runId: string, status: RunStatus): void {
    const pending = status.pendingCorrections?.length ?? 0;
    if (pending > 0 && !this.correctionListDirty.delete(runId)) {
      // Membership did not change: persist the counters with a count in place of
      // the list; the store keeps the list it already holds.
      const { pendingCorrections: _list, ...rest } = status;
      emitRunProgress({ logger: this.logger, runStore: this.runStore }, 'translation', rest, {
        keepPendingCorrections: true,
      });
      return;
    }
    // `runId` always equals `status.runId` at every call site; the shared helper
    // keys off `status.runId`, keeping the `translation:progress` /
    // `translation:store-update-failed` output byte-identical.
    emitRunProgress({ logger: this.logger, runStore: this.runStore }, 'translation', status);
  }

  private glossaryEntryKey(targetLang: string, entry: StringEntry): string {
    return glossaryEntryKey(targetLang, entry);
  }

  private async fetchGlossariesForBatch(
    projectId: string,
    decisions: RoutingDecision[],
  ): Promise<Map<string, GlossaryGroup>> {
    const glossaryCache = new Map<string, GlossaryGroup>();
    for (const d of decisions) {
      const key = this.glossaryEntryKey(d.targetLanguage, d.entry);
      if (!glossaryCache.has(key)) {
        const rawTerms = await this.glossaryProvider(projectId, d.targetLanguage, d.entry);
        const constantTerms = rawTerms.filter((t) => t.constant);
        glossaryCache.set(key, {
          constantTerms,
          // Every term: a constant one only reaches the model where the source
          // spells it differently than the glossary (exact spellings are masked).
          referenceTerms: rawTerms,
          glossaryById: new Map(constantTerms.map((t) => [t.id, t])),
        });
      }
    }
    return glossaryCache;
  }

  private findTrivialMatches(
    decisions: RoutingDecision[],
    sourceLanguage: string,
    glossaryCache: Map<string, GlossaryGroup>,
  ): {
    trivialResults: Array<{ decision: RoutingDecision; matcherId: string; translatedText: string }>;
    remaining: RoutingDecision[];
  } {
    const trivialResults: Array<{
      decision: RoutingDecision;
      matcherId: string;
      translatedText: string;
    }> = [];
    const remaining: RoutingDecision[] = [];

    for (const d of decisions) {
      const glossaryForTarget = glossaryCache.get(this.glossaryEntryKey(d.targetLanguage, d.entry));
      const trivialHit =
        runTrivialMatchers(d.entry.sourceText, sourceLanguage, d.targetLanguage) ??
        matchGlossaryTerm(
          d.entry.sourceText,
          glossaryForTarget?.referenceTerms ?? [],
          d.targetLanguage,
        );

      if (trivialHit !== null) {
        trivialResults.push({
          decision: d,
          matcherId: trivialHit[0],
          translatedText: trivialHit[1],
        });
      } else {
        remaining.push(d);
      }
    }
    return { trivialResults, remaining };
  }

  private async persistTrivialResult(
    projectId: string,
    status: RunStatus,
    d: RoutingDecision,
    matcherId: string,
    trivialText: string,
    project?: Project,
  ): Promise<void> {
    const result: TranslationResult = {
      entryId: d.entry.id,
      targetLanguage: d.targetLanguage,
      translatedText: trivialText,
    };
    // A built-in trivial matcher (empty/numeric/URL) never touches a bucket
    // either, so clear any tier (and bucket key) a Freeway-routed decision
    // was stamped with.
    const persistDecision: RoutingDecision = {
      ...d,
      moduleId: matcherId,
      freewayTier: undefined,
      freewayBucketKey: undefined,
    };
    const isSaved = await this.persistResult(
      projectId,
      d.entry,
      d.targetLanguage,
      result,
      persistDecision,
      status.runId,
    );
    if (!isSaved) {
      this.keepTextOfOthers(status, d);
      return;
    }
    const verdict = await this.lqaGate(d.entry, result, projectId, d.targetLanguage, [], project);
    this.countCompleted(status, d.targetLanguage, verdict?.passed === false);
    this.logger.info('translation:done', {
      runId: status.runId,
      entryId: d.entry.id,
      targetLanguage: d.targetLanguage,
      moduleId: matcherId,
      context: d.entry.context ?? null,
    });
    this.emitProgress(status.runId, status);
  }
}

export const translationEngine = new TranslationEngine({
  // The process-wide engine is the one that must actually auto-resume parked
  // runs; DI-constructed engines (tests) stay timer-free unless they opt in.
  quotaSweepIntervalMs: TranslationEngine.QUOTA_SWEEP_INTERVAL_MS,
  glossaryProvider: async (projectId, targetLanguage, entry?) => {
    const project = await getProjectStore().loadProject(projectId);
    const glossaryIds = entry?.assignedGlossaryIds ?? project.forcedGlossaryIds ?? [];
    return getGlossaryStore().getTermsForLanguage(
      projectId,
      targetLanguage,
      glossaryIds,
      projectTargetLanguages(project),
    );
  },
  lqaGate: async (entry, result, projectId, targetLanguage, extraIssues, project) => {
    if (!projectId || !targetLanguage) return undefined;
    // The pipeline merges the engine's mask diagnostics (extraIssues) itself
    // and computes `passed` as "no blocking issues" per project config. `project`
    // is the caller's already-loaded copy; without it the pipeline loads the
    // whole project again for every gated pair.
    const lqa = await lqaGate.check(entry, result.translatedText, targetLanguage, {
      projectId,
      project,
      extraIssues,
      aggregateOverflow: true,
    });
    // Only this language's verdict is written, and only for the text it is about:
    // somebody may have changed that since it was saved, and a hit from the
    // translation memory is checked before.
    await getStringStore().mutateLqaResult(
      projectId,
      entry.id,
      targetLanguage,
      (current, stored) =>
        stored.translations[targetLanguage]?.text === result.translatedText
          ? carryIgnored(current, lqa)
          : undefined,
    );
    // The persisted result keeps every issue, but warning-severity issues must
    // never feed retryWithFeedback(), so the engine only sees blocking ones
    // when the gate failed.
    return lqa.passed
      ? lqa
      : { ...lqa, issues: lqa.issues.filter((i) => i.severity !== 'warning') };
  },
});
