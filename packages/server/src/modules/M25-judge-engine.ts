/**
 * M25 — JudgeEngine
 *
 * Report-only LLM-as-judge pass over everything a completed translation run
 * produced. Modeled as a run persisted via the RunStore and executed on M9's JobQueue
 * pattern, so the Runs tab gets progress/cancel/history for free. Verdicts
 * are stored as LQA issues with `checkId: 'llm-judge'` on the entry's
 * existing lqaResults (warning severity — the gate's pass/fail is untouched).
 *
 * The shared run/queue/sidecar/cancel machinery lives in the
 * {@link BackgroundRunEngine} base (M9/run-engine.ts); this subclass keeps only
 * the judge-specific scope, batch body, and persistence.
 */
import {
  FREEWAY_MODULE_ID,
  LLM_JUDGE_CHECK_ID,
  PSEUDO_LANGUAGE_CODE,
  type GlobalConfig,
  type GlossaryTerm,
  type JudgeItem,
  type JudgeChecks,
  type JudgeVerdict,
  type JudgeVerdictRecord,
  type LQAIssue,
  type LQAResult,
  type Project,
  type RunRequest,
  RunStatusCode,
  type RunStatus,
  type RoutingRule,
  type RunEntryLanguagePair,
  type StringEntry,
  type TranslationModule,
  type BatchDispatchOptions,
  type BatchGroupingDimension,
  carryIgnored,
  checkableWarnings,
  hasRunDetailsKind,
  isOptionalVersion,
  openIssues,
  suggestionDropsFormatting,
  projectTargetLanguages,
  effectivePromptOptions,
  isExcludedFromAi,
  runCountingProviderCalls,
  toErrorMessage,
} from '@zercade-dev/narn-shared';
import { router as defaultRouter, type Router } from './M7-router.js';
import {
  moduleRegistry as defaultModuleRegistry,
  type ModuleRegistry,
} from './M6-module-registry.js';
import type { GlobalConfigStore, ProjectStore, RunStore, StringStore } from '../storage/types.js';
import {
  getGlobalConfigStore,
  getGlossaryStore,
  getProjectStore,
  getStringStore,
} from '../storage/registry.js';
import { LQAGate } from './M10-lqa-gate.js';
import { logger as defaultLogger } from './M15-console-logger.js';
import { getCurrentTenant, runWithTenant } from '../storage/pg/tenant-context.js';
import { defaultPricingProvider, type PricingProvider } from './M9/usage-pricing.js';
import {
  selectCapableModule,
  selectFreewayBackgroundModule,
  type ModuleLogFn,
  requestedOrSavedModule,
  savedTuningForRequest,
} from './M9/module-selection.js';
import { FREEWAY_BACKGROUND_RESERVE } from './M32/background-select.js';
import {
  isKeyReplaced,
  markFreewayCredentialBad,
  recordJudgeOutcomes,
  type BucketSourceDeps,
} from './M32/bucket-source.js';
import { batchPayloadChars, createReviewBatchSizer, judgeLengthProxy } from './M32/review-batch.js';
import type { BucketView } from './M32/types.js';
import { isKeyRejection } from './M9/errors.js';
import { classifyFailure } from './M9/failure-code.js';
import {
  BackgroundRunEngine,
  sanitizeLLMText,
  type FreewayBatchBinding,
  type LoggerLike,
} from './M9/run-engine.js';
import { assertRunCapacity } from './M9/run-capacity.js';
import { resolveRoutingRules } from './M9/resolve-routing.js';
import { assertStillWritable } from './M9/still-writable.js';

/**
 * The automatic checks for a version the AI offers, which nobody has stored.
 * The results go to the debug log only: "Quality check failed" would read as if
 * it were about the stored translation.
 */
function createVersionGate(): LQAGate {
  return new LQAGate({
    logger: {
      info: (message, metadata) => defaultLogger.debug(message, metadata),
      warn: (message, metadata) => defaultLogger.debug(message, metadata),
    },
  });
}

/** Items judged per provider call — the default for a non-Freeway module, and
 *  the resolver's own fallback when a Freeway run has no bucket yet. */
const JUDGE_BATCH_SIZE = 10;

const NO_FREE_JUDGE = 'no free-tier model is currently available to judge translations';

export class JudgeNotPossibleError extends Error {
  // 409 by default; a missing source run is a not-found condition (404). Mapped
  // centrally by the error handler.
  readonly statusCode: number;

  constructor(message: string) {
    super(message);
    this.name = 'JudgeNotPossibleError';
    this.statusCode = message === 'source run not found' ? 404 : 409;
  }
}

/**
 * Reconstructs a review scope for a run that has no recorded `request`
 * (legacy runs created before the field was persisted on the direct path).
 * Once the original request is gone the best available approximation of "what
 * this run touched" is every entry, across the project's judgeable target
 * languages — active, minus the source and the synthetic pseudo-test language
 * (`projectTargetLanguages`). `enqueue`'s (entry, language) loop is the
 * authoritative filter — it skips pairs that have no stored translation — so we
 * deliberately leave `entryIds` unfiltered here rather than duplicating that
 * check.
 */
function reconstructScope(project: Project, entries: StringEntry[]): RunRequest {
  const targetLanguages = projectTargetLanguages(project);
  return { entryIds: entries.map((e) => e.id), targetLanguages, reTranslate: false };
}

/**
 * Per-run module/model selection for an AI review, chosen in the AI-review
 * dialog. Both fields are optional; an absent field falls back to the project's
 * `judgeConfig` and then the cheapest judge-capable module.
 */
export interface JudgeOverride {
  moduleId?: string;
  model?: string;
  /** Per-run reasoning-effort override (module config key `reasoningEffort`). */
  reasoningEffort?: string;
  /**
   * When true, the judge module logs the full prompt/params it sends and the
   * raw model response (gated on the AI SDK provider's `verbose` flag). Chosen
   * per-run in the AI-review dialog for debugging; off by default.
   */
  verbose?: boolean;
  /**
   * Language code (LANGUAGE_REGISTRY) the AI writes its findings/explanations
   * in. Chosen per-run in the AI-review dialog. Affects only the natural-language
   * output, never the scoring logic; absent or `'en'` keeps the default English.
   */
  responseLanguage?: string;
  /**
   * Per-run override for related-entry batch grouping. Absent ⇒ the project /
   * workspace setting is used.
   */
  batchGrouping?: BatchGroupingDimension;
  /** Per-run override for the ignore-batch-size-limit toggle. */
  ignoreBatchSizeLimit?: boolean;
  /**
   * Per-run override of how many items each provider call holds. `0` means
   * unlimited (the whole review scope in one call). Mutually exclusive with
   * `batchGrouping`/`ignoreBatchSizeLimit` — the dialog sends one or the other.
   */
  customBatchSize?: number;
  /**
   * When present, restricts the review to exactly these (entryId, targetLanguage)
   * pairs instead of the run's full scope. Used by "retry failed reviews", to
   * check the warnings of one translation, and to review the translations that
   * accepting orphans changed (`routes/orphans.ts`).
   */
  pairs?: RunEntryLanguagePair[];
  /**
   * When present and non-empty, restricts the review to exactly these target
   * languages (a subset of the source run's own scope) instead of every
   * language that run covered. Used by the AI-review dialog's language
   * picker. Absent ⇒ unrestricted (today's behavior). Mutually exclusive in
   * practice with `pairs` (retry-failed sets `pairs`, the dialog sets
   * `languages` — never both).
   */
  languages?: string[];
  /**
   * Opt-in quality checks (typo/grammar/clarity/unsafe), chosen in the
   * AI-review dialog. Attached to every built `JudgeItem` unchanged; see
   * {@link JudgeItem.checks} for what each field does (including
   * `terminology`'s no-op status).
   */
  checks?: JudgeChecks;
  /**
   * When true, every item also carries the open warnings the automatic checks
   * stored for its translation, and the AI says for each whether it is correct.
   * Together with `pairs`, a run without any such warning is refused.
   */
  checkWarnings?: boolean;
}

export type JudgeGlossaryProvider = (
  projectId: string,
  targetLanguage: string,
  entry?: StringEntry,
) => Promise<GlossaryTerm[]>;

export interface JudgeEngineDeps {
  concurrency?: number;
  router?: Router;
  moduleRegistry?: Pick<ModuleRegistry, 'listModules' | 'createWithConfig'>;
  stringStore?: Pick<StringStore, 'load' | 'updateEntry' | 'mutateLqaResult'>;
  projectStore?: Pick<ProjectStore, 'loadProject'>;
  runStore?: RunStore;
  globalConfigStore?: Pick<GlobalConfigStore, 'load'>;
  glossaryProvider?: JudgeGlossaryProvider;
  logger?: LoggerLike;
  pricing?: PricingProvider;
  /** The automatic checks an optional version has to pass. */
  lqaGate?: Pick<LQAGate, 'check'>;
  /** Bucket-source overrides used when a run selects the free-tier target. */
  freeway?: BucketSourceDeps;
}

const defaultGlossaryProvider: JudgeGlossaryProvider = async (projectId, targetLanguage, entry) => {
  const project = await getProjectStore().loadProject(projectId);
  const glossaryIds = entry?.assignedGlossaryIds ?? project.forcedGlossaryIds ?? [];
  return getGlossaryStore().getTermsForLanguage(
    projectId,
    targetLanguage,
    glossaryIds,
    projectTargetLanguages(project),
  );
};

// LLM-produced LQA `detail`/`suggestion` text is sanitized via the shared
// `sanitizeLLMText` (control chars / whitespace) before persisting, but NOT
// truncated: these are the user-facing AI explanation, so capping them cut the
// sentence off mid-way in the review UI. The UI renders the full text
// (expandable when long); see TranslationAiReviewTab.

export class JudgeEngine extends BackgroundRunEngine<JudgeVerdictRecord> {
  protected readonly logPrefix = 'judge';
  private readonly router: Router;
  private readonly moduleRegistry: Pick<ModuleRegistry, 'listModules' | 'createWithConfig'>;
  // Resolve the string store lazily so a later setStringStore() (e.g. per-test
  // injection) is honored even by the module-level singleton — a bare
  // `?? getStringStore()` constructor default would capture the store at import
  // time and defeat the test seam.
  private readonly _stringStore?: Pick<StringStore, 'load' | 'updateEntry' | 'mutateLqaResult'>;
  private get stringStore(): Pick<StringStore, 'load' | 'updateEntry' | 'mutateLqaResult'> {
    return this._stringStore ?? getStringStore();
  }
  // Resolve the project store lazily so a later setProjectStore() (e.g. per-test
  // injection) is honored even by the module-level singleton.
  private readonly _projectStore?: Pick<ProjectStore, 'loadProject'>;
  private get projectStore(): Pick<ProjectStore, 'loadProject'> {
    return this._projectStore ?? getProjectStore();
  }
  // Resolve the global-config store lazily so a later setGlobalConfigStore()
  // (e.g. per-test injection) is honored even by the module-level singleton.
  private readonly _globalConfigStore?: Pick<GlobalConfigStore, 'load'>;
  private get globalConfigStore(): Pick<GlobalConfigStore, 'load'> {
    return this._globalConfigStore ?? getGlobalConfigStore();
  }
  private readonly glossaryProvider: JudgeGlossaryProvider;
  // Built on first use: most reviews never offer a version to check.
  private _lqaGate?: Pick<LQAGate, 'check'>;
  private get lqaGate(): Pick<LQAGate, 'check'> {
    return (this._lqaGate ??= createVersionGate());
  }
  /** Injected Freeway bucket-source overrides (ledger / status / cloud mode). */
  private readonly freewayOverrides: BucketSourceDeps;

  constructor(deps: JudgeEngineDeps = {}) {
    super({
      concurrency: deps.concurrency ?? 2,
      // Raw injected store (tests); the base's lazy getter resolves the live
      // registry store via getRunStore() when this is absent.
      ...(deps.runStore ? { runStore: deps.runStore } : {}),
      logger: deps.logger ?? defaultLogger,
      pricing: deps.pricing ?? defaultPricingProvider,
    });
    this.router = deps.router ?? defaultRouter;
    this.moduleRegistry = deps.moduleRegistry ?? defaultModuleRegistry;
    this._stringStore = deps.stringStore;
    this._projectStore = deps.projectStore;
    this._globalConfigStore = deps.globalConfigStore;
    this.glossaryProvider = deps.glossaryProvider ?? defaultGlossaryProvider;
    this._lqaGate = deps.lqaGate;
    this.freewayOverrides = deps.freeway ?? {};
  }

  protected override async saveDetail(
    projectId: string,
    runId: string,
    records: JudgeVerdictRecord[],
  ): Promise<void> {
    // Flush the verbose log sidecar (best-effort) before the verdict sidecar so
    // both writes complete before the run is reported terminal.
    await this.flushLogs(projectId, runId);
    // Merge-write under the store's per-project write lock rather than a blind
    // full-array overwrite: a suggestVerdict() that landed between an item's
    // judgment and this terminal flush exists only in the stored sidecar, and a
    // plain saveVerdicts would erase it. The in-memory buffer stays
    // authoritative for verdict content; stored suggestions are carried onto
    // buffered records that lack one, and stored-only records (suggestVerdict
    // on an item outside this flush) are kept.
    await this.runStore.updateVerdicts(projectId, runId, (stored) => {
      const key = (r: JudgeVerdictRecord) => `${r.entryId} ${r.targetLanguage}`;
      const storedByKey = new Map(stored.map((r) => [key(r), r]));
      const merged = records.map((rec) => {
        const prior = storedByKey.get(key(rec));
        if (!prior || prior.suggestion === undefined || rec.suggestion !== undefined) return rec;
        return {
          ...rec,
          suggestion: prior.suggestion,
          ...(prior.suggestionDropsFormatting ? { suggestionDropsFormatting: true } : {}),
        };
      });
      const buffered = new Set(records.map(key));
      for (const s of stored) if (!buffered.has(key(s))) merged.push(s);
      return merged;
    });
  }

  /**
   * Picks the judge module/model. Precedence: the per-run `override` (chosen in
   * the AI-review dialog), then the project's `judgeConfig`, then the cheapest
   * enabled judge-capable module. The free-tier target resolves to a concrete
   * bucket instead (see below). Throws JudgeNotPossibleError when nothing can
   * judge.
   */
  private async selectJudgeModule(
    project: Project,
    global: GlobalConfig,
    sessionId: string | undefined,
    override?: JudgeOverride,
    logSink?: ModuleLogFn,
    reserveRequests?: number,
    languages?: readonly string[],
  ): Promise<
    // A union rather than four independent optionals: `deps` is the
    // session-scoped bucket-source context the resolution ran with, and every
    // later ledger read MUST use it rather than the bare overrides (which
    // resolve to `defaultModuleStatus` and report every module disabled). Tying
    // it to `bucketKey` makes narrowing on the bucket prove the deps came with
    // it, so the pairing cannot be dropped without a type error.
    { module: TranslationModule; moduleId: string } & (
      | { bucketKey: string; bucket: BucketView; deps: BucketSourceDeps }
      | { bucketKey?: undefined; bucket?: undefined; deps?: undefined }
    )
  > {
    const requestedId = requestedOrSavedModule(
      override?.moduleId,
      project.judgeConfig,
      this.moduleRegistry,
      sessionId,
    );
    const savedTuning = savedTuningForRequest(override?.moduleId, project.judgeConfig);
    const requestedModel = override?.model ?? savedTuning.model;
    const requestedEffort = override?.reasoningEffort ?? savedTuning.reasoningEffort;
    const options = {
      ...(requestedEffort ? { requestedEffort } : {}),
      ...(override?.verbose ? { verbose: true } : {}),
      ...(logSink ? { logSink } : {}),
      capability: (m: TranslationModule) => typeof m.judgeTranslations === 'function',
      notPossible: (msg: string) => new JudgeNotPossibleError(msg),
      noneAvailableMessage: 'no enabled judge-capable module available',
    };
    if (requestedId === FREEWAY_MODULE_ID) {
      // Resolved at run start, and again — at most once per batch — when a rate
      // limit outlives the retries: the run then hops to whatever bucket is
      // still healthy rather than failing while the pool has capacity. Callers
      // that can bound the run's scope pass the reserve it should fence.
      return selectFreewayBackgroundModule(this.moduleRegistry, project, global, sessionId, {
        ...options,
        deps: this.freewayOverrides,
        ...(reserveRequests !== undefined ? { reserveRequests } : {}),
        ...(languages !== undefined ? { languages } : {}),
        noneAvailableMessage: NO_FREE_JUDGE,
      });
    }
    return selectCapableModule(this.moduleRegistry, project, global, sessionId, {
      ...options,
      requestedFailLabel: `module "${requestedId}" cannot judge translations`,
      ...(requestedId !== undefined ? { requestedId } : {}),
      ...(requestedModel ? { requestedModel } : {}),
    });
  }

  private runOnFreeway(
    projectId: string,
    sessionId: string | undefined,
    project: Project,
    global: GlobalConfig,
  ) {
    return this.freewayRun({
      registry: this.moduleRegistry,
      sessionId,
      overrides: this.freewayOverrides,
      project,
      global,
      loadProject: () => this.projectStore.loadProject(projectId),
      loadGlobal: () => this.globalConfigStore.load(),
    });
  }

  /**
   * Re-routes one (entry, targetLanguage) through M7 to recover the rule's
   * promptOptions (voice/tone guidance) the translation was produced with. M7
   * is pure and cheap. The available-module list is the distinct module ids the
   * given rules reference, shaped as the router expects. `rules` is the review
   * runner's effective routing (owner→project rules, collaborator→their collab
   * doc), resolved ONCE per flow via {@link resolveRoutingRules} and threaded in
   * — never re-resolved per entry.
   */
  private routeEntry(entry: StringEntry, targetLanguage: string, rules: RoutingRule[]) {
    return this.router.route(
      entry,
      targetLanguage,
      rules,
      [...new Set(rules.map((r) => r.moduleId))].map((id) => ({ id })),
    );
  }

  /**
   * Starts an AI-review run, either over everything `sourceRunId` translated
   * or — when `sourceRunId` is absent (the project-scoped "review all
   * translations" route) — over every current entry/language, via the same
   * `reconstructScope` fallback already used for legacy runs with no
   * persisted `request`. Returns the new judge run. Throws
   * JudgeNotPossibleError for unusable source runs, an empty review scope, or
   * when no judge module is available.
   */
  async enqueue(
    projectId: string,
    sourceRunId: string | undefined,
    sessionId: string | undefined,
    override?: JudgeOverride,
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    // Per-tenant run-concurrency cap: refuse before creating the run when the
    // tenant is already at MAX_CONCURRENT_RUNS_PER_TENANT (→ 429). No-op when
    // the cap is unset (single-user/local unchanged).
    await assertRunCapacity(this.runStore);
    const sourceRun = sourceRunId ? await this.runStore.getRun(projectId, sourceRunId) : null;
    if (sourceRunId) {
      if (!sourceRun) throw new JudgeNotPossibleError('source run not found');
      if (!hasRunDetailsKind(sourceRun.kind)) {
        throw new JudgeNotPossibleError('this run wrote no translations');
      }
    }

    // Capture the tenant on the request thread (context active here) so each
    // detached `processBatch` body — scheduled on the JobQueue in `dispatch` and
    // run AFTER this request returns — re-establishes it (each detached run
    // body is its own tenant-context seam) so its run-store/string-store
    // writes stay tenant-scoped.
    const tenant = getCurrentTenant();

    // Set by `selectModule` below, which `enqueueBatched` resolves strictly
    // before it invokes `dispatch`: the free-tier bucket the run spends
    // against, or undefined for an ordinary module.
    let freeway: FreewayBatchBinding | undefined;
    // Builds a batch's re-route: on a rate-limit exhaustion it re-selects, then
    // moves BOTH the run (so batches that start later begin on the new bucket)
    // and that batch's OWN selection copy. Per batch, because a sibling batch
    // between retries must keep dispatching through the module whose bucket its
    // debits are keyed to. Left undefined for an ordinary module.
    let makeFreewayReroute:
      | ((selection: {
          module: TranslationModule;
          moduleId: string;
        }) => () => Promise<FreewayBatchBinding | undefined>)
      | undefined;
    // The run's current selection; each batch copies it when it starts.
    let target: { module: TranslationModule; moduleId: string } | undefined;
    // The bucket the run is currently on, for batch sizing. Set by selectModule
    // and replaced by a mid-run re-route; undefined for non-Freeway runs. The
    // reassignment on a hop is correct future-proofing, not something THIS run
    // currently observes mid-flight: the batch-size resolver below runs once,
    // before dispatch, and every batch is packed from that one result — a hop
    // changes which bucket later batches debit against, never their size.
    let bucket: BucketView | undefined;

    // The reserve the free-tier selector should fence: an ESTIMATE computed
    // before the bucket (and therefore the real per-call size) is known, so
    // this run's own scope, sized at the flat per-call constant, bounds how
    // many provider calls it can make — fenced at the larger of that and the
    // flat default. A char-tight bucket can size batches below that constant,
    // so the run can end up making more calls than this estimate assumed; an
    // exact fence isn't possible this early. A run whose scope is
    // reconstructed from the whole project has no such bound, so the flat
    // fence stands alone.
    const scope = sourceRun?.request;
    const itemsPerCall =
      override?.customBatchSize !== undefined && override.customBatchSize > 0
        ? override.customBatchSize
        : JUDGE_BATCH_SIZE;
    // A pair-restricted run (the retranslate-below-tier action, "retry failed")
    // translated far fewer pairs than its entryIds × targetLanguages product,
    // and `buildItems` reviews exactly those pairs — so size the fence on the
    // same number, or the run fences capacity it can never spend. Without a
    // source run, the requested pairs are the only scope known this early.
    // A source run without a stored request is sized like the whole project.
    const scopePairs = sourceRun && !scope ? undefined : (override?.pairs ?? scope?.pairs);

    // The languages this run will actually review, for the selector's
    // exclude-only language filter. Derived from the SAME scope the reserve is
    // sized from, so a run can never fence one set of pairs and be routed for
    // another. A run without `pairs` whose scope is reconstructed after selection
    // (`reconstructScope` below) has no languages to offer here and is scored
    // neutral, exactly as every background run was before: reordering the run
    // to make them available earlier would be a far larger change than the
    // routing improvement is worth.
    const scopeLanguages = scopePairs?.map((p) => p.targetLanguage) ?? scope?.targetLanguages;
    const judgeLanguages = scopeLanguages
      ? [
          ...new Set(
            scopeLanguages.filter((l) =>
              override?.languages ? override.languages.includes(l) : true,
            ),
          ),
        ]
      : undefined;

    const scopeSize =
      scopePairs?.length ?? (scope && scope.entryIds.length * scope.targetLanguages.length);
    const reserveRequests =
      scopeSize !== undefined
        ? Math.max(FREEWAY_BACKGROUND_RESERVE, Math.ceil(scopeSize / itemsPerCall))
        : undefined;

    // Sized to the bucket the run lands on (known only after `selectModule`,
    // hence the getter), falling back to the flat constant for every
    // non-Freeway module. `judgeLengthProxy` is a LENGTH PROXY for the whole
    // judge payload, never a value that is sent anywhere; it is shared with
    // the per-batch `batchChars` below so sizing and the minute-token
    // projection measure the same payload.
    const sizer = createReviewBatchSizer<JudgeItem>({
      bucket: () => bucket,
      fallbackSize: JUDGE_BATCH_SIZE,
      lengthProxy: judgeLengthProxy,
    });

    return this.enqueueBatched<JudgeItem>({
      projectId,
      loadContext: async () => ({
        project: await this.projectStore.loadProject(projectId),
        global: await this.globalConfigStore.load(),
      }),
      selectModule: async (project, global, logSink) => {
        const selected = await this.selectJudgeModule(
          project,
          global,
          sessionId,
          override,
          logSink,
          reserveRequests,
          judgeLanguages,
        );
        target = { module: selected.module, moduleId: selected.moduleId };
        if (selected.bucketKey !== undefined) {
          const run = this.runOnFreeway(projectId, sessionId, project, global);
          freeway = run.bind(selected);
          bucket = selected.bucket;
          makeFreewayReroute = (selection) => async () => {
            try {
              // The struck bucket is cooled before this runs, so the selector
              // offers a different one (or nothing, and the batch fails).
              const now = await run.settingsNow();
              const next = await this.selectJudgeModule(
                now.project,
                now.global,
                sessionId,
                override,
                logSink,
                reserveRequests,
                judgeLanguages,
              );
              if (next.bucketKey === undefined) return undefined;
              const binding = run.bind(next);
              target = { module: next.module, moduleId: next.moduleId };
              freeway = binding;
              bucket = next.bucket;
              selection.module = next.module;
              selection.moduleId = next.moduleId;
              return binding;
            } catch (err) {
              // Nothing eligible — or the re-selection itself failed (a vault
              // re-lock mid-run, say), which is worth telling apart from a
              // genuinely empty pool. Either way the batch fails as it did
              // before the hop existed.
              this.logger.warn(`${this.logPrefix}:freeway-reroute-select-failed`, {
                projectId,
                error: toErrorMessage(err),
              });
              return undefined;
            }
          };
        }
        return selected;
      },
      buildItems: async (project) => {
        const allEntries = await this.stringStore.load(projectId);
        // Modern runs carry their request; legacy/request-less runs (e.g. created
        // before the field was persisted on the direct path) and the no-run
        // "review all translations" path (sourceRun is null) reconstruct the
        // review scope from the project's entries so AI review still works.
        let scope = sourceRun?.request;
        if (!scope) {
          scope = reconstructScope(project, allEntries);
          // Reconstruction needs something to review; a project with no entries or
          // no judgeable target language yields an empty scope — fail clearly
          // rather than starting an empty run. pseudo-test is not judgeable, so a
          // project whose only other active language is pseudo-test lands here and
          // gets told that rather than "no translations".
          if (scope.entryIds.length === 0 || scope.targetLanguages.length === 0) {
            const pseudoOnly =
              scope.entryIds.length > 0 &&
              scope.targetLanguages.length === 0 &&
              project.activeLanguages.includes(PSEUDO_LANGUAGE_CODE);
            throw new JudgeNotPossibleError(
              pseudoOnly
                ? 'pseudo-test is never AI-reviewed and the project has no other target language'
                : sourceRunId
                  ? 'source run has no recorded request'
                  : 'project has no translations to review',
            );
          }
        }

        // When override.languages is set, restrict to that subset of the run's
        // own target languages (used by the AI-review dialog's language
        // picker); otherwise review every language the run covered.
        const targetLanguages = override?.languages
          ? scope.targetLanguages.filter((l) => override.languages!.includes(l))
          : scope.targetLanguages;

        const wanted = new Set(scope.entryIds);
        // `ignored` entries are excluded from every AI dispatch, judging included.
        const entries = allEntries.filter((e) => wanted.has(e.id) && !isExcludedFromAi(e));
        const entriesById = new Map(entries.map((e) => [e.id, e]));

        // Restrict to exactly these (entry, language) pairs; otherwise the full
        // scope cross-product. Two independent sources, override first: the
        // AI-review dialog's "retry failed" narrows THIS review, while the run's
        // own `request.pairs` records that the run itself only ever translated
        // a subset of its product (the retranslate-below-tier action). Judging
        // the product of a pair-restricted run would write verdicts onto
        // translations that run never touched.
        const pairSource = override?.pairs ?? scope.pairs;
        const pairFilter = pairSource
          ? new Set(pairSource.map((p) => `${p.entryId} ${p.targetLanguage}`))
          : null;

        // Resolve the glossary once per (targetLanguage, glossary-id set) rather
        // than once per (entry, targetLanguage): the default glossaryProvider
        // does its own loadProject + glossary-store query on every call, so the
        // naive per-entry await here was an O(entries × languages) N+1 in the
        // request path. Entries that share the same assigned glossary ids (the
        // common case — most share the project's forcedGlossaryIds) collapse to
        // one resolve per language.
        const glossaryCache = new Map<string, Promise<GlossaryTerm[]>>();
        const glossaryFor = (
          targetLanguage: string,
          entry: StringEntry,
        ): Promise<GlossaryTerm[]> => {
          const ids = entry.assignedGlossaryIds;
          const key =
            ids !== undefined
              ? `${targetLanguage}\0${[...ids].sort().join('\0')}`
              : `${targetLanguage}\0__project__`;
          let cached = glossaryCache.get(key);
          if (!cached) {
            cached = this.glossaryProvider(projectId, targetLanguage, entry);
            glossaryCache.set(key, cached);
          }
          return cached;
        };

        // The review runner's effective routing, resolved once (owner→project
        // rules, collaborator→their collab doc) and threaded into every routeEntry.
        const routingRules = await resolveRoutingRules(project);
        const items: JudgeItem[] = [];
        for (const entry of entries) {
          for (const targetLanguage of targetLanguages) {
            if (targetLanguage === project.sourceLanguage) continue;
            // Pseudo strings are deliberately garbled, so a verdict on one carries
            // no information and no edit can improve it — never judge them, even
            // when the run's own request or the dialog's picker named pseudo-test.
            if (targetLanguage === PSEUDO_LANGUAGE_CODE) continue;
            if (pairFilter && !pairFilter.has(`${entry.id} ${targetLanguage}`)) continue;
            const translatedText = entry.translations[targetLanguage]?.text;
            if (!translatedText) continue;
            const decision = this.routeEntry(entry, targetLanguage, routingRules);
            const glossary = await glossaryFor(targetLanguage, entry);
            const warnings = override?.checkWarnings
              ? checkableWarnings(entry, targetLanguage)
              : [];
            items.push({
              entryId: entry.id,
              targetLanguage,
              sourceText: entry.sourceText,
              translatedText,
              sourceLanguage: project.sourceLanguage,
              context: entry.context,
              promptOptions: effectivePromptOptions(entry, decision.promptOptions),
              glossary,
              ...(override?.responseLanguage
                ? { responseLanguage: override.responseLanguage }
                : {}),
              ...(override?.checks ? { checks: override.checks } : {}),
              ...(warnings.length > 0 ? { warnings } : {}),
            });
          }
        }
        if (override?.checkWarnings && override.pairs && !items.some((item) => item.warnings)) {
          throw new JudgeNotPossibleError('this translation has no warnings to check');
        }
        await assertStillWritable(
          projectId,
          items.map((item) => item.targetLanguage),
        );
        return { items, entriesById };
      },
      summary: {
        kind: 'judge',
        ...(sourceRunId ? { sourceRunId } : {}),
        judgeSummary: {
          judged: 0,
          flagged: 0,
          ...(override?.checkWarnings ? { warnings: { checked: 0, falseAlarms: 0 } } : {}),
        },
      },
      batchSize: sizer.resolve,
      // A bucket-sized batch is already final: the provider must send it whole
      // rather than re-chunking it at its own judge cap, which would turn one
      // planned free-tier request into several (and the ledger, debiting once
      // per engine batch, would under-count them).
      batchesPreSized: sizer.bucketSized,
      // Per-run override (AI-review dialog) → project → workspace → none.
      ...(override?.batchGrouping !== undefined
        ? { batchGroupingOverride: override.batchGrouping }
        : {}),
      ...(override?.ignoreBatchSizeLimit !== undefined
        ? { ignoreBatchSizeLimitOverride: override.ignoreBatchSizeLimit }
        : {}),
      ...(override?.customBatchSize !== undefined
        ? { customBatchSizeOverride: override.customBatchSize }
        : {}),
      dispatch: ({
        runId,
        project,
        module,
        moduleId,
        entriesById,
        records,
        batches,
        dispatchOptions,
      }) => {
        // Mean score needs the sum; keep it engine-side and derive averageScore.
        let scoreSum = 0;
        for (const batch of batches) {
          const body = () => {
            // Read when the batch actually starts (so it begins on whatever
            // bucket the run is on by then) and COPIED, so this batch's module
            // and its debited bucket only ever move together — a sibling's hop
            // cannot swap the module out from under it mid-retry.
            // `selectModule` always sets `target`; the fallback keeps this
            // independent of that ordering.
            const selection = target ? { ...target } : { module, moduleId };
            return this.processBatch(
              runId,
              projectId,
              project,
              selection,
              batch,
              entriesById,
              records,
              {
                addScore: (score: number) => {
                  scoreSum += score;
                },
                scoreTotal: () => scoreSum,
              },
              dispatchOptions,
              freeway,
              makeFreewayReroute?.(selection),
            );
          };
          this.queue.add(runId, tenant ? () => runWithTenant(tenant, body) : body);
        }
      },
    });
  }

  /**
   * Re-runs the judge on only the (entry, language) pairs that failed in a prior
   * terminal judge run. Extracts failed (entry, language) pairs from the run's
   * `errors[]` (deduplicating by stringId+targetLang), then re-enqueues a fresh
   * judge run scoped to those pairs against the original `sourceRunId`. A run
   * doesn't keep its settings, so the caller names the reply language again.
   * Returns null when the run is missing, non-judge/non-terminal (Running, Paused,
   * or Queued), or has no extractable failed pairs.
   */
  async retryFailed(
    projectId: string,
    judgeRunId: string,
    sessionId: string | undefined,
    options: Pick<JudgeOverride, 'responseLanguage'> = {},
  ): Promise<{ runId: string; total: number; status: RunStatusCode } | null> {
    const run = this.runs.get(judgeRunId) ?? (await this.runStore.getRun(projectId, judgeRunId));
    if (!run || run.kind !== 'judge' || !run.sourceRunId) return null;

    if (
      run.status === RunStatusCode.Running ||
      run.status === RunStatusCode.Paused ||
      run.status === RunStatusCode.Queued
    ) {
      return null;
    }

    const seen = new Set<string>();
    const pairs: RunEntryLanguagePair[] = [];
    for (const err of run.errors) {
      if (!err.stringId || !err.targetLang) continue;
      const key = `${err.stringId} ${err.targetLang}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ entryId: err.stringId, targetLanguage: err.targetLang });
    }
    if (pairs.length === 0) return null;

    return this.enqueue(projectId, run.sourceRunId, sessionId, { pairs, ...options });
  }

  /**
   * On-demand single-item judge that ALWAYS produces a suggestion.
   *
   * Backs the "Generate suggestion" action: re-runs the judge module on one
   * (entry, targetLanguage) with the forced-suggestion prompt variant, then
   * persists the resulting suggestion onto the run's stored verdict (replacing
   * the matching record's `suggestion`) and returns the updated record.
   *
   * Synchronous (not queued) — it judges exactly one item — so the caller gets
   * the updated verdict back directly. Throws JudgeNotPossibleError when the
   * run/entry/translation is missing or no judge module is available.
   */
  async suggestVerdict(
    projectId: string,
    runId: string,
    entryId: string,
    targetLanguage: string,
    sessionId: string | undefined,
    instructions?: string,
  ): Promise<JudgeVerdictRecord> {
    const run = await this.runStore.getRun(projectId, runId);
    if (!run || run.kind !== 'judge') throw new JudgeNotPossibleError('judge run not found');

    const project = await this.projectStore.loadProject(projectId);
    const global = await this.globalConfigStore.load();
    // Verbose re-request: the per-run verbose choice isn't persisted
    // anywhere except its effect — the judge-logs sidecar. A run started
    // verbose has lines there; tee this single-item call into the same
    // sidecar and force the module verbose, mirroring the batch path.
    const priorLogs = await this.runStore.getJudgeLogs(projectId, runId);
    const runWasVerbose = priorLogs.length > 0;
    const { logSink, logs } = this.buildLogSink();
    // Held whole rather than destructured: `bucketKey` and `deps` are
    // correlated by the return type, and pulling them into separate consts
    // discards that — the debit below would then compile with a missing deps
    // object, which is the failure this pairing exists to prevent.
    const selected = await this.selectJudgeModule(
      project,
      global,
      sessionId,
      runWasVerbose ? { verbose: true } : undefined,
      runWasVerbose ? logSink : undefined,
    );
    const { module, moduleId } = selected;

    const entries = await this.stringStore.load(projectId);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry) throw new JudgeNotPossibleError('entry not found');
    // `ignored` entries are excluded from every AI dispatch — this on-demand
    // single-item judge call is one, same as the batch path above.
    if (isExcludedFromAi(entry))
      throw new JudgeNotPossibleError(entry.ignored ? 'entry is ignored' : 'entry is orphaned');
    const translatedText = entry.translations[targetLanguage]?.text;
    if (!translatedText) throw new JudgeNotPossibleError('entry has no translation to review');

    // Recover the rule's promptOptions the translation was produced with, the
    // same way `enqueue` does, so the forced suggestion respects voice/tone.
    // This tenant's effective routing (owner→project, collaborator→collab doc).
    const routingRules = await resolveRoutingRules(project);
    const decision = this.routeEntry(entry, targetLanguage, routingRules);
    const glossary = await this.glossaryProvider(projectId, targetLanguage, entry);
    // Another optional version has to avoid the warnings as well, so the AI must
    // know them. Its answers to them are not used: the stored ones stay.
    const stored = (await this.runStore.getVerdicts(projectId, runId)).find(
      (r) => r.entryId === entryId && r.targetLanguage === targetLanguage,
    );
    const isOptional = stored !== undefined && isOptionalVersion(stored);
    const warnings = isOptional ? checkableWarnings(entry, targetLanguage) : [];
    const item: JudgeItem = {
      entryId,
      targetLanguage,
      sourceText: entry.sourceText,
      translatedText,
      sourceLanguage: project.sourceLanguage,
      context: entry.context,
      promptOptions: effectivePromptOptions(entry, decision.promptOptions),
      glossary,
      forceSuggestion: true,
      ...(instructions ? { userGuidance: instructions } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    };

    // The bucket this suggestion spends against, resolved once so the success
    // and failure debits below cannot name different targets.
    const spendAgainst =
      selected.bucketKey !== undefined
        ? this.runOnFreeway(projectId, sessionId, project, global).bind(selected)
        : undefined;
    const heldKey = spendAgainst?.deps.keyOf?.(spendAgainst.moduleId);
    const noteIfRejected = async (failure: unknown): Promise<void> => {
      if (!spendAgainst || !isKeyRejection(failure)) return;
      const { moduleId: sender, deps } = spendAgainst;
      if (!isKeyReplaced(heldKey, deps.keyOf?.(sender))) {
        await markFreewayCredentialBad(sender, deps);
      }
    };
    let isWithheld = false;
    let verdicts;
    // Captured via onSettled so the catch below can see it too: a call that
    // throws rejects the whole runCountingProviderCalls promise, and the count
    // has to escape that rejection some way other than the (unreachable, on a
    // throw) return value.
    let calls = 0;
    try {
      // Counted, not assumed: one judgeTranslations() call can make several
      // provider requests when the provider layer retries or splits, and the
      // ledger has to debit what was actually spent — against the run's
      // bucket, when this single-item judge is running on the free-tier
      // target.
      const outcome = await runCountingProviderCalls(
        () => module.judgeTranslations!([item]),
        (settledCalls) => {
          calls = settledCalls;
        },
        // The provider layer can wait before a request or repeat it, and by then
        // the key can be billed.
        spendAgainst && {
          mayCall: async () => {
            isWithheld ||= !(await this.mayStillSend(spendAgainst, heldKey));
            return !isWithheld;
          },
        },
      );
      const usages = outcome.result.map((v) => v.usage);
      verdicts = outcome.result;
      if (!isWithheld || calls > 0) {
        await this.recordFreewayDispatch(spendAgainst, usages, outcome.calls);
      }
    } catch (err) {
      // Same rule as every other Freeway dispatch: a suggestion that spent N
      // requests and then threw debits those N, and one that counted zero
      // still debits `recordDispatch`'s floor of 1 — a module dispatching
      // through its own provider SDK rather than the AI SDK's guarded fetch
      // (Copilot, DeepL) never reaches the counting seam, so zero is silence,
      // not proof of an unspent request. `verdicts === undefined` is what
      // keeps this from double-debiting an attempt the success path above
      // already recorded. Empty usages: a call that threw reported no
      // token/char tallies to fold.
      if (verdicts === undefined) await this.recordFreewayDispatch(spendAgainst, [], calls);
      await noteIfRejected(err);
      throw err;
    } finally {
      if (runWasVerbose && logs.length > 0) {
        await this.runStore
          .saveJudgeLogs(projectId, runId, [...priorLogs, ...logs])
          .catch((err: unknown) => {
            this.logger.warn('judge:suggest-save-logs-failed', {
              runId,
              error: toErrorMessage(err),
            });
          });
      }
    }
    const verdict = verdicts[0];
    if (isWithheld && verdict?.error) throw new JudgeNotPossibleError(NO_FREE_JUDGE);
    if (verdict?.error) await noteIfRejected(verdict.error);
    if (!verdict || verdict.error || verdict.suggestion === undefined) {
      throw new JudgeNotPossibleError(
        verdict?.error ?? 'judge did not return a suggestion for this item',
      );
    }
    this.logger.info('judge:suggest-done', { runId, moduleId, entryId, targetLanguage });

    // Persist the generated suggestion onto the stored verdict: under the
    // store's per-project write lock, replace the matching record's suggestion
    // (creating one if the verdict somehow isn't present) in one atomic
    // read-modify-write, so a concurrent regenerate / judge flush can't clobber
    // this write.
    const suggestion = sanitizeLLMText(verdict.suggestion);
    const dropsFormatting = suggestionDropsFormatting(translatedText, suggestion);
    // No-op suggestion: the model echoed the current translation (it judged it
    // already optimal, despite being forced to return something). Persisting it
    // would inflate the pending-suggestion count and render as an already-applied
    // suggestion. Instead persist the verdict WITHOUT a suggestion and return it
    // so the client can tell the reviewer "no change suggested". An optional
    // version stored before stays: nothing speaks against it.
    const noChange = suggestion.trim() === translatedText.trim();
    // An optional version is offered as one without a warning. Refusing a new
    // one that has some keeps the one stored before.
    if (
      !noChange &&
      isOptional &&
      !(await this.passesChecks(project, entry, targetLanguage, suggestion, glossary))
    ) {
      throw new JudgeNotPossibleError('the automatic checks do not accept the new version');
    }
    let result!: JudgeVerdictRecord;
    await this.runStore.updateVerdicts(projectId, runId, (records) => {
      const idx = records.findIndex(
        (r) => r.entryId === entryId && r.targetLanguage === targetLanguage,
      );
      const base: JudgeVerdictRecord =
        idx >= 0
          ? records[idx]
          : {
              entryId,
              targetLanguage,
              verdict: verdict.verdict,
              score: verdict.score,
              issues: verdict.issues.map((i) => ({
                type: i.type,
                detail: sanitizeLLMText(i.detail),
              })),
              judgedText: translatedText,
            };
      const kept = noChange && isOptionalVersion(base) ? base : undefined;
      const nextSuggestion = noChange ? kept?.suggestion : suggestion;
      const nextDropsFormatting = noChange ? kept?.suggestionDropsFormatting : dropsFormatting;
      // Rebuild the record so a regenerated clean suggestion clears a stale
      // formatting flag left by a prior one (rather than carrying it forward).
      const next: JudgeVerdictRecord = {
        entryId: base.entryId,
        targetLanguage: base.targetLanguage,
        verdict: base.verdict,
        score: base.score,
        issues: base.issues,
        ...(nextSuggestion !== undefined ? { suggestion: nextSuggestion } : {}),
        ...(base.judgedText !== undefined ? { judgedText: base.judgedText } : {}),
        ...(nextDropsFormatting ? { suggestionDropsFormatting: true } : {}),
        ...(base.warnings ? { warnings: base.warnings } : {}),
      };
      if (idx >= 0) records[idx] = next;
      else records.push(next);
      result = next;
      return records;
    });
    if (noChange) {
      this.logger.info('judge:suggest-no-change', { runId, moduleId, entryId, targetLanguage });
    }
    return result;
  }

  /**
   * Removes the stored suggestion (and its formatting flag) from a run's
   * verdict — the persisted counterpart of the UI's "discard suggestion".
   * Pure stored-data edit: no module call, so no vault/session needed.
   * Throws JudgeNotPossibleError when the run isn't a judge run or the
   * (entry, language) verdict doesn't exist.
   */
  async discardSuggestion(
    projectId: string,
    runId: string,
    entryId: string,
    targetLanguage: string,
  ): Promise<JudgeVerdictRecord> {
    const run = await this.runStore.getRun(projectId, runId);
    if (!run || run.kind !== 'judge') throw new JudgeNotPossibleError('judge run not found');
    // Atomic read-modify-write under the store's per-project write lock; a
    // missing verdict throws inside the mutator, rolling the tx back (no write).
    let updated!: JudgeVerdictRecord;
    await this.runStore.updateVerdicts(projectId, runId, (records) => {
      const idx = records.findIndex(
        (r) => r.entryId === entryId && r.targetLanguage === targetLanguage,
      );
      if (idx < 0) throw new JudgeNotPossibleError('verdict not found');
      const { suggestion: _suggestion, suggestionDropsFormatting: _flag, ...rest } = records[idx];
      updated = { ...rest };
      records[idx] = updated;
      return records;
    });
    this.logger.info('judge:suggestion-discarded', { runId, entryId, targetLanguage });
    return updated;
  }

  /**
   * True when the automatic checks would leave no open issue on `text` if it
   * were stored as this entry's translation. False when they can't run. The
   * project and the glossary are the ones the caller has loaded for the review.
   */
  private async passesChecks(
    project: Project,
    entry: StringEntry,
    language: string,
    text: string,
    glossaryTerms: GlossaryTerm[] = [],
  ): Promise<boolean> {
    try {
      const fresh = await this.lqaGate.check(entry, text, language, { project, glossaryTerms });
      // Storing a text keeps its ignored warnings ignored, so they don't count here.
      const result = carryIgnored(entry.lqaResults[language], fresh);
      return openIssues({ ...entry, lqaResults: { [language]: result } }, language).length === 0;
    } catch (err) {
      this.logger.warn('judge:version-check-failed', {
        entryId: entry.id,
        targetLanguage: language,
        error: toErrorMessage(err),
      });
      return false;
    }
  }

  /**
   * Drops an optional version that the automatic checks don't accept. The AI is
   * asked for one without a warning, but doesn't always return one. Everything
   * else about the verdict stays, and a correction is never dropped.
   */
  private async withCheckedVersion(
    project: Project,
    entry: StringEntry,
    verdict: JudgeVerdict,
    glossary?: GlossaryTerm[],
  ): Promise<JudgeVerdict> {
    if (!verdict.suggestion || !isOptionalVersion(verdict)) return verdict;
    // Checked as it is stored and applied later.
    const text = sanitizeLLMText(verdict.suggestion);
    if (await this.passesChecks(project, entry, verdict.targetLanguage, text, glossary)) {
      return verdict;
    }
    const { suggestion: _suggestion, suggestionDropsFormatting: _flag, ...rest } = verdict;
    return rest;
  }

  private async processBatch(
    runId: string,
    projectId: string,
    project: Project,
    /** Held by reference: a mid-run re-route replaces the module in place. */
    selection: { module: TranslationModule; moduleId: string },
    batch: JudgeItem[],
    entriesById: Map<string, StringEntry>,
    verdictRecords: JudgeVerdictRecord[],
    scores: { addScore: (score: number) => void; scoreTotal: () => number },
    dispatchOptions?: BatchDispatchOptions,
    freeway?: FreewayBatchBinding,
    freewayReroute?: () => Promise<FreewayBatchBinding | undefined>,
  ): Promise<void> {
    // What was sent for each pair. The verdict record carries the exact (restored)
    // text it was judged against forward — the live translation may change or
    // vanish before the AI-review detail is opened.
    const itemByPair = new Map(
      batch.map((item) => [`${item.entryId}::${item.targetLanguage}`, item]),
    );

    // Judge outcomes for THIS batch, grouped by the bucket that produced each
    // translation. Flushed via onBatchSettled below — never from onComplete,
    // which BackgroundRunEngine only invokes once the WHOLE RUN is terminal
    // (the last batch to finish), so a per-batch map read there would see only
    // that one batch's outcomes and silently drop every other batch's.
    // onBatchSettled fires once per batch, inside the settled-drain bracket
    // and before finalizeTerminal can throw it away — see its doc comment in
    // M9/run-engine.ts. A fold per verdict would also be one ledger
    // read-modify-write per item, which this batches against too.
    const judgeOutcomes = new Map<string, Array<{ language: string; score: number }>>();
    // The bucket actually serving THIS batch right now — starts as the bucket
    // selection ran with, and follows a mid-batch re-route (freewayReroute
    // below) the instant it completes, since a hop always finishes before any
    // onResult for the batch it hopped. Comparing against this, not the
    // dispatch-time `freeway` binding, is what keeps the self-judgment skip
    // correct across a hop: after a re-route this batch's items were produced
    // by the NEW bucket, not the one `freeway` was captured from.
    let servingKey = freeway?.bucketKey;

    // Only a free-tier-bound batch has an answer to a typed 429 — the bucket
    // cool and the one re-route hop below — so only it asks the provider layer
    // to surface one instead of flattening it into per-item error verdicts.
    const callOptions: BatchDispatchOptions | undefined = freeway
      ? { ...dispatchOptions, surfaceTypedErrors: true }
      : dispatchOptions;

    await this.runBatchWithUsage<JudgeItem, JudgeVerdict>({
      runId,
      moduleId: selection.moduleId,
      batch,
      dispatchOptions: callOptions,
      call: (signal, items) => selection.module.judgeTranslations!(items, signal, callOptions),
      // What this batch costs the bucket's minute-token budget, measured with
      // the same proxy the sizer sized it with.
      batchChars: (items) => batchPayloadChars(items, judgeLengthProxy),
      failureKey: (item) => item,
      usageOf: (verdict) => verdict.usage,
      ...(freeway ? { freeway } : {}),
      ...(freewayReroute
        ? {
            freewayReroute: async () => {
              const next = await freewayReroute();
              if (next) servingKey = next.bucketKey;
              return next;
            },
          }
        : {}),
      onComplete: (s) => this.stampSourceRun(s),
      onBatchSettled: async () => {
        const now = Date.now();
        for (const [producedBy, outcomes] of judgeOutcomes) {
          // Best-effort, like every other stats fold: a failed write self-heals
          // on the next run rather than failing a completed review.
          await recordJudgeOutcomes(producedBy, now, outcomes, this.freewayOverrides).catch(
            () => undefined,
          );
        }
      },
      onResult: async (answer, status) => {
        if (answer.error) {
          this.recordFailure(status, answer, answer.error, classifyFailure(answer.error));
          return;
        }
        const entry = entriesById.get(answer.entryId);
        if (!entry) {
          this.recordFailure(status, answer, 'entry not found', 'unknown');
          return;
        }
        const item = itemByPair.get(`${answer.entryId}::${answer.targetLanguage}`);
        const verdict = await this.withCheckedVersion(project, entry, answer, item?.glossary);
        try {
          await this.persistVerdict(projectId, entry, verdict, item?.translatedText);
        } catch (err) {
          this.recordFailure(
            status,
            verdict,
            err instanceof Error ? err.message : `${err}`,
            'unknown',
          );
          return;
        }
        status.completed++;
        const summary = (status.judgeSummary ??= { judged: 0, flagged: 0 });
        summary.judged++;
        if (verdict.verdict === 'fail' || verdict.issues.length > 0) summary.flagged++;
        for (const { correct } of verdict.warnings ?? []) {
          if (correct === undefined) continue;
          const counts = (summary.warnings ??= { checked: 0, falseAlarms: 0 });
          counts.checked++;
          if (!correct) counts.falseAlarms++;
        }
        scores.addScore(verdict.score);
        // Teach the router what this verdict says about the model that
        // PRODUCED the translation — not the one that judged it. Skipped
        // when the record carries no serving bucket (non-Freeway, manual,
        // imported, or a trivial-matcher/TM short circuit that never reached
        // a provider), and skipped when the producing bucket IS the bucket
        // serving THIS batch right now (`servingKey`, hop included — see
        // above): a model grading its own output is not independent evidence,
        // and folding it would close a loop between the score that routed
        // this run and the score this run writes.
        const producedBy = entry.translations[verdict.targetLanguage]?.freewayBucketKey;
        if (producedBy !== undefined && producedBy !== servingKey) {
          const list = judgeOutcomes.get(producedBy) ?? [];
          list.push({ language: verdict.targetLanguage, score: verdict.score });
          judgeOutcomes.set(producedBy, list);
        }
        summary.averageScore = Math.round(scores.scoreTotal() / summary.judged);
        const judgedText = item?.translatedText;
        verdictRecords.push({
          entryId: verdict.entryId,
          targetLanguage: verdict.targetLanguage,
          verdict: verdict.verdict,
          score: verdict.score,
          issues: verdict.issues.map((i) => ({ type: i.type, detail: sanitizeLLMText(i.detail) })),
          ...(verdict.suggestion ? { suggestion: sanitizeLLMText(verdict.suggestion) } : {}),
          ...(verdict.suggestionDropsFormatting ? { suggestionDropsFormatting: true } : {}),
          ...(judgedText !== undefined ? { judgedText } : {}),
          ...(verdict.warnings
            ? {
                warnings: verdict.warnings.map((w) => ({
                  ...w,
                  ...(w.reason !== undefined ? { reason: sanitizeLLMText(w.reason) } : {}),
                })),
              }
            : {}),
        });
        this.logger.info('judge:done', {
          runId,
          entryId: verdict.entryId,
          targetLanguage: verdict.targetLanguage,
          verdict: verdict.verdict,
          score: verdict.score,
        });
      },
    });
  }

  /**
   * Writes the completed review's average score onto the reviewed translation
   * run (`aiScore`), so the Runs tab can show the run was already reviewed.
   * Best-effort: a vanished source run or a failed write never fails the
   * judge run itself.
   */
  private async stampSourceRun(status: RunStatus): Promise<void> {
    const score = status.judgeSummary?.averageScore;
    if (!status.sourceRunId || score === undefined) return;
    try {
      const sourceRun = await this.runStore.getRun(status.projectId, status.sourceRunId);
      if (!sourceRun) return;
      // An agent run can get more texts during the review, which it hasn't seen.
      if ((sourceRun.finishedAt ?? 0) > status.startedAt) return;
      sourceRun.aiScore = score;
      await this.runStore.updateRun(status.projectId, sourceRun);
    } catch (err) {
      this.logger.warn('judge:source-run-stamp-failed', {
        runId: status.runId,
        sourceRunId: status.sourceRunId,
        error: err instanceof Error ? err.message : `${err}`,
      });
    }
  }

  /**
   * Replaces previous llm-judge issues for the (entry, language) pair with
   * the new verdict's issues. Warning severity only — the judge is
   * report-only in v1 and never flips the gate's pass/fail. A text that has
   * changed since it was sent keeps what is stored for it.
   */
  private async persistVerdict(
    projectId: string,
    entry: StringEntry,
    verdict: JudgeVerdict,
    judgedText?: string,
  ): Promise<void> {
    // Read-modify-write ONLY the judged language's verdict under the store's
    // write lock, basing the merge on the FRESH stored verdict (`current`), not
    // the run-start `entry` snapshot. Siblings were already safe (single-key
    // write), but the SAME language would be reverted if a concurrent
    // translation re-gated it (new E/L pass/overflow) mid-judge — basing on the
    // stale snapshot dropped that. `mutateLqaResult` hands us the current
    // per-language result so the judge issues append to it instead.
    const persisted = await this.stringStore.mutateLqaResult(
      projectId,
      entry.id,
      verdict.targetLanguage,
      (current, { translations }) => {
        if (translations[verdict.targetLanguage]?.text !== judgedText) return undefined;
        const base: LQAResult = current ?? {
          passed: true,
          issues: [],
          overflow: false,
          overflowRatio: 0,
        };
        const issues: LQAIssue[] = base.issues.filter((i) => i.checkId !== LLM_JUDGE_CHECK_ID);
        for (const issue of verdict.issues) {
          issues.push({
            type: `judge-${issue.type}`,
            detail: sanitizeLLMText(issue.detail),
            checkId: LLM_JUDGE_CHECK_ID,
            severity: 'warning',
          });
        }
        if (verdict.suggestion && verdict.verdict === 'fail') {
          issues.push({
            type: 'judge-suggestion',
            detail: sanitizeLLMText(verdict.suggestion),
            checkId: LLM_JUDGE_CHECK_ID,
            severity: 'warning',
          });
        }
        // A finding the judge repeats word for word stays ignored.
        return carryIgnored(base, { ...base, issues });
      },
    );
    // Keep the in-memory snapshot consistent for any later language of the same
    // entry in this batch — mirror the persisted per-language result.
    entry.lqaResults = persisted.lqaResults;
  }
}

export const judgeEngine = new JudgeEngine();
