/**
 * Shared base for the background "run" engines that wrap an LLM pass behind the
 * RunStore run lifecycle (progress / cancel / history / cost) and the M9 JobQueue:
 *
 *  - M25 JudgeEngine        (LLM-as-judge over a completed translation run)
 *  - M26 SourceReviewEngine (LLM review of the source text)
 *  - M28 GlossaryGenEngine  (LLM glossary suggestion)
 *  - M29 CategoryGenEngine  (LLM category suggestion)
 *
 * All four shared, almost line-for-line, the same machinery: the
 * `runs`/`controllers`/detail-buffer maps; `getStatus`; `cancel` (mark Cancelled
 * → abort → drain queue → finalize cost → flush detail → delete buffers →
 * persist); the run-status construction; the terminal flip in a batch's
 * `finally`; and `recordFailure` / `emitProgress`. Subclasses keep only their
 * own scope/selection (`enqueue`), per-batch body, and `saveDetail` hook.
 *
 * Buffer / cancel contract (the once-fixed race, audit server-pipeline-2):
 * detail buffers are SHARED BY REFERENCE with the in-flight batch tasks. Both
 * terminal paths ({@link finalizeTerminal} and {@link cancel}) therefore (a)
 * abort + `queue.cancelRun` and await the cost finalize FIRST, giving any
 * settled-but-mid-loop task the chance to observe `Cancelled` and stop pushing,
 * then (b) flush from the LIVE buffer, and only AFTER the flush delete the
 * buffer from the map. A record pushed before the flush is always persisted; a
 * push after `Cancelled` is a no-op by the subclass's per-item guard.
 */
import { randomUUID } from 'node:crypto';
import {
  type BatchDispatchOptions,
  type BatchGroupingDimension,
  type FailureCode,
  type GlobalConfig,
  type JudgeLogEntry,
  type Project,
  RunStatusCode,
  type RunStatus,
  type StringEntry,
  type TranslationModule,
  type TranslationUsage,
  REQUEST_WITHHELD_MESSAGE,
  batchGroupKey,
  combineAbortSignals,
  groupAndPack,
  resetRateLimiters,
  resolveBatchGrouping,
  runCountingProviderCalls,
  toErrorMessage,
  withProviderCallTag,
} from '@zercade-dev/narn-shared';
import type { RunStore } from '../../storage/types.js';
import { getRunStore } from '../../storage/registry.js';
import { getCurrentTenant } from '../../storage/pg/tenant-context.js';
import { sanitizeLogObject } from '../M16-credential-store.js';
import { DEFAULT_BACKGROUND_BAND } from '../M32/background-select.js';
import {
  bucketHasMinuteWindow,
  bucketRateLimits,
  coolBucket,
  FREEWAY_LOOK_HOLDS_MS,
  freewayBucketBaseModuleId,
  freewayBucketModelId,
  freewayVerdict,
  isKeyReplaced,
  loadBucketViews,
  markFreewayCredentialBad,
  recordDispatch,
  resetBucketFlap,
  type BucketSourceDeps,
  type FreewayVerdict,
} from '../M32/bucket-source.js';
import { FreewayLeftOutError, freewayLeftOutError } from '../M32/left-out.js';
import { projectedRequestTokens } from '../M32/scoring.js';
import { isEligibleIgnoringMinute } from '../M32/selector.js';
import type { JobGroup } from '../M32/types.js';
import {
  abortableSleep,
  isAbortError,
  isAuthError,
  isKeyRejection,
  isRateLimitError,
  isTransientProviderFailure,
  providerRetryHintMs,
  rateLimitCooldownMs,
  withRateLimitRetry,
} from './errors.js';
import type { ModuleRegistry } from '../M6-module-registry.js';
import { freewaySettingsNow, warnFreewaySettingsUnavailable } from './freeway-settings.js';
import { freewayBackgroundDeps, type ModuleLogFn } from './module-selection.js';
import { JobQueue } from './queue.js';
import { awaitAllWithTimeout, SettledTracker } from './run-settled.js';
import { classifyFailure } from './failure-code.js';
import { emitRunProgress, recordRunFailure } from './run-status-helpers.js';
import { RunSlowdownTracker } from './provider-slowdown.js';
import { accumulateUsage, finalizeUsageCosts, type PricingProvider } from './usage-pricing.js';

export interface LoggerLike {
  info(message: string, metadata?: Record<string, unknown>): void;
  warn(message: string, metadata?: Record<string, unknown>): void;
  error(message: string, metadata?: Record<string, unknown>): void;
}

/**
 * Hard ceiling on one background run's total wall-clock time, independent
 * of how many batches remain. Chosen well above a healthy run (a few
 * minutes) but decisively below a review that can otherwise stall for tens
 * of minutes with zero visible progress when a provider's reasoning model
 * burns its entire output budget on every recursive split-and-retry step.
 */
const MAX_RUN_ELAPSED_MS = 10 * 60_000; // 10 minutes

/**
 * The per-item failure recorded when {@link MAX_RUN_ELAPSED_MS} runs out — both
 * for a batch offered to an already-expired run (never dispatched) and for one
 * whose in-flight dispatch the deadline interrupted. One message for both so a
 * run that timed out reads the same way whichever side of the dispatch it was
 * on. "Run", not "review": this base class also backs non-review engines
 * (M30's relink-retranslate among them), where "review" would be a lie.
 */
const RUN_TIMED_OUT_MESSAGE = 'run timed out — exceeded maximum run duration';

/**
 * Sanitizes LLM-produced free text before it is persisted (inside an LQA issue,
 * a verdict record, or an entry's source-review). Always collapses control
 * characters and runs of whitespace to single spaces and trims. When `maxLen` is
 * given the result is also capped to that length; when it is omitted the cleaned
 * text is returned in full (no truncation). Shared by the AI-review engines
 * (M25/M26), which keep the cleanup but render the full AI explanation in the UI
 * rather than a sentence cut off mid-way.
 */
export function sanitizeLLMText(text: string, maxLen?: number): string {
  const cleaned = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return maxLen === undefined ? cleaned : cleaned.slice(0, maxLen);
}

/**
 * What {@link BackgroundRunEngine.enqueueBatched} hands the subclass's `dispatch`
 * callback to wire each packed batch onto the queue. `records` is the live detail
 * buffer (shared by reference with the queued tasks); `dispatchOptions` tells the
 * provider not to re-chunk a pre-grouped batch.
 */
export interface BatchDispatchContext<TItem, TRecord> {
  runId: string;
  projectId: string;
  /** The project as it was loaded for this run. */
  project: Project;
  module: TranslationModule;
  moduleId: string;
  entriesById: Map<string, StringEntry>;
  records: TRecord[];
  batches: TItem[][];
  dispatchOptions: BatchDispatchOptions | undefined;
}

/**
 * The engine-specific bits {@link BackgroundRunEngine.enqueueBatched} needs to run
 * the shared enqueue orchestration. `TItem` must carry an `entryId` so the shared
 * related-entry grouping can key it via `entriesById`.
 */
export interface EnqueueBatchedOptions<TItem extends { entryId: string }, TRecord> {
  projectId: string;
  /** Loads the project + global config (subclass owns the stores). */
  loadContext: () => Promise<{ project: Project; global: GlobalConfig }>;
  /**
   * Selects the capable module/model; module logs are teed to `logSink`. May be
   * async: resolving a free-tier target reads the quota ledger.
   */
  selectModule: (
    project: Project,
    global: GlobalConfig,
    logSink: ModuleLogFn | undefined,
  ) =>
    | { module: TranslationModule; moduleId: string }
    | Promise<{ module: TranslationModule; moduleId: string }>;
  /** Loads + scope-filters entries and builds the per-batch items + `entriesById`. */
  buildItems: (
    project: Project,
    global: GlobalConfig,
    module: TranslationModule,
    moduleId: string,
  ) => Promise<{ items: TItem[]; entriesById: Map<string, StringEntry> }>;
  /** Extra run-status fields (`kind` + the engine's summary object). */
  summary: Partial<RunStatus> & Pick<RunStatus, 'kind'>;
  /**
   * Max items per provider batch — either a flat number, or a resolver called
   * once with the built items. The resolver exists so a Freeway-routed run can
   * size its batches to the bucket it landed on (which is known only after
   * `selectModule`) while every other caller keeps passing its constant.
   */
  batchSize: number | ((items: TItem[]) => number);
  /**
   * Reports — after `batchSize` has run — whether those batches were sized to
   * one specific model's own limits (Freeway bucket sizing) rather than to a
   * flat constant. Consulted ONLY when building `dispatchOptions`, never when
   * packing: "how should these items be grouped" and "may the provider re-chunk
   * the result" are different questions.
   *
   * A bucket-sized batch has to reach the provider whole. The provider layer
   * otherwise re-chunks it at its own review cap, so a batch the run planned as
   * one call becomes several — spending free-tier requests the plan never
   * budgeted, and under-counting them in the quota ledger, which debits once per
   * engine batch. Mirrors the translate path's per-group `ignoreSizeLimit` for
   * Freeway batches in M9-translation-engine.ts.
   *
   * Deliberately optional and deliberately not forced for every review run:
   * `ignoreSizeLimit` unconditionally would silently disable a module's own
   * configured `maxBatchSize`. Only a run that actually bucket-sized its batches
   * may set it.
   */
  batchesPreSized?: () => boolean;
  /** Per-run related-entry grouping override; absent ⇒ project/workspace. */
  batchGroupingOverride?: BatchGroupingDimension;
  /** Per-run ignore-batch-size-limit override; absent ⇒ project/workspace. */
  ignoreBatchSizeLimitOverride?: boolean;
  /**
   * Per-run custom batch-size override (entries per provider call). `0` means
   * unlimited: every item is sent as one batch. A positive value caps `batches`
   * regardless of `batchSize`. When present, forces related-entry footprint
   * grouping off for this run (mutually exclusive with `batchGroupingOverride`
   * on the wire — the dialog sends one or the other).
   */
  customBatchSizeOverride?: number;
  /** Wires each packed batch onto the queue (owns any per-run side-channel). */
  dispatch: (ctx: BatchDispatchContext<TItem, TRecord>) => void;
}

/**
 * Longest a Freeway-bound background batch will wait for a bucket to become
 * spendable again before failing. Just over one minute window, so a genuine
 * minute wait always fits and anything longer is by definition not minute
 * starvation — which keeps this a short pause, never a stand-in for the
 * park/resume the background path deliberately does not have.
 */
export const FREEWAY_MINUTE_WAIT_CAP_MS = 90_000;

/**
 * Added to a computed wait so the window has certainly rolled over on the
 * other side of it: `minuteResetAt` is this process's idea of the boundary,
 * and the provider's own clock is not synchronised with it.
 */
const FREEWAY_MINUTE_WAIT_MARGIN_MS = 1_000;

/**
 * How long a Freeway bucket that answered with a passing overload (a 503, "high
 * demand", "overloaded") is set aside, so the batch's re-selection looks past
 * it. The same first rung the translate engine cools a passing fault for: long
 * enough not to hammer a model that just said it is busy, short enough that a
 * one-off blip never sidelines it for longer than a minute. Repeat strikes
 * climb the bucket source's transient ladder on their own.
 */
export const FREEWAY_OVERLOAD_COOLDOWN_MS = 60_000;

/**
 * The waits before each in-place re-send of a Freeway batch that hit a passing
 * overload and had no sibling bucket to move to. Its length is the bound: once
 * these are spent, the overloaded items fail as they always did.
 */
export const FREEWAY_OVERLOAD_RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000];

/** Longest a provider's own "retry in Ns" may stretch one of those waits. */
const FREEWAY_OVERLOAD_RETRY_MAX_DELAY_MS = 30_000;

/**
 * Whether a Freeway dispatch failure (a thrown error or a per-item `error`
 * string) is a passing provider fault worth moving or re-sending for. That is
 * wider than a busy model's 503 / "high demand" / "overloaded": it is every
 * passing fault {@link isTransientProviderFailure} recognises, so a 500/502/
 * 504, a gateway error, "provider returned error", and network faults such as
 * "fetch failed" or ECONNRESET take the same path. Rate limits and auth
 * failures are claimed first, as that classifier's precedence contract
 * requires; a retired model and a timeout are not passing faults there.
 */
export function isFreewayPassingFault(err: unknown): boolean {
  return !isRateLimitError(err) && !isAuthError(err) && isTransientProviderFailure(err);
}

/**
 * How often a batch may begin again because something changed about the key or
 * the switches of its provider, or because that couldn't be read. Neither
 * somebody who keeps changing them nor a broken database can hold the batch in
 * here.
 */
const FREEWAY_RULE_CHANGES_CAP = 10;

const FREEWAY_NOT_CHECKED_MESSAGE =
  "Freeway couldn't check which key it may use, so it sent nothing.";

/** Why a batch has to go on elsewhere, if the rule doesn't let its instance send. */
function moveReasonOf(
  verdict: FreewayVerdict,
): 'provider-disabled' | 'instance-changed' | undefined {
  if (verdict.kind === 'left-out') return 'provider-disabled';
  return verdict.kind === 'other-instance' ? 'instance-changed' : undefined;
}

/** Matching key of a run item or result: its entry and, when it has one, its language. */
function itemKey(key: { entryId: string; targetLanguage?: string }): string {
  return `${key.entryId}\0${key.targetLanguage ?? ''}`;
}

/**
 * The `(entryId, targetLanguage?)` a result answers, read from the fields every
 * background engine's result type carries. `undefined` when the result has no
 * string `entryId`, which leaves it out of any per-item retry.
 */
function defaultResultKey(
  result: unknown,
): { entryId: string; targetLanguage?: string } | undefined {
  if (typeof result !== 'object' || result === null) return undefined;
  const r = result as { entryId?: unknown; targetLanguage?: unknown };
  if (typeof r.entryId !== 'string') return undefined;
  return typeof r.targetLanguage === 'string'
    ? { entryId: r.entryId, targetLanguage: r.targetLanguage }
    : { entryId: r.entryId };
}

/** The per-item `error` string a result carries, if any. */
function defaultResultError(result: unknown): string | undefined {
  if (typeof result !== 'object' || result === null) return undefined;
  const error = (result as { error?: unknown }).error;
  return typeof error === 'string' && error !== '' ? error : undefined;
}

/**
 * The free-tier bucket a background run spends against, plus the bucket-source
 * context to reach it with.
 *
 * `deps` is REQUIRED, and that is load-bearing rather than tidy: it must be the
 * session-scoped object the run's resolution built (`moduleStatus` included),
 * because `loadBucketViews` with no `moduleStatus` falls back to
 * `defaultModuleStatus`, reports every module disabled, and hands back an EMPTY
 * bucket list without erroring. A binding that defaulted its deps therefore
 * would not fail — it would silently see no buckets, which is exactly how the
 * minute gate shipped inert once already.
 */
export interface FreewayBatchBinding {
  bucketKey: string;
  /** The instance the batch goes through. */
  moduleId: string;
  deps: BucketSourceDeps;
  /** Keys, switches and marks as they are now, while `deps` are from the last look. */
  freshDeps: () => Promise<BucketSourceDeps>;
  /** Keeps what the provider said when it refused the key, for the batches after this one. */
  noteRefusal: (message: string) => void;
  /** Why the instance can't send any more, going by the switches of the last look. */
  leftOutError: (deps: BucketSourceDeps) => Promise<FreewayLeftOutError>;
}

/**
 * The engine-specific bits {@link BackgroundRunEngine.runBatchWithUsage} needs to
 * run the shared per-batch envelope. `TResult` carries the per-item `usage`.
 */
export interface RunBatchOptions<TItem, TResult> {
  runId: string;
  moduleId: string;
  batch: TItem[];
  dispatchOptions: BatchDispatchOptions | undefined;
  /**
   * Invokes the provider for `items` (judge / reviewSource / translate).
   * `items` is the whole batch, except on a Freeway re-send after a passing
   * overload, when it is only the items whose results came back overloaded.
   * An engine that ignores it re-sends the whole batch; only the results for
   * the items being retried are kept from that call.
   */
  call: (signal: AbortSignal | undefined, items: TItem[]) => Promise<TResult[]>;
  /** The (entryId, targetLanguage?) key recorded when the whole batch fails. */
  failureKey: (item: TItem) => { entryId: string; targetLanguage?: string };
  /** The per-result usage to fold (e.g. `(r) => r.usage`). */
  usageOf: (result: TResult) => TranslationUsage | undefined;
  /**
   * The (entryId, targetLanguage?) a result answers, matched against
   * {@link failureKey} to find which item an overloaded result belongs to on a
   * Freeway batch. Defaults to the result's own `entryId`/`targetLanguage`.
   */
  resultKey?: (result: TResult) => { entryId: string; targetLanguage?: string } | undefined;
  /** The per-item error a result carries. Defaults to the result's own `error`. */
  resultError?: (result: TResult) => string | undefined;
  /**
   * Set when the run is bound to a free-tier bucket: every provider call this
   * batch makes is debited against that bucket's quota ledger.
   */
  freeway?: FreewayBatchBinding;
  /**
   * Characters this batch will send, for the minute-token projection at
   * dispatch. Supplied by the engine because this class is generic over
   * `TItem` and cannot measure one. Use the SAME payload proxy the batch sizer
   * uses (`M32/review-batch.ts`), or the projection and the sizing disagree
   * about what the batch costs and the gate is wrong in a way nothing
   * surfaces. An engine that supplies nothing keeps today's behaviour exactly:
   * no projection, no pause, dispatch as it always has.
   *
   * A function is measured against the items actually being sent, so a
   * Freeway re-send of only the overloaded items is gated at its own size
   * rather than the whole batch's.
   */
  batchChars?: number | ((items: TItem[]) => number);
  /**
   * Re-selects a free-tier bucket for this batch. Called at most ONCE per
   * batch when its bucket can no longer serve it (a rate limit outlived the
   * retries, or the minute gate declined it), once more after a rejected key,
   * and whenever the bucket's instance may not send any more: the engine
   * re-selects, rebuilds its module and swaps the reference
   * {@link RunBatchOptions.call} dispatches through, then returns the NEW
   * binding. `undefined` means nothing is eligible — the batch then fails
   * exactly as it did before the hop existed.
   */
  freewayReroute?: () => Promise<FreewayBatchBinding | undefined>;
  /** Handles one result against the live `status` (persist + push, or recordFailure). */
  onResult: (result: TResult, status: RunStatus) => Promise<void>;
  /** Post-terminal hook forwarded to {@link finalizeTerminal} (e.g. M25 stamp). */
  onComplete?: (status: RunStatus) => Promise<void>;
  /**
   * Fires once THIS batch's dispatch has settled — success, abort, whole-batch
   * failure, a per-result cancel, or the run having already been cancelled
   * before this batch even started — always inside the settled-drain bracket
   * ({@link BackgroundRunEngine.taskStarted}/{@link BackgroundRunEngine.taskEnded})
   * and always BEFORE {@link finalizeTerminal} runs, so it is reachable even if
   * `finalizeTerminal` (or a caller's own `onComplete`) were to throw, and even
   * on the run-already-cancelled path that never reaches `finalizeTerminal` at
   * all. (Every step `finalizeTerminal` currently takes already guards its own
   * failures — `finalizeUsageCosts`/`flushDetail`/`updateRun` all swallow
   * internally — so this is a placement invariant for whatever a future
   * `onComplete` or terminal step turns out NOT to guard, not a fix for a
   * concrete throw that exists today.) Distinct from {@link onComplete}, which
   * BackgroundRunEngine only ever invokes once per RUN (the last batch to go
   * terminal) — a per-batch write (e.g. M25's judge-verdict stats fold) needs
   * THIS hook, not that one, or every batch but the last silently loses its
   * write. No `status` argument: a run-already-cancelled batch may have none
   * to offer, and no current user needs one.
   */
  onBatchSettled?: () => Promise<void>;
}

/**
 * `TRecord` is the per-item detail record the run buffers and persists to its
 * sidecar via {@link BackgroundRunEngine.saveDetail}.
 */
export abstract class BackgroundRunEngine<TRecord> {
  /**
   * Grace window before a terminal run is evicted from the in-memory maps — long
   * enough that any client polling {@link getStatus} sees the final status first;
   * afterwards the durable RunStore serves it.
   */
  private static readonly TERMINAL_EVICT_GRACE_MS = 5 * 60_000;
  /** Hard cap on tracked runs; the oldest-finished terminal runs are evicted past it. */
  private static readonly MAX_TRACKED_RUNS = 500;
  protected readonly queue: JobQueue;
  protected readonly runs = new Map<string, RunStatus>();
  protected readonly controllers = new Map<string, AbortController>();
  // Per-run detail buffers, registered in startRun so cancel() can flush whatever
  // accumulated before the interrupt (the completion path flushes the same
  // buffers). Cleared in both terminal paths. See the contract note above.
  protected readonly detailBuffers = new Map<string, TRecord[]>();
  // Per-run verbose log buffers (used by the AI-review engines M25/M26 when a run
  // is verbose). Registered in enqueue via registerLogs, flushed alongside the
  // detail sidecar, and cleared in both terminal paths. Empty for engines that
  // don't capture a log (their deletes here are harmless no-ops).
  protected readonly logBuffers = new Map<string, JudgeLogEntry[]>();
  // Per-run "settled" deferreds + in-flight detached-task counts. A
  // settled deferred (registered in startRun, resolved once the run is terminal
  // AND no detached task is still running) lets cloud account deletion await a
  // run's REAL completion — past every late store write in a task's `finally` —
  // before teardownTenant removes project_members. New surface only: the hot
  // dispatch/translate path is unchanged; these are populated/resolved at
  // existing lifecycle points (startRun / runBatchWithUsage / finalizeTerminal /
  // cancel). See {@link cancelAllForProject}.
  private readonly tracker = new SettledTracker();
  // Per-run provider-slowdown trackers, created on a run's first provider call
  // (see {@link slowdownFor}) and dropped when the tracker disposes itself.
  private readonly slowdowns = new Map<string, RunSlowdownTracker>();
  // Resolve the run store lazily so a later setRunStore() (e.g. per-test
  // injection) is honored even by these module-level engine singletons, which
  // capture their deps at import time. An eager `this.runStore = opts.runStore`
  // (with a `?? getRunStore()` constructor default) would bind the store at
  // construction and defeat the test seam, so the optional injected store is
  // stashed and the getter falls back to the live registry at call-time.
  private readonly _runStore?: RunStore;
  protected get runStore(): RunStore {
    return this._runStore ?? getRunStore();
  }
  protected readonly logger: LoggerLike;
  protected readonly pricing: PricingProvider | undefined;

  /** Log-key prefix for this engine, e.g. `judge` → `judge:progress`. */
  protected abstract readonly logPrefix: string;

  constructor(opts: {
    concurrency: number;
    /** Optional injected run store (tests); absent ⇒ the lazy `getRunStore()`. */
    runStore?: RunStore;
    logger: LoggerLike;
    /** Optional; every current subclass (M9, M25, M26, M28, M29) supplies one. */
    pricing?: PricingProvider;
  }) {
    this.queue = new JobQueue(opts.concurrency);
    this._runStore = opts.runStore;
    this.logger = opts.logger;
    this.pricing = opts.pricing;
  }

  /**
   * In-memory run status only (these engines keep run state in process and lose
   * it on restart — deliberate, single-user semantics). A run left `running` in
   * the run store after a restart is therefore invisible here; persistent status
   * polling must go through the RunStore, which is the source of truth (the
   * cancel route already does this via `runStore.forceCancel`). Kept
   * synchronous so route/test callers compile unchanged.
   */
  getStatus(runId: string): RunStatus | undefined {
    return this.runs.get(runId);
  }

  // Deliberate mirror of M9-translation-engine.ts:cancel — apply behavioral fixes to both.
  async cancel(runId: string): Promise<void> {
    const status = this.runs.get(runId);
    if (!status || status.status !== RunStatusCode.Running) return;
    status.status = RunStatusCode.Cancelled;
    status.finishedAt = Date.now();
    this.controllers.get(runId)?.abort();
    this.controllers.delete(runId);
    this.queue.cancelRun(runId);
    if (this.pricing) await finalizeUsageCosts(status, this.pricing);
    // Persist whatever detail accumulated before the cancel so the partial run's
    // per-item findings stay inspectable, rather than discarding the work the
    // pass already did. Flush from the live buffer, then drop it.
    await this.flushDetail(status.projectId, runId);
    this.detailBuffers.delete(runId);
    this.clearExtraBuffers(runId);
    await this.runStore.updateRun(status.projectId, status);
    // cancel() only SIGNALS; a detached task may still be mid-flight and
    // will resolve the deferred when it finishes. Resolve here too for the case
    // where no task was in flight (nothing left to write).
    this.maybeResolveSettled(runId);
  }

  /**
   * Drain surface. Increment the in-flight detached-task count for a run
   * (called at the top of {@link runBatchWithUsage}); the matching
   * {@link taskEnded} runs in its `finally`.
   */
  private taskStarted(runId: string): void {
    this.tracker.taskStarted(runId);
  }

  /** Decrement the in-flight task count; resolve the settled deferred if drained. */
  private taskEnded(runId: string): void {
    this.tracker.taskEnded(runId);
    this.maybeResolveSettled(runId);
  }

  /**
   * Idempotently arm a run's settled deferred (create it only if absent).
   * Called by {@link startRun} before any task is queued AND by {@link trackTask},
   * so a run whose detached task never went through `startRun` (M29 category-gen,
   * which uses {@link createRunStatus} directly) still gets a real deferred that
   * resolves on task end rather than one that never exists.
   */
  private armSettled(runId: string): void {
    this.tracker.arm(runId);
  }

  /**
   * Bracket a bespoke detached task (M28 glossary-gen, M29 category-gen)
   * with the same settled-deferred drain accounting {@link runBatchWithUsage} uses
   * for the queue-backed engines: idempotently arm the deferred, count the task in,
   * and count it out in `finally` (which resolves the deferred once the run is
   * terminal and no task is still executing — i.e. AFTER the task's own `finally`
   * store write). Used ONLY by M28/M29; the `runBatchWithUsage` engines
   * (M9/M25/M26/M30) keep their own taskStarted/taskEnded bracket and must NOT
   * route through here, or a task would be double-counted.
   */
  protected async trackTask(runId: string, body: () => Promise<void>): Promise<void> {
    this.armSettled(runId);
    this.taskStarted(runId);
    try {
      const slowdown = this.slowdownFor(runId);
      await (slowdown ? slowdown.run(body) : body());
    } finally {
      this.taskEnded(runId);
    }
  }

  /**
   * The run's provider-slowdown tracker, created on first use. Provider work
   * entered through it reports overloads, rate limits and timeouts onto the
   * run's status. Undefined for a run this engine no longer holds or that has
   * already ended, so a late call can never start tracking a finished run.
   */
  protected slowdownFor(runId: string): RunSlowdownTracker | undefined {
    const status = this.runs.get(runId);
    if (
      !status ||
      status.status === RunStatusCode.Completed ||
      status.status === RunStatusCode.Failed ||
      status.status === RunStatusCode.Cancelled
    ) {
      return undefined;
    }
    const existing = this.slowdowns.get(runId);
    if (existing) return existing;
    const tracker: RunSlowdownTracker = new RunSlowdownTracker(status, {
      emit: () => this.emitProgress(status),
      signal: this.controllers.get(runId)?.signal,
      // A disposed tracker removes itself, so the next call starts a fresh one.
      onDispose: () => {
        if (this.slowdowns.get(runId) === tracker) this.slowdowns.delete(runId);
      },
    });
    this.slowdowns.set(runId, tracker);
    return tracker;
  }

  /**
   * Resolve a run's settled deferred once it is TERMINAL (no longer Running/
   * Paused) AND no detached task is still executing — the invariant that no
   * further store write will occur for the run. Idempotent (the deferred guards
   * double-resolve); a no-op while the run is still active or a task is in flight.
   */
  private maybeResolveSettled(runId: string): void {
    const status = this.runs.get(runId);
    // The status predicate stays in the engine (base: Running/Paused are the
    // non-terminal statuses); the tracker owns only the drained-and-terminal
    // resolve mechanics.
    const nonTerminal =
      status?.status === RunStatusCode.Running || status?.status === RunStatusCode.Paused;
    this.tracker.maybeResolve(runId, nonTerminal);
  }

  /**
   * Cancel every non-terminal run this engine holds for `projectId` (with
   * `startedBy`, only that person's) and await their REAL settlement (each run's
   * detached tasks finishing their `finally`), bounded by `timeoutMs`. Used by
   * cloud account deletion so no run
   * store write lands after `teardownTenant` removes `project_members`. Never
   * throws: on timeout it returns `timedOut: true` and leaves the straggler to
   * teardown's convergence-loop backstop.
   */
  async cancelAllForProject(
    projectId: string,
    opts?: { timeoutMs?: number; startedBy?: string },
  ): Promise<{ cancelled: string[]; timedOut: boolean }> {
    // Base engines have no per-project queue: a run is only ever Running here.
    const targets: string[] = [];
    for (const [runId, status] of this.runs) {
      if (status.projectId !== projectId || status.status !== RunStatusCode.Running) continue;
      if (opts?.startedBy !== undefined && status.createdBy !== opts.startedBy) continue;
      targets.push(runId);
    }
    // Capture the settled promises BEFORE cancelling (cancel may resolve+drop a
    // deferred synchronously when nothing is in flight).
    const promises = this.tracker.capturePromises(targets);
    for (const runId of targets) {
      await this.cancel(runId).catch(() => {});
    }
    const timedOut = await awaitAllWithTimeout(promises, opts?.timeoutMs);
    return { cancelled: targets, timedOut };
  }

  /**
   * Bound the in-memory run maps (mirrors M9-translation-engine.ts's own copy).
   * They are a hot cache over the durable RunStore, so a terminal run can be
   * forgotten once clients have had a grace window to observe its final status
   * ({@link getStatus} reads this map; the runs HTTP routes read the store
   * instead). Evicts terminal runs finished more than {@link
   * BackgroundRunEngine.TERMINAL_EVICT_GRACE_MS} ago; if the map still exceeds
   * {@link BackgroundRunEngine.MAX_TRACKED_RUNS}, evicts the oldest-finished
   * terminal runs as a backstop. NON-terminal (active/queued) runs are never
   * evicted, and an in-flight lookup for an evicted run falls back to the
   * store, so nothing is lost.
   */
  // Deliberate mirror of M9-translation-engine.ts:evictTerminalRuns — apply behavioral fixes to both.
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
      if (now - finishedAt >= BackgroundRunEngine.TERMINAL_EVICT_GRACE_MS) {
        this.forgetRun(runId);
      } else {
        terminal.push({ runId, finishedAt });
      }
    }
    const over = this.runs.size - BackgroundRunEngine.MAX_TRACKED_RUNS;
    if (over > 0) {
      terminal.sort((a, b) => a.finishedAt - b.finishedAt);
      for (let i = 0; i < over && i < terminal.length; i++) {
        this.forgetRun(terminal[i].runId);
      }
    }
  }

  /** Drop every in-memory trace of a (terminal) run across the sidecar maps. */
  // Deliberate mirror of M9-translation-engine.ts:forgetRun — apply behavioral fixes to both.
  private forgetRun(runId: string): void {
    this.runs.delete(runId);
    this.detailBuffers.delete(runId);
    this.controllers.delete(runId);
    this.clearExtraBuffers(runId);
    this.slowdowns.get(runId)?.dispose();
    // Resolve a dangling settled deferred before dropping it so any drain
    // still awaiting this (now-forgotten, terminal) run is never left hanging.
    this.tracker.forget(runId);
  }

  /**
   * Builds the initial run status and registers it in memory + the run store.
   * `extra` carries the engine-specific summary/kind fields. The run defaults to
   * Completed when `total === 0` (the caller short-circuits the empty scope) and
   * Running otherwise; pass `status` in `extra` to override (e.g. M29 forces
   * Running while its real `total` is still unknown).
   */
  protected async createRunStatus(
    projectId: string,
    total: number,
    extra: Partial<RunStatus> & Pick<RunStatus, 'kind'>,
  ): Promise<RunStatus> {
    // A fresh run should not inherit rate-limiter backoff state earned by a
    // previous, unrelated run against the same provider. Shared by every
    // BackgroundRunEngine subclass (judge, source-review, glossary-gen,
    // category-gen), mirroring M9 TranslationEngine's own startRun() reset.
    resetRateLimiters();
    const runId = randomUUID();
    const status: RunStatus = {
      runId,
      projectId,
      createdBy: getCurrentTenant()?.userId,
      status: total === 0 ? RunStatusCode.Completed : RunStatusCode.Running,
      total,
      completed: 0,
      failed: 0,
      startedAt: Date.now(),
      errors: [],
      ...extra,
    };
    // Evict long-terminal runs from the in-memory maps before registering
    // this one, so memory stays bounded over the process lifetime.
    this.evictTerminalRuns();
    this.runs.set(runId, status);
    await this.runStore.updateRun(projectId, status);
    return status;
  }

  /**
   * Registers the abort controller and detail buffer for a Running run and warms
   * the pricing feed. Call once after {@link createRunStatus} when `total > 0`,
   * before queuing the run's tasks. Returns the live buffer shared by reference
   * with the queued tasks.
   */
  protected startRun(runId: string, projectId: string, total: number): TRecord[] {
    this.controllers.set(runId, new AbortController());
    // Arm this run's settled deferred before any task is queued so a
    // drain that arrives mid-flight always finds it. Idempotent (see
    // {@link armSettled}) — trackTask's own arm is then a no-op here.
    this.armSettled(runId);
    const records: TRecord[] = [];
    this.detailBuffers.set(runId, records);
    this.logger.info(`${this.logPrefix}:queued`, { runId, projectId, total });
    // Warm the pricing feed in the background so cost finalization at run
    // completion finds a loaded cache.
    if (this.pricing) void this.pricing.ensure().catch(() => {});
    return records;
  }

  /**
   * The terminal flip shared by every batch's `finally`: when the run is still
   * Running and all items have settled, mark it Completed, finalize cost, flush
   * the detail sidecar (before flipping terminal so a reader that sees
   * "completed" can always load it), delete the buffers, persist, and run the
   * optional `onComplete` post-hook (e.g. M25's source-run stamp).
   */
  // Deliberate mirror of M9-translation-engine.ts:finalizeTranslationTerminal — apply behavioral fixes to both.
  protected async finalizeTerminal(
    status: RunStatus,
    onComplete?: (status: RunStatus) => Promise<void>,
  ): Promise<void> {
    const runId = status.runId;
    if (status.status !== RunStatusCode.Running) return;
    if (status.completed + status.failed < status.total) return;
    status.status = RunStatusCode.Completed;
    status.finishedAt = Date.now();
    this.controllers.delete(runId);
    this.queue.cancelRun(runId);
    if (this.pricing) await finalizeUsageCosts(status, this.pricing);
    await this.flushDetail(status.projectId, runId);
    this.detailBuffers.delete(runId);
    this.clearExtraBuffers(runId);
    // The final terminal-state persist is best-effort (a failed write can't
    // un-finalize the in-memory run), but a swallowed failure means the run store
    // never reflects the terminal status — surface it instead of dropping it.
    await this.runStore.updateRun(status.projectId, status).catch((err: unknown) => {
      this.logger.warn(`${this.logPrefix}:finalize-store-update-failed`, {
        runId,
        error: toErrorMessage(err),
      });
    });
    if (onComplete) await onComplete(status);
    // The run's last natural store write is done; resolve its settled
    // deferred once no detached task is still executing.
    this.maybeResolveSettled(runId);
    // The run just went terminal; drop any long-terminal siblings.
    this.evictTerminalRuns();
  }

  /**
   * Drops any per-run buffers kept alongside the detail buffer once a run is
   * terminal — currently the verbose log buffer (a no-op delete for engines that
   * never registered one). Subclasses with additional buffers override and call
   * `super.clearExtraBuffers(runId)`. Called after the detail buffer is deleted
   * in both terminal paths.
   */
  protected clearExtraBuffers(runId: string): void {
    this.logBuffers.delete(runId);
  }

  /**
   * Builds the per-run module log sink: tees each module log line to the server
   * console AND a fresh buffer (credential-redacted), plus that buffer to
   * register via {@link registerLogs} once the run starts. Always attached to
   * the module (`log` config) so a module whose CONFIG sets `verbose: true`
   * is captured too — a non-verbose module never calls it, leaving the buffer
   * empty and the sidecar flush a no-op. The per-run verbose flag only forces
   * the module's verbose on (see selectCapableModule).
   */
  protected buildLogSink(): {
    logSink: ModuleLogFn;
    logs: JudgeLogEntry[];
  } {
    const logs: JudgeLogEntry[] = [];
    const logSink: ModuleLogFn = (level, message, meta) => {
      // To the module a request that was held back looks like a failed one, but
      // the provider never saw it.
      if (meta?.error === REQUEST_WITHHELD_MESSAGE) return;
      this.logger[level](message, meta);
      logs.push({
        at: Date.now(),
        level,
        message,
        ...(meta ? { meta: sanitizeLogObject(meta) } : {}),
      });
    };
    return { logSink, logs };
  }

  /** Registers a run's verbose log buffer so the terminal paths can flush it. */
  protected registerLogs(runId: string, logs: JudgeLogEntry[]): void {
    this.logBuffers.set(runId, logs);
  }

  /**
   * Flushes a run's accumulated verbose log lines to its sidecar (best-effort),
   * if any were captured. Called by the subclass's {@link saveDetail} before the
   * detail sidecar so both writes complete before the run is reported terminal.
   */
  protected async flushLogs(projectId: string, runId: string): Promise<void> {
    const logs = this.logBuffers.get(runId);
    if (logs && logs.length > 0) {
      // The verbose-log sidecar is best-effort, but a swallowed write loses
      // the run's captured prompt/response log silently — warn rather than discard.
      await this.runStore.saveJudgeLogs(projectId, runId, logs).catch((err: unknown) => {
        this.logger.warn(`${this.logPrefix}:save-logs-failed`, {
          runId,
          error: toErrorMessage(err),
        });
      });
    }
  }

  /**
   * Finalizes a run whose scope is empty: stamps `finishedAt` and persists the
   * (already-Completed) status, then returns the terminal envelope the enqueue
   * caller hands back to its route. `createRunStatus` already set the status to
   * Completed for `total === 0`; no controller/buffer is registered, so there is
   * nothing for a racing cancel to flush. Shared by M25/M26.
   */
  protected async finishEmptyRun(
    status: RunStatus,
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    status.finishedAt = Date.now();
    await this.runStore.updateRun(status.projectId, status);
    return { runId: status.runId, total: 0, status: RunStatusCode.Completed };
  }

  /**
   * The shared enqueue orchestration for the queue-backed AI-review engines
   * (M25/M26): an empty scope short-circuits to a Completed run, otherwise the run
   * starts and the subclass's `dispatch` queues each packed batch. The await
   * ordering is preserved exactly from the original per-engine `enqueue`:
   * loadContext → buildLogSink → selectModule → buildItems → createRunStatus →
   * (empty ⇒ finishEmptyRun) → startRun → registerLogs → groupAndPack → dispatch.
   */
  protected async enqueueBatched<TItem extends { entryId: string }>(
    opts: EnqueueBatchedOptions<TItem, TRecord>,
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    const { projectId } = opts;
    const { project, global } = await opts.loadContext();

    // The module's log output is captured into this buffer (persisted to a
    // sidecar on completion); a module that never logs leaves it empty.
    const { logSink, logs } = this.buildLogSink();

    const { module, moduleId } = await opts.selectModule(project, global, logSink);

    const { items, entriesById } = await opts.buildItems(project, global, module, moduleId);

    const status = await this.createRunStatus(projectId, items.length, opts.summary);
    const runId = status.runId;
    if (items.length === 0) {
      return this.finishEmptyRun(status);
    }

    const records = this.startRun(runId, projectId, items.length);
    this.registerLogs(runId, logs);

    // Related-entry grouping (by glossary/category): items sharing a footprint
    // are processed together. dimension='none' degrades to plain size chunking in
    // input order. Per-run override → project → workspace → none. A
    // `customBatchSizeOverride` takes priority — it forces dimension='none' and
    // drives `ignoreSizeLimit`/the effective cap directly.
    const resolvedGrouping = resolveBatchGrouping(project, global.settings);
    const customBatchSize = opts.customBatchSizeOverride;
    const dimension =
      customBatchSize !== undefined
        ? 'none'
        : (opts.batchGroupingOverride ?? resolvedGrouping.dimension);
    const ignoreSizeLimit =
      customBatchSize !== undefined
        ? customBatchSize === 0
        : (opts.ignoreBatchSizeLimitOverride ?? resolvedGrouping.ignoreSizeLimit);
    // An explicit custom size (the AI-review dialog) still wins over
    // everything; the resolver is consulted only when the user asked for no
    // particular size, so bucket sizing can never override a deliberate choice.
    const effectiveBatchSize =
      customBatchSize !== undefined && customBatchSize > 0
        ? customBatchSize
        : typeof opts.batchSize === 'function'
          ? opts.batchSize(items)
          : opts.batchSize;
    const batches = groupAndPack(items, effectiveBatchSize, ignoreSizeLimit, (item) =>
      batchGroupKey(entriesById.get(item.entryId) ?? {}, dimension),
    );
    // Asked only now, so it reflects what the resolver above actually did.
    const preSized = opts.batchesPreSized?.() ?? false;
    // When grouping is active, batches are already arranged; tell the provider
    // not to re-chunk them (which could tear a footprint apart). The same
    // applies when a custom batch size was set — the batches above are already
    // sized exactly as requested — and when the resolver sized them to the
    // chosen model's own maxBatch: letting the provider re-chunk THAT would
    // spend more free requests than the plan budgeted for (see
    // {@link EnqueueBatchedOptions.batchesPreSized}).
    const dispatchOptions: BatchDispatchOptions | undefined =
      dimension !== 'none' || customBatchSize !== undefined || preSized
        ? { ignoreSizeLimit: true }
        : undefined;

    opts.dispatch({
      runId,
      projectId,
      project,
      module,
      moduleId,
      entriesById,
      records,
      batches,
      dispatchOptions,
    });

    return { runId, total: items.length, status: RunStatusCode.Running };
  }

  /**
   * The shared per-batch envelope for the queue-backed AI-review engines
   * (M25/M26): the cancel guard, the provider call (with the abort/whole-batch
   * failure handling), the usage fold, the cancel-guarded per-result loop, and
   * the `finally { emitProgress; finalizeTerminal }` terminal flip.
   *
   * Await ordering and control flow are preserved from the original inline
   * `processBatch`: every early `return` (cancelled/aborted, whole-batch
   * failure, per-result cancel guard) and the single `finally` still hold. The
   * one addition is the bounded re-route hop (see
   * {@link RunBatchOptions.freewayReroute}), reachable only from a free-tier
   * batch whose bucket can no longer serve it (rate-limited, minute-starved,
   * its key rejected, or its instance no longer the one Freeway may use) and
   * leaving every other failure path untouched.
   *
   * This thin wrapper only brackets the detached task with {@link
   * taskStarted}/{@link taskEnded} (for the settled-deferred drain) — the
   * real per-batch work lives unchanged in {@link runBatchWithUsageInner}.
   */
  protected async runBatchWithUsage<TItem, TResult>(
    opts: RunBatchOptions<TItem, TResult>,
  ): Promise<void> {
    const runId = opts.runId;
    this.taskStarted(runId);
    try {
      await this.runBatchWithUsageInner(opts);
    } finally {
      this.taskEnded(runId);
    }
  }

  private async runBatchWithUsageInner<TItem, TResult>(
    opts: RunBatchOptions<TItem, TResult>,
  ): Promise<void> {
    const { runId, moduleId, batch } = opts;
    const status = this.runs.get(runId);
    if (!status || status.status === RunStatusCode.Cancelled) {
      // This batch never reaches the try/finally below (there is nothing to
      // dispatch), so onBatchSettled — which every OTHER terminal path fires
      // from that finally — is invoked explicitly here instead. Exactly one
      // of these two call sites runs per invocation, never both.
      await opts.onBatchSettled?.();
      return;
    }
    try {
      // A run that has been going for longer than MAX_RUN_ELAPSED_MS is stalled
      // (the reported incident: completed:0, failed:0, total:84 for 1013s
      // before an external abort). Fail every item in THIS batch without
      // spending a provider call — no new dispatch happens past the cap, so the
      // run reaches its terminal state via the existing recordFailure/
      // finalizeTerminal machinery instead of hanging indefinitely.
      //
      // Deliberately INSIDE the try: recording the failures is only half the
      // job — this batch may well be the run's LAST unsettled one, and only
      // the `finally` below flips the run terminal and persists it. Returning
      // before the try (as an earlier revision did) left such a run Running
      // forever with counters that never reached the store or the UI, which is
      // the same hang wearing a hat. The mid-dispatch `deadlineFired()` branch
      // further down returns from inside this try for exactly this reason.
      if (Date.now() - status.startedAt > MAX_RUN_ELAPSED_MS) {
        for (const item of batch) {
          this.recordFailure(status, opts.failureKey(item), RUN_TIMED_OUT_MESSAGE, 'timeout');
        }
        return;
      }
      const signal = this.controllers.get(runId)?.signal;
      // The guard above only protects the boundary BETWEEN batches; it can do
      // nothing about a dispatch already in flight. That is exactly where the
      // reported stall happened: ONE `judgeTranslations` call recursing inside
      // the provider layer's split/retry for ~935s — every individual request
      // within its own DEFAULT_REQUEST_TIMEOUT_MS, the recursion as a whole
      // unbounded — so no "next batch" ever came along for the guard to stop.
      //
      // Bounding the dispatch itself needs nothing new: the signal threaded
      // through `opts.call` is the SAME object every layer below already honours
      // (the provider layer's `signal?.aborted` checkpoints between recursion
      // steps, and its own per-request `combineAbortSignals`, which aborts an
      // in-flight `generateText` too). Combining it once, here, with whatever is
      // left of the run's overall budget therefore caps the batch's ENTIRE
      // dispatch — every provider round trip the recursion makes — without
      // touching the provider layer at all.
      //
      // Positive by construction: the guard above already returned for a run past
      // the cap.
      const remainingRunMs = MAX_RUN_ELAPSED_MS - (Date.now() - status.startedAt);
      const dispatchSignal = combineAbortSignals(signal, remainingRunMs);
      /**
       * Did the RUN DEADLINE fire, as opposed to the run being cancelled? Only
       * the combined signal reflects the deadline; `signal` (and the run's own
       * status) stays untouched by it, which is precisely what keeps a timeout
       * distinguishable from a user cancel here.
       */
      const deadlineFired = (): boolean =>
        dispatchSignal.aborted &&
        !signal?.aborted &&
        (status.status as RunStatusCode) !== RunStatusCode.Cancelled;

      let results: TResult[];
      // The bucket this batch currently spends against; a re-route swaps it for
      // the next hop. Undefined for an ordinary (non-free-tier) run.
      let binding = opts.freeway;
      // At most ONE pause per batch, wherever it is taken — before the first
      // dispatch, or after a rate limit outlived both its retries and its
      // re-route. This is a pause inside one batch's dispatch, not a parked
      // run: nothing is persisted, no run state changes, the batch never
      // leaves the queue, and its total wait can never exceed one cap.
      let paused = false;
      // A Freeway batch that hits a passing overload re-sends only the items it
      // still owes: `pending` narrows to them, `settledResults` holds what the
      // earlier attempts answered, and `discardedUsages` the usage of results a
      // later attempt replaced, so the run's totals still count every call made.
      let pending = batch;
      const settledResults: TResult[] = [];
      const discardedUsages: (TranslationUsage | undefined)[] = [];
      let overloadRetries = 0;
      // The bucket an in-place overload re-send is going back to. That bucket
      // was cooled by this batch's own overload handling, which the minute
      // gate would otherwise read as "no capacity".
      let resendBucket: string | undefined;
      // The re-route hop and the re-sends after an overload count here. Moving on
      // because the settings changed or a key was rejected doesn't.
      let hop = 0;
      // When the rule for the batch's instance was last asked. Unset once a
      // request went out or the batch had to wait: by then somebody can have
      // marked its key as billed, switched it off or chosen another one.
      let lookedAt: number | undefined;
      let ruleChanges = 0;
      // Holding a request back and moving on because of it is one change, not two.
      let isChangeCounted = false;
      const countRuleChange = (): boolean => {
        if (!isChangeCounted) ruleChanges++;
        isChangeCounted = false;
        return ruleChanges <= FREEWAY_RULE_CHANGES_CAP;
      };
      const countHeldBack = (): void => {
        countRuleChange();
        isChangeCounted = true;
      };
      const notChecked = ({ moduleId }: FreewayBatchBinding): FreewayLeftOutError =>
        new FreewayLeftOutError(FREEWAY_NOT_CHECKED_MESSAGE, moduleId);
      /** Finding the reason reads the rule too, so that can fail just the same. */
      const leftOutError = async (
        from: FreewayBatchBinding,
        deps?: BucketSourceDeps,
      ): Promise<FreewayLeftOutError> => {
        try {
          return await from.leftOutError(deps ?? (await from.freshDeps()));
        } catch {
          return notChecked(from);
        }
      };
      let isRetryAfterRejectionSpent = false;
      const lookHolds = (): boolean =>
        lookedAt !== undefined && Date.now() - lookedAt < FREEWAY_LOOK_HOLDS_MS;
      /**
       * Asks whether the batch's instance may still send, and moves the batch on
       * if not. The run bound its bucket once, at its start, so nothing else would
       * notice before it ended. Nothing is cooled for this: it is a choice of the
       * workspace, not a fault of the provider. Returns whether the batch has to
       * begin again, because it moved or because the rule couldn't be read, and
       * throws when it can't go on.
       */
      const moveIfNotAllowed = async (): Promise<boolean> => {
        if (!binding || lookHolds()) return false;
        const look = await this.lookAtFreewayRule(binding);
        if (!look) {
          if (countRuleChange()) return true;
          throw notChecked(binding);
        }
        lookedAt = Date.now();
        const reason = moveReasonOf(look.verdict);
        if (reason === undefined) {
          binding = { ...binding, deps: look.deps };
          isChangeCounted = false;
          return false;
        }
        const next =
          countRuleChange() && opts.freewayReroute
            ? await this.tryFreewayReroute(runId, binding, reason, opts.freewayReroute)
            : undefined;
        // Thrown rather than recorded here so the batch fails through the
        // single failure block below: the same per-item recording, the
        // same value-scrubbed message, the same `batch-failed` log.
        if (!next) throw await leftOutError(binding, look.deps);
        binding = next;
        return true;
      };
      for (;;) {
        const batchChars =
          typeof opts.batchChars === 'function' ? opts.batchChars(pending) : opts.batchChars;
        // The key this round's call began with.
        let heldKey: string | undefined;
        // Set when a request inside the call was held back, because its instance
        // may not send any more. The rest of the batch then looks where it goes.
        let isWithheld = false;
        /**
         * Answers a key the provider refused: notes it, and lets the batch go on
         * once more with whatever the rule says then. Returns whether it goes on.
         */
        const goOnAfterRejection = async (message: string): Promise<boolean> => {
          if (!binding) return false;
          // The refused key is gone already, so nothing is wrong with the instance.
          if (isKeyReplaced(heldKey, binding.deps.keyOf?.(binding.moduleId))) {
            return countRuleChange();
          }
          binding.noteRefusal(message);
          await markFreewayCredentialBad(binding.moduleId, binding.deps);
          if (isRetryAfterRejectionSpent || !opts.freewayReroute) return false;
          isRetryAfterRejectionSpent = true;
          const next = await this.tryFreewayReroute(
            runId,
            binding,
            'key-rejected',
            opts.freewayReroute,
          );
          if (next) binding = next;
          return next !== undefined;
        };
        try {
          if (ruleChanges > FREEWAY_RULE_CHANGES_CAP && binding) {
            throw await leftOutError(binding);
          }
          if (await moveIfNotAllowed()) continue;
          // The pre-dispatch gate: project this batch against the bucket's
          // LIVE minute budget before spending a request on it. Only for an
          // engine that measured its own batch — one that supplies no
          // `batchChars` keeps today's behaviour exactly.
          if (binding && batchChars !== undefined) {
            const wait = await this.minuteWaitMs(
              binding.bucketKey,
              batchChars,
              Date.now(),
              binding.deps,
            );
            if (wait !== 0) {
              // Serve now, pause briefly, fail — in that order. A bucket that
              // cannot serve this batch right now is exactly what the re-route
              // hop exists for, whether it recovers in seconds or not at all,
              // so the hop is offered FIRST and the pause is what happens when
              // nothing else can serve.
              //
              // Preferring the pause would be worse in the common case, not
              // the rare one: a large judge run bound to a 5-rpm bucket is
              // ~100 batches, and pausing each of them out of its spent minute
              // adds the better part of an hour of dead time while a healthy
              // sibling idles. The gate exists to convert a request the
              // provider would certainly reject into a short pause, never to
              // prefer waiting over a bucket that could serve immediately.
              //
              // The trade is that a batch which hops here has spent its one
              // hop, so a genuinely transient 429 on the NEW bucket has
              // nowhere left to move to. That is the narrower risk: the new
              // bucket was chosen BECAUSE it is eligible, its pause is still
              // unspent, and before this gate existed the batch would have
              // dispatched into the spent minute and taken that 429 anyway.
              //
              // The hop can only move a run the SELECTOR agrees is stuck. A
              // spent rpm window it sees too (`hasMinuteHeadroom`), so the
              // measured pathology — ~100 batches pacing against a 5-rpm
              // bucket — moves. A token projection it does NOT see, since that
              // is the flat floor's blind spot this gate exists to cover, so
              // there the re-selection offers the same bucket back and the
              // batch pauses instead. Short, bounded, and better than
              // dispatching into a window that cannot hold the batch.
              //
              // The declined bucket needs no cool first: the ledger already
              // knows it is spent or cooling — that is why the gate declined
              // it — so the re-selection skips it unaided.
              const next =
                hop === 0 && opts.freewayReroute
                  ? await this.tryFreewayReroute(
                      runId,
                      binding,
                      wait === undefined ? 'minute-gate' : 'minute-wait',
                      opts.freewayReroute,
                    )
                  : undefined;
              if (next) {
                binding = next;
                hop++;
                continue;
              }
              if (wait === undefined && resendBucket === binding.bucketKey) {
                // An in-place overload re-send: the bucket reads as not
                // recovering only because this batch just cooled it, and
                // the cool exists to steer re-selection, not to say the
                // bucket is out of stock. It goes ahead and takes its
                // chances, as a batch past its one pause does below; a
                // genuinely spent quota answers with a 429, which fails the
                // batch through the ordinary rate-limit path.
              } else if (wait === undefined) {
                // Thrown rather than recorded here so the batch fails through
                // the single failure block below: the same per-item recording,
                // the same value-scrubbed message, the same `batch-failed` log.
                throw new Error(
                  `free-tier bucket ${binding.bucketKey} has no capacity for this batch and does not recover within ${Math.round(FREEWAY_MINUTE_WAIT_CAP_MS / 1_000)}s`,
                );
              }
              // A batch that has already spent its one pause dispatches anyway
              // rather than failing on a projection: the budget for waiting is
              // gone, not the batch's right to take its chances with the
              // provider, which is exactly what it would have done before.
              if (wait !== undefined && !paused) {
                paused = true;
                if (
                  !(await this.freewayPause(
                    runId,
                    binding.bucketKey,
                    wait,
                    status,
                    signal,
                    dispatchSignal,
                  ))
                ) {
                  return;
                }
                lookedAt = undefined;
                if (await moveIfNotAllowed()) continue;
              }
            }
          }
          // Rate-limit-aware retry shared with M9's dispatch paths: a typed
          // 429 (RateLimitError, incl. quota-phrased ones) waits the provider
          // cool-down (clamped) and re-sends the WHOLE batch instead of
          // failing every item on the first hit. Any other error — and the
          // final exhausted attempt — falls through to the catch below
          // unchanged. CancelledError from a mid-wait cancel is named
          // 'AbortError', so the existing isAbortError guard swallows it.
          results = await withRateLimitRetry(
            async () => {
              // Counted, not assumed: one `opts.call` can make several provider
              // requests when the provider layer halves a failing batch, and the
              // ledger has to debit what was actually spent — as soon as the
              // call returns, and again on its own return for a retried attempt.
              let calls = 0;
              // Proof that the success debit below already ran, and the ONLY
              // thing the catch may reason from. `calls >= 1` cannot serve:
              // it is true of a successful attempt too, so anything throwing
              // after the debit — `usageOf`, the ledger write itself — would
              // debit the same attempt twice. Assigned only once the usages
              // are in hand, so a throw while mapping them still reaches the
              // failure debit rather than falling into the gap between the
              // two. Same idiom, same reason, as the translate engine's
              // `results === undefined`.
              let attemptResults: TResult[] | undefined;
              try {
                // Tagged with the bucket serving this attempt, so after a
                // re-route a slowdown names the provider and model a Freeway
                // batch is actually sent to, not the ones it started on.
                const model = binding ? freewayBucketModelId(binding.bucketKey) : undefined;
                const tag = {
                  moduleId: binding ? freewayBucketBaseModuleId(binding.bucketKey) : moduleId,
                  ...(model !== undefined ? { model } : {}),
                  freeway: binding !== undefined,
                };
                // The deadline-aware signal, not the plain cancel signal:
                // this is the outbound dispatch the run's remaining budget
                // has to bound.
                const dispatch = () =>
                  withProviderCallTag(tag, () => opts.call(dispatchSignal, pending));
                const slowdown = this.slowdownFor(runId);
                const sender = binding;
                const keyNow = () => sender?.deps.keyOf?.(sender.moduleId);
                heldKey = keyNow();
                const outcome = await runCountingProviderCalls(
                  () => (slowdown ? slowdown.run(dispatch) : dispatch()),
                  (settledCalls) => {
                    calls = settledCalls;
                  },
                  // The provider layer waits for its own limits, repeats a request
                  // after a passing fault and splits a batch, and this loop sees
                  // none of that.
                  sender && {
                    mayCall: async () => {
                      if (isWithheld) return false;
                      if (!lookHolds() || isKeyReplaced(heldKey, keyNow())) {
                        isWithheld = !(await this.mayStillSend(sender, heldKey));
                      }
                      lookedAt = undefined;
                      return !isWithheld;
                    },
                  },
                );
                const usages = outcome.result.map(opts.usageOf);
                attemptResults = outcome.result;
                if (!isWithheld || outcome.calls > 0) {
                  await this.recordFreewayDispatch(binding, usages, outcome.calls);
                }
                return attemptResults;
              } catch (err) {
                // A dispatch that threw still went to a provider, so it debits —
                // unconditionally, exactly as the translate engine's failure path
                // does. A count of zero is not evidence that nothing was spent:
                // modules that dispatch through their OWN SDK rather than the AI
                // SDK's guarded fetch (Copilot, DeepL) never reach the counted
                // seam at all, so `recordDispatch`'s floor of 1 is what stands in
                // for them here — erring upward, which is the only direction a
                // quota ledger can safely be wrong in. Under-debiting is what
                // keeps a run dispatching against stock it has already spent.
                // The usages are empty on purpose: a call that threw never
                // reported its token/char tallies, so the request count is the
                // only honest thing to debit — those dispatches are spent but
                // unmeasured, by nature. An abort is deliberately not exempted:
                // a cancel that fired mid-flight has already spent its calls.
                // The one exception is an attempt that was held back before its
                // first request.
                if (attemptResults === undefined && (!isWithheld || calls > 0)) {
                  await this.recordFreewayDispatch(binding, [], calls);
                }
                throw err;
              } finally {
                // Also for a module whose requests nobody counts.
                lookedAt = undefined;
              }
            },
            {
              // A Freeway-bound batch gets exactly ONE attempt here: a rate
              // limit on it is exactly the signal the reroute-to-a-healthier-
              // bucket logic below (the outer catch, gated on `hop === 0 &&
              // binding && isRateLimitError(err) && opts.freewayReroute`)
              // exists to act on immediately. Retrying attempts 2 and 3 first
              // would just re-dispatch the SAME full batch against the SAME
              // proven-limited bucket before that logic ever got a chance to
              // run. A non-Freeway dispatch has no bucket to reroute to, so it
              // keeps the default 3 attempts (omitting the key) — retrying in
              // place is still the only option there, unchanged from before.
              //
              // `hop === 0` for the same reason: past the one hop this batch
              // gets, there is no longer a reroute for a 429 to be "the signal
              // for". The bucket the batch moved TO must keep its full retry
              // budget, or a rate limit there fails the whole batch faster
              // than it did before any of this — retrying in place is all
              // that's left there too.
              ...(opts.freeway && hop === 0 ? { attempts: 1 } : {}),
              // Deadline-aware too: its between-attempt backoff sleep and its
              // pre-attempt abort check are part of the same dispatch, so a
              // run out of time must not sit out another rate-limit backoff
              // or start another attempt.
              signal: dispatchSignal,
              isCancelled: () => (status.status as RunStatusCode) === RunStatusCode.Cancelled,
              onRetry: (attempt, delayMs) =>
                this.logger.warn(`${this.logPrefix}:rate-limited - retrying batch`, {
                  runId,
                  moduleId,
                  attempt,
                  delayMs,
                }),
            },
          );
          if (binding) {
            const split = this.splitResults(
              opts,
              pending,
              pending !== batch,
              results,
              isWithheld ? () => true : isFreewayPassingFault,
            );
            discardedUsages.push(...split.dropped.map(opts.usageOf));
            // The bucket answered at least one item, so a run of passing
            // faults on it is over: clear its flap count the way the translate
            // engine does after a dispatch that is not all-errored, or a long
            // run's occasional 503 would climb the transient ladder toward
            // the day park one blip at a time.
            if (split.answeredClean) await resetBucketFlap(binding.bucketKey, binding.deps);
            if (isWithheld && split.retryItems.length > 0) {
              settledResults.push(...split.kept);
              discardedUsages.push(...split.owed.map(opts.usageOf));
              pending = split.retryItems;
              countHeldBack();
              continue;
            }
            const said = split.answered.map((result) => this.errorOf(opts, result) ?? '');
            const isRejected = said.length > 0 && said.every(isKeyRejection);
            if (isRejected && (await goOnAfterRejection(said[0]!))) {
              discardedUsages.push(...split.answered.map(opts.usageOf));
              continue;
            }
            if (split.retryItems.length > 0) {
              // Every item overloaded is the bucket failing, as a thrown 503
              // is; only some is the model answering, so nothing is cooled.
              const outcome = await this.handleFreewayOverload(
                runId,
                binding,
                new Error(split.error),
                split.kept.length === 0,
                hop,
                overloadRetries,
                opts.freewayReroute,
                status,
                signal,
                dispatchSignal,
              );
              if (outcome === 'cancelled') return;
              if (outcome) {
                settledResults.push(...split.kept);
                discardedUsages.push(...split.owed.map(opts.usageOf));
                pending = split.retryItems;
                binding = outcome.binding;
                hop++;
                if (outcome.inPlace) {
                  overloadRetries++;
                  resendBucket = binding.bucketKey;
                }
                continue;
              }
            }
            results = [...settledResults, ...split.answered];
          }
          break;
        } catch (err) {
          // A deadline abort is NOT a cancel, and must not take the silent
          // return below. A cancel can return without recording anything
          // because `cancel()` has already driven the run terminal; a deadline
          // leaves the run Running with these items unsettled, and
          // `finalizeTerminal` only flips once completed+failed === total — so
          // returning silently here would swap an indefinite provider hang for
          // an indefinitely Running run, which is the same bug wearing a hat.
          // Record the same timed-out failure the pre-dispatch guard records
          // and stop: no re-route, no pause, nothing that would spend time the
          // run no longer has.
          if (deadlineFired()) {
            for (const item of pending) {
              this.recordFailure(status, opts.failureKey(item), RUN_TIMED_OUT_MESSAGE, 'timeout');
            }
            this.logger.warn(`${this.logPrefix}:batch-timed-out`, { runId, moduleId });
            // Items an earlier overload attempt already answered keep their results.
            if (settledResults.length === 0) return;
            results = settledResults;
            break;
          }
          if (isAbortError(err) || signal?.aborted) return;
          if (isWithheld) {
            countHeldBack();
            continue;
          }
          // No provider said this, so there's nothing in it to wait or to move for.
          const leftOut = err instanceof FreewayLeftOutError ? err : undefined;
          const isRateLimited = leftOut === undefined && isRateLimitError(err);
          // A free-tier bucket that rate-limited us through every retry is out of
          // capacity, not merely unlucky: cool it so the pool stops ranking it
          // ready for the next run.
          if (isRateLimited) await this.coolFreewayBucket(binding, err);
          // One re-route hop: a free-tier run whose bucket is spent moves to a
          // sibling bucket instead of dying while healthy ones idle. Only for a
          // Freeway-bound batch, only on a rate limit, and only once — a second
          // exhaustion (or nothing eligible to move to) fails the batch exactly
          // as it always has.
          if (hop === 0 && binding && isRateLimited && opts.freewayReroute) {
            const next = await this.tryFreewayReroute(
              runId,
              binding,
              'rate-limit',
              opts.freewayReroute,
            );
            if (next) {
              binding = next;
              hop++;
              continue;
            }
          }
          if (!leftOut && isKeyRejection(err) && (await goOnAfterRejection(toErrorMessage(err)))) {
            continue;
          }
          // A passing overload (503, "high demand") is the same signal for a
          // free-tier batch: set the busy bucket aside briefly, move to a
          // sibling if one can serve, and otherwise re-send in place after a
          // short, bounded backoff rather than failing on a one-off spike.
          if (binding && !leftOut && isFreewayPassingFault(err)) {
            const outcome = await this.handleFreewayOverload(
              runId,
              binding,
              err,
              true,
              hop,
              overloadRetries,
              opts.freewayReroute,
              status,
              signal,
              dispatchSignal,
            );
            if (outcome === 'cancelled') return;
            if (outcome) {
              binding = outcome.binding;
              hop++;
              if (outcome.inPlace) {
                overloadRetries++;
                resendBucket = binding.bucketKey;
              }
              continue;
            }
          }
          // Nothing eligible to re-route to. If the bucket's ONLY problem is a
          // spent minute, pause once and re-send rather than failing a run over
          // a limit that clears in seconds — the same terms as the gate above,
          // so a bucket that is also cooling or day-exhausted still fails right
          // here. In practice `coolFreewayBucket` above has usually just cooled
          // this bucket, which is exactly such a bucket; this fires when that
          // cool did not take (its ledger write is best-effort) or had already
          // elapsed by the time the retries ran out.
          if (binding && !paused && isRateLimited && batchChars !== undefined) {
            const wait = await this.minuteWaitMs(
              binding.bucketKey,
              batchChars,
              Date.now(),
              binding.deps,
            );
            if (wait !== undefined && wait > 0) {
              paused = true;
              if (
                !(await this.freewayPause(
                  runId,
                  binding.bucketKey,
                  wait,
                  status,
                  signal,
                  dispatchSignal,
                ))
              ) {
                return;
              }
              hop++;
              continue;
            }
          }
          // This message is persisted to the run sidecar (on the /data volume) and
          // served via the runs API, so value-scrub (live vault values) on top of
          // toErrorMessage's pattern redaction — a generic-ai custom key is value-only
          // detectable and would slip past the pattern stripper alone.
          const message = sanitizeLogObject({ m: toErrorMessage(err) }).m;
          const code = leftOut?.code ?? classifyFailure(err);
          for (const item of pending) {
            this.recordFailure(status, opts.failureKey(item), message, code);
          }
          this.logger.warn(`${this.logPrefix}:batch-failed`, {
            runId,
            moduleId: leftOut?.moduleId ?? moduleId,
            error: message,
            code,
            ...(leftOut?.reason ? { reason: leftOut.reason } : {}),
          });
          // Items an earlier overload attempt already answered keep their results.
          if (settledResults.length === 0) return;
          results = settledResults;
          break;
        }
      }

      accumulateUsage(status, moduleId, [...results.map(opts.usageOf), ...discardedUsages], {
        freeway: binding !== undefined,
      });

      for (const result of results) {
        if ((status.status as RunStatusCode) === RunStatusCode.Cancelled || signal?.aborted) {
          return;
        }
        await opts.onResult(result, status);
      }
    } finally {
      this.emitProgress(status);
      // Fires BEFORE finalizeTerminal, and inside this finally rather than
      // after runBatchWithUsage returns, so a per-batch write here does not
      // depend on finalizeTerminal (or a caller's own onComplete) succeeding —
      // a throw there would otherwise reject the whole call and skip anything
      // placed after it.
      await opts.onBatchSettled?.();
      await this.finalizeTerminal(status, opts.onComplete);
    }
  }

  /**
   * How long a Freeway-bound batch should pause before dispatching against
   * `bucketKey`: `0` to go now, a positive delay to wait out a spent minute
   * window, or `undefined` to stop waiting and fail the batch.
   *
   * Two measured failures meet here, and both are the same mistake: spending a
   * request the current minute could not afford. One live run blew an 8000 TPM
   * window four times, because the only pre-dispatch check was a flat
   * remaining-tokens floor its own comment concedes cannot stop an oversized
   * batch. Another failed all forty of its items against an account-wide
   * `free-models-per-min` ceiling, because dispatching into that spent minute
   * cooled the whole pool and left nothing to re-route to.
   *
   * Both are prevented the same way: check the minute BEFORE dispatching —
   * requests against the live rpm figures, tokens against the same projection
   * the translate planner uses — and turn a request the provider would
   * certainly reject into a short pause instead. Prevention is the whole fix
   * for the second case: once a 429 has cooled the pool, waiting is no longer
   * available (a cooling bucket is not minute-starved, per the rule below).
   *
   * Waiting is justified ONLY by a spent minute. A bucket that is also cooling
   * or day-exhausted will be no more usable when the window rolls over, so
   * failing immediately is both honest and faster —
   * `isEligibleIgnoringMinute` is what tells the two apart, and it is the same
   * predicate the selector composes, so this cannot drift from what "usable
   * apart from the minute" means everywhere else.
   */
  private async minuteWaitMs(
    bucketKey: string,
    batchChars: number,
    now: number,
    deps: BucketSourceDeps,
  ): Promise<number | undefined> {
    // Answered from the snapshot before anything is read: a model under no
    // per-minute ceiling at all has no spent minute to wait for, so the live
    // sweep below — asked once per batch — would only ever confirm it has
    // nothing to say.
    if (!bucketHasMinuteWindow(bucketKey)) return 0;
    // Narrowed to the one bucket this batch is bound to. The gate runs once
    // per batch on a path that previously did no reads at all, and the
    // unscoped sweep costs one serial ledger round trip PER snapshot model —
    // a few hundred batches of a review run would pay thousands of reads for
    // views of buckets it never inspects. Narrowing costs no freshness: the
    // view it returns is assembled from the same live cells, read now, that
    // the full sweep would have assembled it from (siblings of a pooled
    // provider included, since the pool sums need them).
    const bucket = (await loadBucketViews(now, deps, { onlyBucketKey: bucketKey })).find(
      (b) => b.bucketKey === bucketKey,
    );
    // Unknown bucket (a snapshot refresh dropped the model mid-run): nothing to
    // project against, and nothing a pause would fix.
    if (!bucket) return 0;
    // A spent minute has two shapes, and both belong here.
    //
    // REQUESTS: the same test `hasMinuteHeadroom` applies, repeated because
    // selection does not always honour it — `selectBackgroundBucket` relaxes
    // the minute limits entirely when no paced bucket is available, so a run
    // can be deliberately bound to a bucket whose minute is already gone. That
    // is the shape the live smoke hit: an account-wide `free-models-per-min`
    // ceiling, which is why the provider pool's own figure counts here too.
    //
    // TOKENS: the projection, because the flat `MIN_MINUTE_TOKENS_FLOOR` its
    // own comment calls best-effort cannot see an oversized batch coming — a
    // judge batch blew an 8000 TPM window four times in that same run.
    const minuteRequestsLeft = Math.min(
      bucket.remainingMinuteRequests ?? Infinity,
      bucket.poolRemainingMinuteRequests ?? Infinity,
    );
    const minuteSpent =
      minuteRequestsLeft < 1 ||
      (bucket.remainingMinuteTokens !== undefined &&
        bucket.remainingMinuteTokens < projectedRequestTokens(bucket, batchChars));
    // The minute covers this batch: the ordinary path, dispatched immediately.
    if (!minuteSpent) return 0;
    // Carries no jobs on purpose: the eligibility check reads the group's
    // character total only for a monthly character reservoir (classical MT),
    // which declares no minute window and so can never be what got this batch
    // here. The empty language deliberately makes the language filters inert
    // too — this bucket already passed them at selection for the run's REAL
    // languages, and re-checking it against a placeholder could reject it for
    // a language it was never asked to serve. What is live, and the reason for
    // the call, is the cooldown and day-stock half.
    const group: JobGroup = { targetLanguage: '', band: DEFAULT_BACKGROUND_BAND, jobs: [] };
    if (!isEligibleIgnoringMinute(bucket, group, now)) return undefined;
    // Not reachable while `remainingMinuteTokens` is set (`loadBucketViews`
    // fills both together): with no instant to wait for, the honest move is
    // the one this path always took.
    if (bucket.minuteResetAt === undefined) return 0;
    const delay = bucket.minuteResetAt - now;
    if (delay <= 0) return 0;
    // A hard bound rather than a live branch: today's `minuteResetAt` is never
    // more than a window away, so this only fires if that ever stops being
    // true. Anything past the cap is by definition not minute starvation.
    if (delay > FREEWAY_MINUTE_WAIT_CAP_MS) return undefined;
    return delay + FREEWAY_MINUTE_WAIT_MARGIN_MS;
  }

  /**
   * What the rule says about the batch's instance right now, or nothing if that
   * can't be read. Nobody may send then, because the key can have been marked as
   * billed since the last look.
   */
  private async lookAtFreewayRule(
    binding: FreewayBatchBinding,
    heldKey?: string,
  ): Promise<{ verdict: FreewayVerdict; deps: BucketSourceDeps } | undefined> {
    try {
      const deps = await binding.freshDeps();
      const verdict = await freewayVerdict(
        binding.bucketKey,
        { moduleId: binding.moduleId, ...(heldKey !== undefined ? { key: heldKey } : {}) },
        deps,
        deps.keyOf ?? (() => undefined),
      );
      return { verdict, deps };
    } catch (err) {
      warnFreewaySettingsUnavailable({ logger: this.logger, logPrefix: this.logPrefix }, err);
      return undefined;
    }
  }

  /**
   * Whether a call that is going on may send its next request. `heldKey` is the
   * key it began with. With a locked vault it may: it fails by itself then.
   */
  protected async mayStillSend(
    binding: FreewayBatchBinding,
    heldKey: string | undefined,
  ): Promise<boolean> {
    const kind = (await this.lookAtFreewayRule(binding, heldKey))?.verdict.kind;
    return kind === 'send' || kind === 'locked';
  }

  /**
   * For a run on a free-tier bucket: how it reads its settings again, and how it
   * binds its batches to what a selection returned. Only the module rows of the
   * project count as they are now, everything else about the run stays as it began.
   */
  protected freewayRun(run: {
    registry: Pick<ModuleRegistry, 'listModules'>;
    sessionId: string | undefined;
    overrides: BucketSourceDeps;
    /** What the run began with. It stays valid for whatever can't be read again. */
    project: Project;
    global: GlobalConfig;
    loadProject: () => Promise<Project>;
    loadGlobal: () => Promise<GlobalConfig>;
  }): {
    settingsNow: () => Promise<{ project: Project; global: GlobalConfig }>;
    bind: (
      selected: Pick<FreewayBatchBinding, 'bucketKey' | 'moduleId' | 'deps'>,
    ) => FreewayBatchBinding;
  } {
    let { project, global } = run;
    const settingsNow = async (): Promise<{ project: Project; global: GlobalConfig }> => {
      const now = await freewaySettingsNow(
        { moduleConfigs: project.moduleConfigs, global },
        { project: run.loadProject, global: run.loadGlobal },
        { logger: this.logger, logPrefix: this.logPrefix },
      );
      project = { ...project, moduleConfigs: now.moduleConfigs };
      global = now.global;
      return { project, global };
    };
    const depsIn = (inProject: Project): BucketSourceDeps =>
      freewayBackgroundDeps(run.registry, inProject, global, run.sessionId, run.overrides);
    const freshDeps = async (): Promise<BucketSourceDeps> => {
      await settingsNow();
      return depsIn(project);
    };
    // An instance that was deleted since can still be called by its name.
    const names = new Map<string, string>();
    const nameOf = (moduleId: string): string => {
      const listed = run.registry.listModules(run.sessionId, true).find((m) => m.id === moduleId);
      if (listed) names.set(moduleId, listed.name);
      return names.get(moduleId) ?? moduleId;
    };
    const refusals = new Map<string, string>();
    return {
      settingsNow,
      bind: ({ bucketKey, moduleId, deps }) => {
        nameOf(moduleId);
        return {
          bucketKey,
          moduleId,
          deps,
          freshDeps,
          noteRefusal: (message) => void refusals.set(moduleId, message),
          leftOutError: (depsNow) =>
            freewayLeftOutError(
              { bucketKey, moduleId },
              {
                deps: depsNow,
                workspaceDeps: depsIn({ ...project, moduleConfigs: {} }),
                nameOf,
                refusal: refusals.get(moduleId),
              },
            ),
        };
      },
    };
  }

  /**
   * Take the one re-route hop a batch gets, or another one the settings or a
   * rejected key call for: re-select a bucket, log the move, and hand back the
   * new binding. `undefined` means nothing eligible — the caller then fails the
   * batch exactly as it did before the hop existed.
   *
   * Never throws, and that is the point: the hop must not be able to skip its
   * caller's failure block, because a re-selection that threw would leave
   * these items unrecorded, the queue would swallow the rejection, and the run
   * would report them complete. Engines log their own reason before returning
   * `undefined` here.
   */
  private async tryFreewayReroute(
    runId: string,
    from: FreewayBatchBinding,
    reason:
      | 'rate-limit'
      | 'minute-gate'
      | 'minute-wait'
      | 'provider-disabled'
      | 'instance-changed'
      | 'key-rejected'
      | 'provider-overload',
    reroute: () => Promise<FreewayBatchBinding | undefined>,
  ): Promise<FreewayBatchBinding | undefined> {
    let next: FreewayBatchBinding | undefined;
    try {
      next = await reroute();
    } catch {
      next = undefined;
    }
    // A re-selection that lands back on the SAME bucket and instance is not a
    // hop, and must not consume the one this batch gets. It happens at the
    // minute gate: the gate declines on a projection the selector's own
    // flat minute floor cannot see, so the selector still ranks this bucket
    // best and offers it straight back. (The rate-limit caller cools the
    // struck bucket first, so its re-selection can never return it.) Reporting
    // "nothing to move to" leaves the caller its pause. The callers whose
    // instance may not send any more can't get it back either: the
    // re-selection goes by the same rule.
    if (!next || (next.bucketKey === from.bucketKey && next.moduleId === from.moduleId)) {
      return undefined;
    }
    if (next.bucketKey === from.bucketKey) {
      this.logger.info(`${this.logPrefix}:freeway-instance-swapped`, {
        runId,
        from: from.moduleId,
        to: next.moduleId,
        bucketKey: next.bucketKey,
        reason,
      });
    } else {
      this.logger.info(`${this.logPrefix}:freeway-rerouted`, {
        runId,
        from: from.bucketKey,
        to: next.bucketKey,
        reason,
      });
    }
    return next;
  }

  /**
   * Answer a passing overload on a Freeway batch. A bucket-shaped one (the
   * dispatch threw, or every item came back overloaded) cools the bucket for
   * {@link FREEWAY_OVERLOAD_COOLDOWN_MS} so the re-selection looks past it.
   * Then the batch takes its one re-route hop if it still has it and a
   * sibling can serve; otherwise it re-sends in place after the next of
   * {@link FREEWAY_OVERLOAD_RETRY_DELAYS_MS}, stretched to the provider's own
   * retry hint when it gave one.
   *
   * Returns the binding to dispatch against next, `'cancelled'` when the run
   * was cancelled during the wait, or `undefined` once the retries are spent,
   * which leaves the caller to fail the overloaded items as before.
   */
  private async handleFreewayOverload(
    runId: string,
    binding: FreewayBatchBinding,
    err: unknown,
    bucketShaped: boolean,
    hop: number,
    overloadRetries: number,
    reroute: (() => Promise<FreewayBatchBinding | undefined>) | undefined,
    status: RunStatus,
    signal: AbortSignal | undefined,
    dispatchSignal: AbortSignal,
  ): Promise<{ binding: FreewayBatchBinding; inPlace: boolean } | 'cancelled' | undefined> {
    if (bucketShaped) await this.coolFreewayBucketForOverload(binding, err);
    if (hop === 0 && reroute) {
      const next = await this.tryFreewayReroute(runId, binding, 'provider-overload', reroute);
      if (next) return { binding: next, inPlace: false };
    }
    const base = FREEWAY_OVERLOAD_RETRY_DELAYS_MS[overloadRetries];
    if (base === undefined) return undefined;
    const hint = Math.min(providerRetryHintMs(err) ?? 0, FREEWAY_OVERLOAD_RETRY_MAX_DELAY_MS);
    const delayMs = Math.max(base, hint);
    this.logger.info(`${this.logPrefix}:freeway-overload-retry`, {
      runId,
      bucketKey: binding.bucketKey,
      attempt: overloadRetries + 1,
      delayMs,
    });
    // The deadline-aware signal: a run out of time must not sit out the wait.
    // The next dispatch sees the abort and takes the timed-out path.
    await abortableSleep(delayMs, dispatchSignal);
    if (signal?.aborted || (status.status as RunStatusCode) === RunStatusCode.Cancelled) {
      return 'cancelled';
    }
    return { binding, inPlace: true };
  }

  private errorOf<TItem, TResult>(
    opts: RunBatchOptions<TItem, TResult>,
    result: TResult,
  ): string | undefined {
    return (opts.resultError ?? defaultResultError)(result);
  }

  /**
   * Split one Freeway attempt's results into the ones to keep and the ones the
   * batch still owes, those with an error that `isOwed`, mapping each of the
   * latter back to its item.
   * `narrowed` marks a re-send of a subset: results for items it did not ask
   * about (an engine that re-sent the whole batch) are dropped, so an item
   * already answered is never answered twice. `answered` is everything not
   * dropped, in the order the module returned it.
   */
  private splitResults<TItem, TResult>(
    opts: RunBatchOptions<TItem, TResult>,
    pending: TItem[],
    narrowed: boolean,
    results: TResult[],
    isOwed: (error: string) => boolean,
  ): {
    answered: TResult[];
    kept: TResult[];
    owed: TResult[];
    dropped: TResult[];
    retryItems: TItem[];
    error: string;
    answeredClean: boolean;
  } {
    const keyOf = opts.resultKey ?? defaultResultKey;
    const pendingByKey = new Map(pending.map((item) => [itemKey(opts.failureKey(item)), item]));
    const queued = new Set<string>();
    const split = {
      answered: [] as TResult[],
      kept: [] as TResult[],
      owed: [] as TResult[],
      dropped: [] as TResult[],
      retryItems: [] as TItem[],
      error: '',
      answeredClean: false,
    };
    for (const result of results) {
      const key = keyOf(result);
      const k = key ? itemKey(key) : undefined;
      const item = k !== undefined ? pendingByKey.get(k) : undefined;
      if (narrowed && item === undefined) {
        split.dropped.push(result);
        continue;
      }
      split.answered.push(result);
      const error = this.errorOf(opts, result);
      if (!error) split.answeredClean = true;
      if (item !== undefined && error && !queued.has(k!) && isOwed(error)) {
        queued.add(k!);
        split.owed.push(result);
        split.retryItems.push(item);
        if (split.error === '') split.error = error;
      } else {
        split.kept.push(result);
      }
    }
    return split;
  }

  /**
   * Cool a bucket that answered with a passing overload: bucket scope only (a
   * busy model says nothing about its pool siblings), the short transient rung,
   * never sooner than the provider asked. Never fails the batch.
   */
  private async coolFreewayBucketForOverload(
    binding: FreewayBatchBinding,
    err: unknown,
  ): Promise<void> {
    try {
      await coolBucket(
        binding.bucketKey,
        Date.now(),
        FREEWAY_OVERLOAD_COOLDOWN_MS,
        binding.deps,
        'bucket',
        {
          escalateOnFlap: true,
          transient: true,
          minCooldownMs: providerRetryHintMs(err),
          reason: 'provider-error',
        },
      );
    } catch (writeErr) {
      this.logger.warn(`${this.logPrefix}:freeway-ledger-write-failed`, {
        bucketKey: binding.bucketKey,
        error: toErrorMessage(writeErr),
      });
    }
  }

  /**
   * Take the single pause a batch is allowed: log it, then sleep — abandoning
   * the sleep the moment the run is cancelled or its deadline fires, so
   * neither is held up by a wait nobody wants any more. Returns whether the
   * run is still live: `false` means the caller must take its cancelled path
   * instead of dispatching on the other side of the pause. A deadline is not
   * a cancel, so it returns `true`: the next dispatch sees the aborted
   * `dispatchSignal` and takes the timed-out path, which records the items.
   */
  private async freewayPause(
    runId: string,
    bucketKey: string,
    delayMs: number,
    status: RunStatus,
    signal: AbortSignal | undefined,
    dispatchSignal: AbortSignal,
  ): Promise<boolean> {
    this.logger.info(`${this.logPrefix}:freeway-minute-wait`, { runId, bucketKey, delayMs });
    await abortableSleep(delayMs, dispatchSignal);
    return !signal?.aborted && (status.status as RunStatusCode) !== RunStatusCode.Cancelled;
  }

  /**
   * Debit the given number of provider calls (default one) against the run's
   * free-tier bucket. No-op for a run that isn't bound to one. Never fails the
   * batch: a ledger write that threw here would fail items whose provider
   * call actually succeeded.
   */
  protected async recordFreewayDispatch(
    binding: FreewayBatchBinding | undefined,
    usages: readonly (TranslationUsage | undefined)[],
    requests = 1,
  ): Promise<void> {
    if (!binding) return;
    let inputTokens = 0;
    let outputTokens = 0;
    let chars = 0;
    for (const usage of usages) {
      if (!usage) continue;
      inputTokens += usage.inputTokens ?? 0;
      outputTokens += usage.outputTokens ?? 0;
      // `characters` is the provider-billed count; the source-text total is the
      // honest stand-in for token-billed providers.
      chars += usage.characters ?? usage.sourceChars ?? 0;
    }
    try {
      await recordDispatch(
        binding.bucketKey,
        Date.now(),
        { inputTokens, outputTokens, chars },
        binding.deps,
        requests,
      );
    } catch (err) {
      this.logger.warn(`${this.logPrefix}:freeway-ledger-write-failed`, {
        bucketKey: binding.bucketKey,
        error: toErrorMessage(err),
      });
    }
  }

  /**
   * Cool the run's free-tier bucket after a rate limit outlived its retries, so
   * the pool stops offering it until it recovers. Same semantics as the
   * translate path's dispatch failover: a per-minute limit sent without a
   * `Retry-After` cools for just over a minute rather than until the daily
   * reset, and the cool is pool-scoped, since a provider with an account-wide
   * allowance rate-limits every one of its models at once. No-op for a run that
   * isn't bound to a bucket; never fails the batch (the items are already
   * failing on the provider error — a ledger write must not change that).
   */
  private async coolFreewayBucket(
    binding: FreewayBatchBinding | undefined,
    err: unknown,
  ): Promise<void> {
    if (!binding) return;
    try {
      await coolBucket(
        binding.bucketKey,
        Date.now(),
        rateLimitCooldownMs(err, bucketRateLimits(binding.bucketKey)),
        binding.deps,
        'pool',
      );
    } catch (writeErr) {
      this.logger.warn(`${this.logPrefix}:freeway-ledger-write-failed`, {
        bucketKey: binding.bucketKey,
        error: toErrorMessage(writeErr),
      });
    }
  }

  /**
   * Writes the run's accumulated detail records to its sidecar via the
   * subclass's {@link saveDetail}. Best-effort and idempotent: used by both the
   * natural completion path and {@link cancel}. A run with no buffered records
   * writes an empty sidecar, which readers treat identically to a missing one.
   */
  protected async flushDetail(projectId: string, runId: string): Promise<void> {
    const records = this.detailBuffers.get(runId);
    // The per-item detail sidecar is best-effort, but a swallowed write
    // means a "completed" run can't load its findings — warn rather than discard.
    if (records)
      await this.saveDetail(projectId, runId, records).catch((err: unknown) => {
        this.logger.warn(`${this.logPrefix}:save-detail-failed`, {
          runId,
          error: toErrorMessage(err),
        });
      });
  }

  protected emitProgress(status: RunStatus): void {
    emitRunProgress({ logger: this.logger, runStore: this.runStore }, this.logPrefix, status);
  }

  protected recordFailure(
    status: RunStatus,
    item: { entryId: string; targetLanguage?: string },
    message: string,
    code?: FailureCode,
  ): void {
    recordRunFailure(status, item, message, code);
  }

  /** Persist the run's per-item detail records to the right run-store sidecar. */
  protected abstract saveDetail(
    projectId: string,
    runId: string,
    records: TRecord[],
  ): Promise<void>;
}
