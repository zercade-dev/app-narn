import type { JudgeVerdict } from './judge.js';
import type { LQAIssue, LQAResult } from './lqa.js';
import type { ProviderUsageBilling, PromptOptions } from './module.js';
import type { ReasoningEffort } from './models.js';
import type { BatchGroupingDimension } from './project.js';
import type { TranslationRecord } from './string-entry.js';

/**
 * Status codes for a translation run.
 */
export enum RunStatusCode {
  Pending = 'pending',
  /** Created while another run for the project was in progress; waiting its turn. */
  Queued = 'queued',
  Running = 'running',
  /** Dequeuing of new jobs is suspended; in-flight jobs finish normally. */
  Paused = 'paused',
  Completed = 'completed',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

/**
 * The original translate request of a run. Stored on queued runs so routing
 * can be (re-)computed at dequeue time — module configs and routing rules may
 * have changed between enqueue and start — and so a pending queue survives a
 * server restart.
 */
export interface RunRequest {
  entryIds: string[];
  targetLanguages: string[];
  reTranslate: boolean;
  /**
   * Language whose existing translations are attached to each job as LLM
   * prompt context ("reference translation"). Optional; LLM modules only.
   */
  referenceLanguage?: string;
  /**
   * When present, restricts the run to exactly these (entryId, targetLanguage)
   * pairs instead of the full `entryIds × targetLanguages` cross-product. Used
   * by "retry failed" to re-attempt only the pairs that errored in a prior run.
   */
  pairs?: RunEntryLanguagePair[];
  /**
   * Entry ids whose existing translations ride along as few-shot style
   * examples ("translate these the way I translated those"). Resolved once at
   * run start into per-target-language source → translation pairs and attached
   * to each job as `TranslationJob.examples`. Ids that are unknown, have no
   * usable translation, or overlap `entryIds` are dropped (logged, not an
   * error). Max 10 (enforced at the route and again at resolution).
   */
  exampleEntryIds?: string[];
  /**
   * When true, the translation-memory auto-apply path is skipped for this run:
   * every entry is sent to the model regardless of any stored TM variant. The
   * project's match policy is otherwise unchanged. Absent/false = default
   * behaviour (consult the memory).
   */
  disableMemory?: boolean;
  /**
   * Per-run override for the related-entry batch-grouping dimension. Absent ⇒
   * inherit the project/workspace setting (resolved at run start). Lets the
   * Translate dialog pick grouping for one run without changing the saved config.
   */
  batchGrouping?: BatchGroupingDimension;
  /**
   * Per-run override for the ignore-batch-size-limit toggle. Absent ⇒ inherit
   * the project/workspace setting.
   */
  ignoreBatchSizeLimit?: boolean;
  /**
   * Per-run override of how many entries each provider call holds — the
   * Translate dialog's "Custom" batch-grouping choice. `0` means unlimited:
   * each (module, target language[, model override]) partition is sent as one
   * request. Mutually exclusive with `batchGrouping`/`ignoreBatchSizeLimit` on
   * the wire (the dialog sends one or the other, never both); when present it
   * forces related-entry footprint grouping off for this run regardless of
   * the project/workspace setting.
   */
  customBatchSize?: number;
  /**
   * When true, and the run is routed to two or more distinct local Ollama
   * models, the run processes one model's jobs fully before the next and
   * unloads the previous model from VRAM between phases (only one model
   * resident at a time). No effect when fewer than two distinct local Ollama
   * models are affected. Absent/false = all jobs dispatched together, as usual.
   */
  splitByModel?: boolean;
  /**
   * Freeway-only quality floor for this run (2-4): every job group is planned
   * — and re-validated at dispatch time — at `max(naturalBand, freewayMinTier)`
   * instead of the band its content alone earns, so a re-translation targets a
   * stronger tier rather than re-rolling the one that produced the weak text.
   * Persisted with the request so a queued, parked, or retried run keeps the
   * floor. Ordinary planner semantics apply on top: a group no bucket can serve
   * at the floor defers or blocks like any other hard band, and the degrade
   * relaxation may still settle it one tier lower after the qualified wait.
   * Non-Freeway routing ignores the field.
   */
  freewayMinTier?: number;
}

/** A single (entry, target language) job target within a {@link RunRequest}. */
export interface RunEntryLanguagePair {
  entryId: string;
  targetLanguage: string;
  /**
   * The text the run found for a pair that waits or has failed, `null` if there was
   * none. When the pair gets its next turn, any other text was written in between.
   * Missing in runs of older versions.
   */
  found?: FoundText | null;
}

/** Enough of a stored translation to notice that somebody has written or approved it since. */
export type FoundText = Pick<TranslationRecord, 'timestamp' | 'status'>;

/**
 * Error details for a single item within a translation run.
 */
/** Closed list of reasons a translation attempt or run can fail. */
export const FAILURE_CODES = [
  'auth',
  'rate-limit',
  'timeout',
  'model-unavailable',
  'parse-failure',
  'empty-reply',
  'provider-error',
  'no-route',
  'module-disabled',
  'module-not-found',
  'unknown',
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export function isFailureCode(v: unknown): v is FailureCode {
  return typeof v === 'string' && (FAILURE_CODES as readonly string[]).includes(v);
}

export interface RunErrorEntry {
  /** Classified failure reason; absent on entries recorded before codes existed. */
  code?: FailureCode;
  stringId?: string;
  sourceText?: string;
  targetLang?: string;
  message: string;
  timestamp: number;
  /** See {@link RunEntryLanguagePair.found}. */
  found?: FoundText | null;
}

/**
 * Aggregated usage for one (moduleId, model) pair within a run.
 *
 * All figures are module-reported estimates; `estimatedCostUsd` is present
 * only when a pricing lookup succeeded for `model` — it is NEVER zero-filled
 * for unknown pricing.
 */
export interface RunUsageEntry extends ProviderUsageBilling {
  moduleId: string;
  /** Estimated cost in USD, when per-token pricing is known for `model`. */
  estimatedCostUsd?: number;
  /**
   * Why this usage should have cost nothing: `'freeway'` (routed through the
   * Freeway router) or `'free-model'` (an always-free `:free` model id).
   * Absent = paid. `estimatedCostUsd` still holds the paid-rate figure, but
   * free entries are excluded from the run's `estimatedCostUsd` total.
   */
  free?: 'freeway' | 'free-model';
}

/** Aggregated verdicts of a judge (AI review) run. */
export interface JudgeRunSummary {
  judged: number;
  flagged: number;
  /** Mean of per-item scores (0–100); absent until at least one verdict. */
  averageScore?: number;
  /**
   * Only on a run that was asked to check warnings: how many of them got a
   * usable answer, and how many of those are false alarms.
   */
  warnings?: { checked: number; falseAlarms: number };
}

/** Aggregated findings of a source-language AI review run. */
export interface SourceReviewRunSummary {
  /** Number of source entries reviewed. */
  reviewed: number;
  /** Number of reviewed entries with at least one finding. */
  flagged: number;
  /** Total findings across all reviewed entries. */
  findings: number;
}

/** Aggregated result of an AI glossary-generation run. */
export interface GlossaryGenRunSummary {
  /** Number of distinct source entries analysed. */
  analyzed: number;
  /** Number of glossaries suggested. */
  suggested: number;
}

/**
 * Aggregated result of a Relink-tab AI retranslate run: one job per target
 * language that already had a translation on the relinked-onto entry.
 */
export interface RelinkRetranslateRunSummary {
  /** Number of target-language translations successfully updated. */
  updated: number;
  /** Number of target-language translations that failed to update. */
  failed: number;
}

/**
 * The assistant surface a `chat`-kind run aggregates usage for.
 */
export type ChatKindLabel = 'text-styler' | 'stage-details';

/**
 * Aggregated usage for an AI-assistant chat SESSION (run kind `'chat'`): one
 * run per session, accumulating across turns. Unlike a translation run a chat
 * run is never queued or cancellable — it is upserted as `completed` after each
 * turn finishes streaming, with the turn's tokens folded into `usageByModule`.
 */
export interface ChatRunSummary {
  /** Which assistant produced the session's turns. */
  chatKind: ChatKindLabel;
  /** Module/instance id the turns were sent to (e.g. `anthropic:default`). */
  instanceId: string;
  /** Model id the turns were run against. */
  model: string;
  /** Number of completed chat turns folded into this run so far. */
  turns: number;
}

/** What an agent can change besides translations. Undoing its run leaves that alone. */
export type AgentChange = 'strings' | 'notes' | 'terms' | 'stageDetails' | 'settings' | 'warnings';

/** Whose work a run is: an agent with an API key, or the one on this computer. */
export interface AgentRunSummary {
  /** Id of the API key. A fixed one for the agent on this computer. */
  id: string;
  /** Name of the API key, kept here because a key can be deleted. */
  name?: string;
  /** How many of its texts a person typed and the edit history has, too. */
  edits?: number;
  /** How many texts it approved. They aren't part of the run's `total`. */
  approved?: number;
  /** How much else it changed, only for its person to see. */
  changed?: Partial<Record<AgentChange, number>>;
}

/**
 * Discriminator for a run's kind. Absent (legacy) means a translation run.
 * `judge` reviews existing translations; `source-review` reviews source text;
 * `glossary-gen` suggests glossaries from the source text; `chat` aggregates
 * an AI-assistant chat session's per-turn token usage (never queued/cancellable).
 * `orphan-draft` makes AI drafts for the orphan review and writes no translation.
 * `agent` collects what a person's own agent did; it is completed from the start.
 */
export type RunKind =
  | 'translate'
  | 'judge'
  | 'source-review'
  | 'glossary-gen'
  | 'category-gen'
  | 'relink-retranslate'
  | 'orphan-draft'
  | 'stage-details'
  | 'chat'
  | 'agent';

/**
 * User-facing run "type" surfaced in the Activity tab, derived from {@link RunKind}.
 */
export type RunType =
  | 'translation'
  | 'translation-ai-review'
  | 'source-ai-review'
  | 'glossary-generation'
  | 'category-generation'
  | 'relink-retranslate'
  | 'orphan-ai-draft'
  | 'stage-details-translation'
  | 'agent-translation';

/**
 * Whether a run kind produced translations. Allowlist by design: a run is a
 * translation run only when `kind` is `'translate'` (or absent, for legacy
 * runs persisted before `kind` existed). Every other kind (judge,
 * source-review, glossary-gen, category-gen) is excluded — a blacklist would
 * silently leak any future kind. Shared by the frontend's `isTranslationRun`
 * (`packages/frontend/src/lib/run-kind.ts`) and the server's revert route
 * guard so the two never drift.
 */
export function isTranslationRunKind(kind: RunKind | undefined): boolean {
  return kind === undefined || kind === 'translate';
}

/**
 * Whether a run of this kind persists a `details-<runId>.json` sidecar
 * (entries / chars / previousValues) and therefore supports the Activity
 * tab's "Show details" and "Revert" affordances. Allowlist by design, like
 * {@link isTranslationRunKind}: translation runs (M9), relink-retranslate
 * runs (M30) and agent runs capture details; every other kind does not.
 */
export function hasRunDetailsKind(kind: RunKind | undefined): boolean {
  return isTranslationRunKind(kind) || kind === 'relink-retranslate' || kind === 'agent';
}

/**
 * The later run that has to be reverted before `run`, because it may have
 * written over the same texts. Agent runs never have to wait and nothing waits
 * for them: whatever an agent has saved since stays when an older run is reverted.
 */
export function laterRunToRevertFirst(
  run: RunStatus,
  runs: readonly RunStatus[],
): RunStatus | undefined {
  if (run.kind === 'agent') return undefined;
  return runs.find(
    (other) =>
      other.runId !== run.runId &&
      other.kind !== 'agent' &&
      hasRunDetailsKind(other.kind) &&
      other.status === RunStatusCode.Completed &&
      !other.reverted &&
      other.startedAt > run.startedAt,
  );
}

/** Maps a run's {@link RunKind} to its user-facing {@link RunType}. */
export function runTypeLabel(kind: RunKind | undefined): RunType {
  switch (kind) {
    case 'judge':
      return 'translation-ai-review';
    case 'source-review':
      return 'source-ai-review';
    case 'glossary-gen':
      return 'glossary-generation';
    case 'category-gen':
      return 'category-generation';
    case 'relink-retranslate':
      return 'relink-retranslate';
    case 'orphan-draft':
      return 'orphan-ai-draft';
    case 'stage-details':
      return 'stage-details-translation';
    case 'agent':
      return 'agent-translation';
    default:
      return 'translation';
  }
}

/**
 * One persisted per-(entry, language) verdict from an AI review run. The full
 * list is stored in a `verdicts-<runId>.json` sidecar — kept out of `runs.json`
 * so the hot-path run-progress writes stay small — and surfaced as the
 * disaggregated detail behind the run's average score.
 */
export interface JudgeVerdictRecord extends Omit<JudgeVerdict, 'error' | 'usage'> {
  /**
   * The restored translation text that was actually reviewed, captured at judge
   * time. Lets the AI-review detail render and diff the verdict without
   * re-resolving the live translation — which may have since been edited,
   * re-translated, or removed. Absent on verdicts recorded before this field
   * existed; readers fall back to the live translation then.
   */
  judgedText?: string;
}

/**
 * One captured verbose log line from an AI-review run's judge module — the full
 * prompt/params it sent and the raw model response. Recorded only when the run
 * was started with `verbose` on, stored in a `judge-logs-<runId>.json` sidecar
 * (kept out of `runs.json`), and surfaced behind the AI-review detail dialog so
 * glossary/context issues can be debugged without server console access.
 */
export interface JudgeLogEntry {
  /** Epoch ms when the line was emitted. */
  at: number;
  level: 'info' | 'warn' | 'error';
  /** The log message, e.g. "[anthropic] judge:request" / "judge:response". */
  message: string;
  /**
   * Structured payload behind the message — model/params plus the `system` and
   * `user` prompt on a request, or the raw `text`/usage/finishReason on a
   * response. Credential-redacted before persistence.
   */
  meta?: Record<string, unknown>;
}

/** One translated (entry, target language) within a run's detail sidecar. */
export interface RunDetailEntry {
  entryId: string;
  /** Source-language text of the entry (no category/context). */
  sourceText: string;
  targetLanguage: string;
}

/**
 * A (entry, target language) that was retried within a run, with the number of
 * retry attempts made (429 backoff retries + the LQA `retryWithFeedback` pass).
 */
export interface RunDetailRetry {
  entryId: string;
  sourceText: string;
  targetLanguage: string;
  count: number;
}

/**
 * Character accounting for a run, accumulated across all attempts (retries
 * included). All figures are summed from module-reported {@link import('./module.js').TranslationUsage}.
 */
export interface RunCharTotals {
  /** Input chars including everything — prompt, context, format. */
  inputTotal: number;
  /** Input chars of source text only. */
  inputSource: number;
  /** Output chars including everything — full raw responses. */
  outputTotal: number;
  /** Output chars of the translations actually used (OK results). */
  outputUsed: number;
}

/**
 * The translation record an (entry, target language) held immediately before a
 * translation run overwrote it — captured once per pair, the first time the run
 * persists a result for it (a later LQA-retry re-persist for the same pair does
 * NOT re-capture, so the value is always "before this run touched it at all").
 * `previousValue` is `null` when the pair had no translation before the run
 * (revert then clears the language rather than restoring a record).
 */
export interface RunDetailPreviousValue {
  entryId: string;
  targetLanguage: string;
  previousValue: TranslationRecord | null;
  /** Agent runs only: what the run had replaced here before that, the oldest first. */
  earlier?: (TranslationRecord | null)[];
}

/** A text that an agent approved in its run. */
export interface RunDetailApproval extends RunDetailEntry {
  /** Whether it was waiting for a review before that, and where from. */
  needsReview?: boolean;
  reviewSource?: TranslationRecord['reviewSource'];
}

/**
 * Per-run detail recorded for a translation run. Stored in a
 * `details-<runId>.json` sidecar — kept out of `runs.json` so the hot-path
 * run-progress writes stay small — and surfaced behind the Activity tab's
 * "Show details" affordance. Applies to both batch and single runs.
 */
export interface RunDetails {
  runId: string;
  entries: RunDetailEntry[];
  retries: RunDetailRetry[];
  chars: RunCharTotals;
  /**
   * Snapshot of each affected (entry, target language)'s translation just
   * before this run overwrote it. Absent on runs persisted before revert
   * shipped. Backs the Activity tab's "Revert" action.
   */
  previousValues?: RunDetailPreviousValue[];
  /** Agent runs only: the texts of others that the agent approved. */
  approved?: RunDetailApproval[];
  /**
   * Human-readable "why routed" log for a Freeway-managed run: one line per
   * resolution assignment, reroute, escalation, or quota deferral, in the
   * order they occurred. Absent for runs with no Freeway (`freeway` virtual
   * target) decisions. Surfaced behind the Activity tab's "Show details"
   * affordance alongside the entry/retry log.
   */
  freeway?: string[];
}

/**
 * Core data structure for tracking the progress and history of translation runs.
 */
/**
 * What became of the requests in a repeated-failure group: another model served
 * them, they are parked to be retried, or neither.
 */
export type ProviderFailureRouting = 'rerouted' | 'retrying' | 'none';

/**
 * A provider failure that kept recurring during a run: one group of failures
 * sharing a model and a normalized message. Credentials are scrubbed from
 * `message`, but it is otherwise the provider's text, so it may echo up to 300
 * characters of the source text it was sent.
 */
export interface ProviderFailureNotice {
  /** Stable for the group within the run; lets the client notify once per group. */
  id: string;
  model: string;
  message: string;
  /** Failures so far: one per string per attempt, so a retried string counts again. */
  count: number;
  /** The best outcome any batch in this group has reached. */
  routing: ProviderFailureRouting;
}

/** Why a provider call was slowed or refused. */
export const SLOWDOWN_REASONS = [
  'overloaded',
  'rate-limited',
  'provider-error',
  'timeout',
  'network',
] as const;
export type SlowdownReason = (typeof SLOWDOWN_REASONS)[number];

/** Where a slowdown was seen: the reason, and the module and model when known. */
export interface ProviderSlowdownSource {
  reason: SlowdownReason;
  moduleId?: string;
  model?: string;
}

/** Provider strain observed during a run: retries, their reasons, and any ongoing slowdown. */
export interface ProviderSlowdown {
  /** Set while the provider strains; cleared 30 s after the last strain once a call succeeds or none is in flight. */
  active?: ProviderSlowdownSource & { since: number };
  /** Strained calls seen so far in the run. */
  retries: number;
  byReason: Partial<Record<SlowdownReason, number>>;
  /** The most recent strain event. */
  last: ProviderSlowdownSource;
}

/**
 * A string that failed the quality gate on the first pass and awaits its one
 * corrective attempt. Holds only what is needed to rebuild the correction
 * request later (masking, glossary and credentials are resolved when it runs).
 */
export interface PendingCorrectionRecord {
  entryId: string;
  targetLanguage: string;
  /** The MASKED first-pass output, replayed as the rejected previous attempt. */
  previousText: string;
  /** The restored text this run stored for the pair; the correction applies only while it is still current. */
  writtenText: string;
  /**
   * The text the first pass replaced and its check result, kept only when
   * warnings on it were ignored: they stay ignored if the correction returns
   * that text.
   */
  replaced?: { text: string; lqaResult: LQAResult };
  issues: LQAIssue[];
  moduleId: string;
  modelOverride?: string;
  reasoningEffortOverride?: ReasoningEffort;
  promptOptions?: PromptOptions;
  /** Freeway bucket that served the first pass, with its tier. */
  freewayBucketKey?: string;
  freewayTier?: number;
}

/**
 * One target language's share of a translation run's current attempt. A
 * language is settled once `completed + failed === total`. `needsReview` counts
 * the completed pairs whose final quality-gate verdict failed (no correction
 * possible, the correction was kept, or the corrected text failed again).
 */
export interface LanguageProgress {
  total: number;
  completed: number;
  failed: number;
  needsReview: number;
}

export interface RunStatus {
  runId: string;
  projectId: string;
  /**
   * User id of the tenant whose request created the run (collab attribution).
   * Absent on runs persisted before migration 0024 — treat as owner-created.
   */
  createdBy?: string;
  status: RunStatusCode;
  total: number;
  completed: number;
  failed: number;
  startedAt: number;
  finishedAt?: number;
  errors: RunErrorEntry[];
  /** Why the app (not the person) stopped the run; absent when the run was not stopped by the app. */
  stopCause?: FailureCode;
  /** Per-(module, model) usage aggregation. Additive; absent on legacy runs. */
  usageByModule?: RunUsageEntry[];
  /**
   * Total estimated cost in USD across `usageByModule` entries with known
   * pricing. Absent (not 0) when no entry has a successful pricing lookup.
   */
  estimatedCostUsd?: number;
  /** Original request; present on queued runs (routing re-runs at dequeue). */
  request?: RunRequest;
  /** Discriminates AI-review (judge) and source-review runs from translation runs. Absent = translate. */
  kind?: RunKind;
  /** For judge runs: the translation run being reviewed. */
  sourceRunId?: string;
  /** For judge runs: aggregated verdict summary. */
  judgeSummary?: JudgeRunSummary;
  /** For source-review runs: aggregated findings summary. */
  sourceReviewSummary?: SourceReviewRunSummary;
  /** For glossary-generation runs: aggregated suggestion summary. */
  glossaryGenSummary?: GlossaryGenRunSummary;
  /** For relink-retranslate runs: aggregated per-language update summary. */
  relinkRetranslateSummary?: RelinkRetranslateRunSummary;
  /** For chat-session runs (kind `'chat'`): per-session turn/usage aggregation. */
  chatSummary?: ChatRunSummary;
  /** For agent runs: the key the work was done with. */
  agentSummary?: AgentRunSummary;
  /**
   * For translation runs: average score (0–100) of the most recent completed
   * AI review of this run. Presence means the run was already reviewed.
   */
  aiScore?: number;
  /** Position within the project's pending queue; lower starts first. */
  queuePosition?: number;
  /**
   * For translation runs: true once this run's affected entries have been
   * reverted to their pre-run values. Reverting is one-shot — the Activity
   * tab disables further reverts on a run once this is set.
   */
  reverted?: boolean;
  /** Epoch ms when the run was reverted. Absent unless `reverted` is true. */
  revertedAt?: number;
  /**
   * Only in the run list of a collaborator: somebody else's run, which they
   * can't see, would have to be reverted before this one.
   */
  waitsForOthers?: true;
  /**
   * Set while a translation run is re-attempting strings that failed the
   * quality gate on the first pass (one batched pass at the end of the run).
   * `total` is the strings queued for correction, `done` how many have settled.
   * Absent otherwise.
   */
  correctionPhase?: { total: number; done: number };
  /**
   * For translation runs: progress per target language, keyed by language
   * code. Describes the current dispatch (fresh run, retry or quota resume),
   * set from that dispatch's pairs. Absent on non-translation runs and on runs
   * recorded before it existed.
   */
  languageProgress?: Record<string, LanguageProgress>;
  /**
   * Strings that failed the quality gate and have not had their corrective
   * attempt yet. They are not counted completed until it resolves. Persisted so
   * a parked run keeps them; absent on the run-list summary, which carries
   * `pendingCorrectionCount` instead.
   */
  pendingCorrections?: PendingCorrectionRecord[];
  /** Run-list summary stand-in for `pendingCorrections.length`. */
  pendingCorrectionCount?: number;
  /**
   * Set while the run is paused waiting on the freeway module's shared quota
   * to free up. `resumeAt` is the epoch ms the engine will retry at; `pairs`
   * are the still-pending (entry, target language) jobs. Absent otherwise.
   *
   * `skipReason` is set when the auto-resume declined to re-plan the run even
   * though it was due — today only when the run's session can no longer see any
   * free-tier bucket at all, which would turn every parked pair into a failure.
   * It makes an otherwise silent, indefinitely-parked run explainable in the UI
   * (the run keeps blocking its project's queue meanwhile); cleared the moment
   * the run is actually resumed.
   *
   * `reason` distinguishes a quality decision from provider errors and quota
   * waits. Below-target feedback takes precedence over the other reasons.
   */
  waitingForQuota?: {
    resumeAt: number;
    /** Per-pair feedback floor and ordinary quota retry time, when applicable. */
    pairs: Array<
      RunEntryLanguagePair & {
        belowTargetNeededTier?: number;
        /** The Too slow model this pair's below-target choice would use. */
        belowTargetSlowModelId?: string;
        quotaResumeAt?: number;
        quotaReason?: 'quota' | 'provider-error';
      }
    >;
    /**
     * How many pairs are parked. Equal to `pairs.length` on a FULL record, and
     * the ONLY pair information present on the run-LIST shape: the list served
     * by `GET /api/projects/:projectId/runs` (`RunStore.listRunSummaries`)
     * projects `pairs` away, because a park can hold six figures of pairs and
     * the Activity tab re-polls that list every two seconds. A reader that
     * needs only the size must therefore use `pairCount ?? pairs.length` —
     * never `pairs.length` alone. Absent on a full record and on legacy rows.
     */
    pairCount?: number;
    skipReason?: string;
    reason?: 'quota' | 'provider-error' | 'below-target';
    belowTarget?: {
      strings: number;
      languages: string[];
      bestTier: number;
      neededTier: number;
      bestModelId: string;
      resumeAt: number | null;
      /** Distinct Too slow models among the pending choices; absent when none. */
      slowModelIds?: string[];
    };
  };
  /** The user accepted lower-tier translations for the rest of this run. */
  belowTargetAccepted?: boolean;
  /** Freeway request and provider timing totals, accumulated across resumes. */
  freewayStats?: {
    plannedRequests: number;
    actualRequests: number;
    splits: number;
    moves: Array<{ from: string; to: string; reason: string }>;
    salvagedStrings: number;
    byModel: Record<string, { translateMs: number; strings: number }>;
  };
  /**
   * For translation runs: failures that recurred on one model with one error,
   * at most ten groups. Absent when nothing recurred.
   */
  providerFailureNotices?: ProviderFailureNotice[];
  /** Provider slowdown (overload, rate limit, timeouts) seen during the run. Absent when none. */
  providerSlowdown?: ProviderSlowdown;
}
