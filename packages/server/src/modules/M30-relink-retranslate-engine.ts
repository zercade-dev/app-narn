/**
 * M30 — RelinkRetranslateEngine
 *
 * Relink tab: after a relink merges an orphan's translations onto a
 * live target entry, the target's OWN source text usually differs slightly
 * from the orphan's (that's why the orphan existed — a CSV re-import edited
 * the source and produced a new entry id, orphaning the old one). This engine
 * optionally asks an LLM to bring each already-existing target-language
 * translation back in sync with that edit: given the orphan's OLD source text
 * and the target's NEW source text as a before/after reference, it asks the
 * model to replicate whatever changed between them onto each translation.
 *
 * Reuses the module's standard `translate()` capability rather than a bespoke
 * provider method — the before/after diff instruction rides in
 * `TranslationJob.taskInstruction`, which every LLM module's prompt builder
 * (same-language, mixed-target, and copilot) renders as a trusted `Task:`
 * line whenever every job of the call carries the identical value (true
 * here — see `buildEditTransferContext`, which builds ONE shared string for
 * every job of an entry's call); non-LLM modules ignore `taskInstruction`, so
 * the module selection below restricts to modules exposing `retryWithFeedback`
 * (the AI SDK provider layer's marker for "this module reads context/history",
 * absent on classical-MT/QA modules like deepl/pseudo).
 *
 * The instruction asks for a minimal edit of each existing translation, and
 * the result is measured against it: a reply that rewrote far more than the
 * source edit needed is still stored, with a warning on its quality verdict.
 *
 * Modeled as a run persisted via the RunStore so it shows up in the Activity
 * tab with progress/cancel/history/cost for free, exactly like M25/M26/M28/M29
 * — all extend the shared {@link BackgroundRunEngine} base (M9/run-engine.ts).
 * Shape follows M26 SourceReviewEngine most closely (uses the shared
 * `enqueueBatched`/`runBatchWithUsage` orchestration). One run covers one or
 * more entries × their translated languages (optionally narrowed per entry),
 * and each entry goes to the provider as ONE call (`customBatchSizeOverride: 0`
 * hands over a single batch, which `dispatch` splits by entry), so the model
 * sees every language's before/after edit-transfer for that entry at once,
 * under that entry's own instruction, rather than split across chunked
 * requests.
 */
import {
  type BatchDispatchOptions,
  type GlobalConfig,
  type GlossaryTerm,
  type LQAIssue,
  type LQAResult,
  type Project,
  type RunCharTotals,
  type RunDetailEntry,
  type RunDetailPreviousValue,
  type RunDetails,
  type RunEntryLanguagePair,
  type StringEntry,
  type TranslationJob,
  type TranslationModule,
  type TranslationResult,
  PSEUDO_LANGUAGE_CODE,
  RunStatusCode,
  editRatio,
  isExcludedFromAi,
  toErrorMessage,
} from '@zercade-dev/narn-shared';
import {
  moduleRegistry as defaultModuleRegistry,
  type ModuleRegistry,
} from './M6-module-registry.js';
import type {
  GlobalConfigStore,
  ProjectStore,
  RelinkRetranslateRecord,
  RunStore,
  StringStore,
} from '../storage/types.js';
import { getGlobalConfigStore, getProjectStore, getStringStore } from '../storage/registry.js';
import { getCurrentTenant, runWithTenant } from '../storage/pg/tenant-context.js';
import { logger as defaultLogger } from './M15-console-logger.js';
import { type LQAGate, lqaGate } from './M10-lqa-gate.js';
import {
  type MaskOptions,
  type MaskPlan,
  maskApprovedForMemory,
  maskDiagnosticsToIssues,
  maskText,
  restoreFinal,
  verifyMaskedTranslation,
} from './M17-translation-masker.js';
import { defaultPricingProvider, type PricingProvider } from './M9/usage-pricing.js';
import { selectCapableModule, type ModuleLogFn } from './M9/module-selection.js';
import { BackgroundRunEngine, type LoggerLike } from './M9/run-engine.js';
import { classifyFailure } from './M9/failure-code.js';
import { assertRunCapacity } from './M9/run-capacity.js';

export class RelinkRetranslateNotPossibleError extends Error {
  readonly statusCode = 409;

  constructor(message: string) {
    super(message);
    this.name = 'RelinkRetranslateNotPossibleError';
  }
}

export interface RelinkRetranslateRequest {
  /** The relink target entry — already carries the merged translations. */
  entryId: string;
  /** The orphan's source text before the edit (the "before" reference). */
  oldSourceText: string;
  /**
   * The orphan's translations by language, captured BEFORE the relink
   * persisted (the true previous-source translations). Optional for
   * back-compat; without it the prompt lists only the entry's current texts.
   */
  previousTranslations?: Record<string, string>;
  /**
   * The target entry's translations by language captured BEFORE the relink
   * merged the orphan's texts in. Optional; defaults to the post-merge texts.
   */
  currentTranslations?: Record<string, string>;
  /**
   * When present, only these languages are retranslated: those of them the
   * entry already has a translation for, never the pseudo-test language.
   * Absent: every translated language.
   */
  languages?: string[];
  /** Explicit module selection; otherwise the cheapest AI-capable module. */
  moduleId?: string;
  /** Per-run model override. */
  model?: string;
  /** Per-run reasoning-effort override (falls back to the module config's effort). */
  reasoningEffort?: string;
  /** When true, capture the module's prompt/response log to a sidecar. */
  verbose?: boolean;
}

/** The request fields that pick the run's module; one module serves the whole run. */
type RelinkModuleOptions = Pick<
  RelinkRetranslateRequest,
  'moduleId' | 'model' | 'reasoningEffort' | 'verbose'
>;

interface RelinkRetranslateItem {
  /** Index within the batch (kept for parity with the other item shapes). */
  i: number;
  entryId: string;
  targetLanguage: string;
}

/**
 * Per-run accumulator behind the standard `details-<runId>.json` sidecar
 * (the same shape M9 persists — entries, char totals, previousValues — so the
 * Activity tab's "Show details" and "Revert" work identically for relink
 * runs). Populated during the run, flushed and dropped in {@link saveDetail}.
 * Retries stay empty: relink has no LQA retry pass, and batch-level 429
 * retries are not per-pair. `pairKeys` dedupes per (entry, language) in case
 * a split-retry re-delivers a result for an already-recorded pair.
 */
interface RelinkDetailsAcc {
  pairKeys: Set<string>;
  entries: RunDetailEntry[];
  previousValues: RunDetailPreviousValue[];
  chars: RunCharTotals;
}

/** The strings a relink run puts in front of the model. */
interface RelinkPromptTexts {
  /** The orphan's source text before the edit (the "before" reference). */
  oldSourceText: string;
  /** The target entry's own source text (the "after"), and every job's source. */
  newSourceText: string;
  /** Orphan-entry translations by language (the PREVIOUS source's), pre-relink. */
  previousTranslations: Record<string, string>;
  /** Target-entry translations by language as stored when the run was prepared. */
  currentTranslations: Record<string, string>;
}

/**
 * Builds the before/after edit-transfer instruction carried on each
 * TranslationJob's `taskInstruction` — the engine-authored, trusted-`Task:`-
 * line channel (see that field's doc comment; this is its canonical use),
 * rather than the untrusted per-item `context`, so it needs no new provider
 * method.
 *
 * ONE shared string for ALL of the entry's jobs, carrying every language's
 * data, for two reasons:
 * - Every prompt builder renders `taskInstruction` as the `Task:` line ONLY
 *   when every job of the call carries the IDENTICAL value (`hasUniformTask`
 *   in prompt-builder.ts) — a per-language string would fail that check and
 *   silently drop the instruction for every language in the batch, not just
 *   some.
 * - With `empty-only` relinks the post-merge text is NOT necessarily the
 *   previous-source translation (a kept current text was mislabeled as
 *   "from the PREVIOUS source"). The orphan's own translations — captured by
 *   the route BEFORE the relink persists — are the true previous-source
 *   reference, and the target's pre-relink texts are the current state.
 *
 * The closing rules ask for a minimal edit: the existing translation is the
 * base, its tone and wording are authoritative, and only what the source edit
 * requires may change. A model can ignore them, so results are also measured
 * (see {@link largeRewriteWarning}).
 */
function buildEditTransferContext(opts: RelinkPromptTexts): string {
  const previous = Object.keys(opts.previousTranslations).length
    ? `Translations of the PREVIOUS source, by language: ${JSON.stringify(opts.previousTranslations)}. `
    : '';
  return (
    `The source text for this string was edited. Previous source: ${JSON.stringify(opts.oldSourceText)}. ` +
    `New source: ${JSON.stringify(opts.newSourceText)}. ` +
    previous +
    `Translations currently stored on the entry, by language: ${JSON.stringify(opts.currentTranslations)}. ` +
    `For each requested target language, take that language's existing translation as the base (its ` +
    `PREVIOUS-source translation when one is listed) and edit it minimally so it matches the new source. ` +
    `The base translation's tone, register, terminology, word choice, word order and intent are ` +
    `authoritative: keep them. Change only what the source edit requires — the changed values, and the ` +
    `grammar those changes force, such as plural or agreement forms. You may also fix an unambiguous ` +
    `spelling or punctuation error in the base; nothing else. Never rephrase, reorder, substitute ` +
    `synonyms, or translate the sentence again from scratch. Return the updated translation only.`
  );
}

/**
 * Rewrite check thresholds. A minimal edit moves a translation about as much
 * as the edit moved the source, plus what the grammar forces; a result whose
 * character edit ratio from its base translation exceeds the larger of
 * `REWRITE_FLOOR` and `REWRITE_FACTOR` times the source's own ratio carries a
 * {@link largeRewriteWarning}.
 */
export const REWRITE_FLOOR = 0.35;
/** See {@link REWRITE_FLOOR}. */
export const REWRITE_FACTOR = 3;

/** Check id of the rewrite warning, which this engine adds rather than the LQA pipeline. */
const MINIMAL_EDIT_CHECK_ID = 'relink-minimal-edit';

/**
 * The warning for a result that rewrote far more of its base translation than
 * the source edit needed (`sourceRatio` is the old → new source edit ratio),
 * or undefined when it did not or there is no base to compare with. Both texts
 * are unmasked, as stored.
 */
function largeRewriteWarning(
  base: string,
  translatedText: string,
  sourceRatio: number,
): LQAIssue | undefined {
  if (!base) return undefined;
  const limit = Math.max(REWRITE_FLOOR, REWRITE_FACTOR * sourceRatio);
  if (editRatio(base, translatedText) <= limit) return undefined;
  return {
    type: 'large-rewrite',
    checkId: MINIMAL_EDIT_CHECK_ID,
    severity: 'warning',
    detail:
      'The AI changed much more of this translation than the source edit needed; compare it with the previous version.',
  };
}

/**
 * The languages one request retranslates: those the entry already has a
 * translation for, narrowed to `request.languages` when given. A row marked as
 * not needing translation has nothing to retranslate, and neither has one
 * excluded from every AI dispatch (ignored, or orphaned). The synthetic
 * pseudo-test language is bound two-way to the free pseudo module (M7's
 * carve-out), and this engine dispatches through the ONE module `selectModule`
 * resolved rather than routing per language, so it drops pseudo-test itself —
 * up front, keeping the items, the run's `total` and its persisted scope
 * aligned with the languages it actually retranslates. The project's language
 * list is deliberately not consulted: a translation whose language the project
 * no longer lists still came from the source text that was edited.
 */
function retranslateLanguages(entry: StringEntry, only: string[] | undefined): string[] {
  if (entry.needsTranslation === false || isExcludedFromAi(entry)) return [];
  const wanted = only ? new Set(only) : undefined;
  return Object.entries(entry.translations)
    .filter(
      ([lang, rec]) =>
        !!rec?.text && lang !== PSEUDO_LANGUAGE_CODE && (!wanted || wanted.has(lang)),
    )
    .map(([lang]) => lang);
}

/** Splits items into one batch per entry, keeping first-seen order. */
function groupByEntry(items: RelinkRetranslateItem[]): Map<string, RelinkRetranslateItem[]> {
  const byEntry = new Map<string, RelinkRetranslateItem[]>();
  for (const item of items) {
    const batch = byEntry.get(item.entryId);
    if (batch) batch.push(item);
    else byEntry.set(item.entryId, [item]);
  }
  return byEntry;
}

/**
 * `maskText`'s term list and `restoreFinal`'s glossary lookup are always empty
 * here: a `{g:N}` token restores to a PER-LANGUAGE term translation, while one
 * relink run dispatches a SINGLE masked source text covering every language of
 * the entry, so constant terms are deliberately left unmasked.
 */
const NO_CONSTANT_TERMS: GlossaryTerm[] = [];
const NO_GLOSSARY_BY_ID = new Map<string, GlossaryTerm>();

/** Applies `mask` to every language's text, or null as soon as one cannot be masked. */
function maskByLanguage(
  byLanguage: Record<string, string>,
  mask: (text: string) => string | null,
): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [language, text] of Object.entries(byLanguage)) {
    const masked = mask(text);
    if (masked === null) return null;
    out[language] = masked;
  }
  return out;
}

interface RelinkMasking {
  /** The new source's mask plan — what every reply is verified and restored against. */
  plan: MaskPlan;
  /** The prompt texts, all re-expressed in `plan`'s tokens. */
  texts: RelinkPromptTexts;
}

/**
 * Re-expresses every string the run shows the model — the source each job
 * carries plus the before/after texts quoted in the shared `Task:` line — in
 * ONE mask plan, so the reply comes back in that plan's tokens and
 * `verifyMaskedTranslation` can hold it to the source's placeholder inventory,
 * the way M9 does around its own `module.translate` calls.
 *
 * All of them or none. The Task line quotes the same strings the jobs carry, so
 * a half-masked prompt would show one variable in two spellings and the model
 * would answer in the unmasked one — failing mask integrity for every language.
 * `maskApprovedForMemory` re-numbers a text's tokens onto the source plan and
 * returns null when its placeholder multiset differs from the source's, which a
 * source edit that adds or drops a placeholder legitimately does; any such text
 * gives up masking for the whole batch, which then dispatches verbatim.
 */
function buildRelinkMasking(
  texts: RelinkPromptTexts,
  opts: MaskOptions = {},
): RelinkMasking | null {
  const { masked, plan } = maskText(texts.newSourceText, NO_CONSTANT_TERMS, opts);
  const underPlan = (text: string): string | null => {
    const remapped = maskApprovedForMemory(texts.newSourceText, text, NO_CONSTANT_TERMS, opts);
    return remapped ? remapped.maskedTranslation : null;
  };
  const oldSourceText = underPlan(texts.oldSourceText);
  const previousTranslations = maskByLanguage(texts.previousTranslations, underPlan);
  const currentTranslations = maskByLanguage(texts.currentTranslations, underPlan);
  if (oldSourceText === null || !previousTranslations || !currentTranslations) return null;
  return {
    plan,
    texts: { oldSourceText, newSourceText: masked, previousTranslations, currentTranslations },
  };
}

/**
 * Computes the LQA verdict for one (entry, targetLanguage) pair right after its
 * translation text changes; `extraIssues` carries the run's mask diagnostics,
 * which the project's mask-integrity setting governs. The engine then appends
 * its own rewrite warning to the returned verdict and persists it — unlike
 * M9's `LqaGate`, which persists inside the gate — so no project check setting
 * can drop that warning. Without a fresh verdict, a stale one computed against
 * the PRE-retranslate text (e.g. a number-parity finding whose flagged number
 * was only in the old text) would keep being shown against text it no longer
 * describes, since `setTranslation` alone never touches `lqaResults`. The class
 * defaults this to a no-op that returns no verdict — unit tests instantiate
 * the engine directly with mock stores and don't need a database — while the
 * exported singleton below wires M10 through {@link createRelinkLqaGate}.
 */
export type RelinkLqaGate = (
  entry: StringEntry,
  translatedText: string,
  projectId: string,
  targetLanguage: string,
  extraIssues: LQAIssue[],
) => Promise<LQAResult | undefined>;

/**
 * The production gate: M10's pipeline for one language, with the run's mask
 * diagnostics passed through as `extraIssues`. `gate` is injectable so a test
 * can run the real pipeline without a database.
 */
export function createRelinkLqaGate(gate: Pick<LQAGate, 'check'> = lqaGate): RelinkLqaGate {
  return (entry, translatedText, projectId, targetLanguage, extraIssues) =>
    gate.check(entry, translatedText, targetLanguage, { projectId, extraIssues });
}

export interface RelinkRetranslateEngineDeps {
  concurrency?: number;
  moduleRegistry?: Pick<ModuleRegistry, 'listModules' | 'createWithConfig'>;
  stringStore?: Pick<StringStore, 'getById' | 'setTranslation' | 'updateEntry'>;
  projectStore?: Pick<ProjectStore, 'loadProject'>;
  runStore?: RunStore;
  globalConfigStore?: Pick<GlobalConfigStore, 'load'>;
  logger?: LoggerLike;
  pricing?: PricingProvider;
  lqaGate?: RelinkLqaGate;
}

export class RelinkRetranslateEngine extends BackgroundRunEngine<RelinkRetranslateRecord> {
  protected readonly logPrefix = 'relink-retranslate';
  private readonly details = new Map<string, RelinkDetailsAcc>();
  private readonly moduleRegistry: Pick<ModuleRegistry, 'listModules' | 'createWithConfig'>;
  // Resolve dependent stores lazily so a later per-test injection is honored
  // even by the module-level singleton — a bare `?? getXStore()` constructor
  // default would capture the store at import time and defeat the test seam.
  private readonly _stringStore?: Pick<StringStore, 'getById' | 'setTranslation' | 'updateEntry'>;
  private get stringStore(): Pick<StringStore, 'getById' | 'setTranslation' | 'updateEntry'> {
    return this._stringStore ?? getStringStore();
  }
  private readonly _projectStore?: Pick<ProjectStore, 'loadProject'>;
  private get projectStore(): Pick<ProjectStore, 'loadProject'> {
    return this._projectStore ?? getProjectStore();
  }
  private readonly _globalConfigStore?: Pick<GlobalConfigStore, 'load'>;
  private get globalConfigStore(): Pick<GlobalConfigStore, 'load'> {
    return this._globalConfigStore ?? getGlobalConfigStore();
  }
  // No-op by default (mirrors M9's `defaultLqaGate`) — the exported singleton
  // below overrides this with the real M10 check; the engine persists the
  // verdict itself.
  private readonly lqaGate: RelinkLqaGate;

  constructor(deps: RelinkRetranslateEngineDeps = {}) {
    super({
      concurrency: deps.concurrency ?? 2,
      ...(deps.runStore ? { runStore: deps.runStore } : {}),
      logger: deps.logger ?? defaultLogger,
      pricing: deps.pricing ?? defaultPricingProvider,
    });
    this.moduleRegistry = deps.moduleRegistry ?? defaultModuleRegistry;
    this.lqaGate = deps.lqaGate ?? (async () => undefined);
    this._stringStore = deps.stringStore;
    this._projectStore = deps.projectStore;
    this._globalConfigStore = deps.globalConfigStore;
  }

  protected override async saveDetail(
    projectId: string,
    runId: string,
    records: RelinkRetranslateRecord[],
  ): Promise<void> {
    await this.flushLogs(projectId, runId);
    await this.runStore.saveRelinkRetranslate(projectId, runId, records);
    const acc = this.details.get(runId);
    this.details.delete(runId);
    if (!acc) return;
    const detail: RunDetails = {
      runId,
      entries: acc.entries,
      retries: [],
      chars: acc.chars,
      previousValues: acc.previousValues,
    };
    // Best-effort like M9: a failed detail write never fails the run.
    await this.runStore.saveRunDetails(projectId, runId, detail).catch((err: unknown) => {
      this.logger.warn(`${this.logPrefix}:details-save-failed`, {
        runId,
        error: toErrorMessage(err),
      });
    });
  }

  /**
   * Picks the retranslate module/model. Precedence: an explicit request
   * override, then the cheapest enabled module capable of `retryWithFeedback`
   * (the AI SDK provider layer's marker for "reads context", present on every
   * LLM module and absent on classical-MT/QA modules). Throws
   * RelinkRetranslateNotPossibleError when nothing qualifies.
   */
  private selectModule(
    project: Project,
    global: GlobalConfig,
    sessionId: string | undefined,
    options: RelinkModuleOptions,
    logSink?: ModuleLogFn,
  ): { module: TranslationModule; moduleId: string } {
    return selectCapableModule(this.moduleRegistry, project, global, sessionId, {
      ...(options.moduleId !== undefined ? { requestedId: options.moduleId } : {}),
      ...(options.model ? { requestedModel: options.model } : {}),
      ...(options.reasoningEffort ? { requestedEffort: options.reasoningEffort } : {}),
      ...(options.verbose ? { verbose: true } : {}),
      ...(logSink ? { logSink } : {}),
      capability: (m) => typeof m.retryWithFeedback === 'function',
      notPossible: (msg) => new RelinkRetranslateNotPossibleError(msg),
      requestedFailLabel: `module "${options.moduleId}" cannot AI-retranslate`,
      noneAvailableMessage: 'no enabled AI-capable module available to retranslate',
    });
  }

  /**
   * Whether a run could start for this project right now: true when an enabled
   * module can AI-retranslate, i.e. the selection a run makes when no module
   * is requested would succeed. Builds no run. Never throws for "no capable
   * module"; any other failure (a missing project, say) propagates.
   */
  async canRetranslate(projectId: string, sessionId: string | undefined): Promise<boolean> {
    const project = await this.projectStore.loadProject(projectId);
    const global = await this.globalConfigStore.load();
    try {
      this.selectModule(project, global, sessionId, {});
      return true;
    } catch (err) {
      if (err instanceof RelinkRetranslateNotPossibleError) return false;
      throw err;
    }
  }

  /**
   * Starts a retranslate run for one relinked entry over every language it
   * already has a translation for (narrowed by `request.languages`). Resolves
   * immediately with the new run id; the provider call runs on the queue. An
   * entry with nothing to retranslate still gets a run, Completed at once with
   * no items.
   */
  async enqueue(
    projectId: string,
    request: RelinkRetranslateRequest,
    sessionId?: string,
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    return this.enqueueRequests(projectId, [request], sessionId, 'complete');
  }

  /**
   * Starts ONE retranslate run over several entries, each with its own
   * edit-transfer context and language filter, and each sent as its own
   * provider call (a prompt builder renders `taskInstruction` only when every
   * job of the call carries the same value). One module serves the whole run,
   * selected with the FIRST request's module options, so callers pass the same
   * options on every request. A request whose entry has nothing to retranslate
   * contributes nothing; when no request contributes anything this throws
   * RelinkRetranslateNotPossibleError('nothing to retranslate') before any run
   * is created.
   */
  async enqueueMany(
    projectId: string,
    requests: RelinkRetranslateRequest[],
    sessionId?: string,
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    return this.enqueueRequests(projectId, requests, sessionId, 'reject');
  }

  /**
   * Behind both {@link enqueue} and {@link enqueueMany}, which differ only in
   * what an empty scope does: `complete` starts a run that is Completed at once
   * with no items, `reject` throws before creating one.
   */
  private async enqueueRequests(
    projectId: string,
    requests: RelinkRetranslateRequest[],
    sessionId: string | undefined,
    emptyScope: 'complete' | 'reject',
  ): Promise<{ runId: string; total: number; status: RunStatusCode }> {
    // Per-tenant run-concurrency cap: refuse before creating the run when the
    // tenant is already at MAX_CONCURRENT_RUNS_PER_TENANT.
    await assertRunCapacity(this.runStore);
    // Capture the tenant on the request thread so the detached batch bodies
    // (scheduled on the JobQueue, run AFTER this request returns) re-establish
    // it and their run-store/string-store writes stay tenant-scoped.
    const tenant = getCurrentTenant();

    // Resolved once, up front, so the run's persisted `request` scope (read
    // back by AI review — M25 JudgeEngine.enqueue) matches exactly the
    // (entry, language) pairs this run retranslates, instead of JudgeEngine
    // falling back to a whole-project scope reconstruction.
    const requestsByEntry = new Map<string, RelinkRetranslateRequest>();
    const entriesById = new Map<string, StringEntry>();
    const items: RelinkRetranslateItem[] = [];
    for (const request of requests) {
      const entry = await this.stringStore.getById(projectId, request.entryId);
      // Two requests for one entry would put two different edit-transfer
      // contexts on one entry's provider call.
      if (requestsByEntry.has(entry.id)) {
        throw new Error(`relink retranslate: entry ${entry.id} appears in more than one request`);
      }
      requestsByEntry.set(entry.id, request);
      entriesById.set(entry.id, entry);
      retranslateLanguages(entry, request.languages).forEach((targetLanguage, i) => {
        items.push({ i, entryId: entry.id, targetLanguage });
      });
    }
    if (items.length === 0 && emptyScope === 'reject') {
      throw new RelinkRetranslateNotPossibleError('nothing to retranslate');
    }
    // The pairs are recorded too: across several entries the entryIds ×
    // targetLanguages product includes pairs this run never touched, and AI
    // review judges exactly the recorded pairs when they are present.
    const pairs: RunEntryLanguagePair[] = items.map(({ entryId, targetLanguage }) => ({
      entryId,
      targetLanguage,
    }));
    const entryIds = [...new Set(items.map((item) => item.entryId))];
    const targetLanguages = [...new Set(items.map((item) => item.targetLanguage))];

    // Captured by `buildItems` below (enqueueBatched calls it with the project
    // it already loaded via `loadContext`) so `dispatch`/`processBatch` can
    // read `sourceLanguage` without a second `loadProject` call per batch —
    // `enqueueBatched` resolves `buildItems` strictly before invoking `dispatch`.
    let loadedProject!: Project;

    return this.enqueueBatched<RelinkRetranslateItem>({
      projectId,
      loadContext: async () => ({
        project: await this.projectStore.loadProject(projectId),
        global: await this.globalConfigStore.load(),
      }),
      selectModule: (project, global, logSink) =>
        this.selectModule(project, global, sessionId, requests[0] ?? {}, logSink),
      buildItems: async (project) => {
        loadedProject = project;
        return { items, entriesById };
      },
      summary: {
        kind: 'relink-retranslate',
        relinkRetranslateSummary: { updated: 0, failed: 0 },
        request: { entryIds, targetLanguages, reTranslate: false, pairs },
      },
      // One provider request per entry: the model updates an entry's languages
      // most consistently when it sees its whole edit-transfer at once, and a
      // call can carry only one entry's instruction. `0` = the enqueueBatched
      // "single batch, ignoreSizeLimit" mode: one packed batch, which `dispatch`
      // splits by entry, AND dispatchOptions.ignoreSizeLimit so the provider
      // layer's translate() never re-chunks an entry's call at maxBatchSize (a
      // multi-language call then takes the mixed-target structured-output
      // schema in one go).
      batchSize: 1, // unused — customBatchSizeOverride wins; kept for the options type
      customBatchSizeOverride: 0,
      dispatch: ({ runId, module, moduleId, records, batches, dispatchOptions }) => {
        this.details.set(runId, {
          pairKeys: new Set(),
          entries: [],
          previousValues: [],
          chars: { inputTotal: 0, inputSource: 0, outputTotal: 0, outputUsed: 0 },
        });
        const project = loadedProject;
        const batchesByEntry = groupByEntry(batches.flat());
        for (const [entryId, request] of requestsByEntry) {
          const batch = batchesByEntry.get(entryId);
          // An entry with nothing to retranslate has no batch.
          if (!batch) continue;
          const body = () =>
            this.processBatch(
              runId,
              projectId,
              module,
              moduleId,
              batch,
              request,
              project,
              entriesById,
              records,
              dispatchOptions,
            );
          this.queue.add(runId, tenant ? () => runWithTenant(tenant, body) : body);
        }
      },
    });
  }

  private async processBatch(
    runId: string,
    projectId: string,
    module: TranslationModule,
    moduleId: string,
    batch: RelinkRetranslateItem[],
    request: RelinkRetranslateRequest,
    project: Project,
    entriesById: Map<string, StringEntry>,
    records: RelinkRetranslateRecord[],
    dispatchOptions: BatchDispatchOptions | undefined,
  ): Promise<void> {
    const entry = entriesById.get(request.entryId);
    const oldTextByLanguage = new Map(
      batch.map((item) => [
        item.targetLanguage,
        entry?.translations[item.targetLanguage]?.text ?? '',
      ]),
    );

    // One context string shared by every job (see buildEditTransferContext).
    // Fallbacks when the route didn't capture pre-relink snapshots: current
    // texts default to the post-merge entry state, previous texts to empty.
    const currentTranslations =
      request.currentTranslations ??
      Object.fromEntries(
        Object.entries(entry?.translations ?? {}).flatMap(([lang, rec]) =>
          rec?.text ? [[lang, rec.text]] : [],
        ),
      );
    const sourceText = entry?.sourceText ?? '';
    const rawTexts: RelinkPromptTexts = {
      oldSourceText: request.oldSourceText,
      newSourceText: sourceText,
      previousTranslations: request.previousTranslations ?? {},
      currentTranslations,
    };
    // Null when the prompt cannot be masked coherently — see buildRelinkMasking.
    const masking = buildRelinkMasking(rawTexts, {
      runtimePlaceholders: entry?.collection === 'client',
    });
    const promptTexts = masking?.texts ?? rawTexts;
    const context = buildEditTransferContext(promptTexts);
    // How much the source edit moved the source — the yardstick for how much
    // each translation may move (see largeRewriteWarning).
    const sourceRatio = editRatio(request.oldSourceText, sourceText);

    await this.runBatchWithUsage<RelinkRetranslateItem, TranslationResult>({
      runId,
      moduleId,
      batch,
      dispatchOptions,
      call: (signal) => {
        const jobs: TranslationJob[] = batch.map((item) => ({
          entryId: item.entryId,
          sourceText: promptTexts.newSourceText,
          sourceLanguage: project.sourceLanguage,
          targetLanguage: item.targetLanguage,
          taskInstruction: context,
        }));
        return module.translate(jobs, signal, dispatchOptions);
      },
      failureKey: (item) => ({ entryId: item.entryId, targetLanguage: item.targetLanguage }),
      usageOf: (result) => result.usage,
      onResult: async (result, status) => {
        const acc = this.details.get(runId);
        if (acc && result.usage) {
          acc.chars.inputTotal += result.usage.promptChars ?? 0;
          acc.chars.inputSource += result.usage.sourceChars ?? 0;
          acc.chars.outputTotal += result.usage.responseChars ?? 0;
          acc.chars.outputUsed += result.usage.outputChars ?? 0;
        }
        const oldText = oldTextByLanguage.get(result.targetLanguage) ?? '';
        if (result.error || !result.translatedText) {
          const message = result.error ?? 'empty translation result';
          this.recordFailure(
            status,
            { entryId: result.entryId, targetLanguage: result.targetLanguage },
            message,
            classifyFailure(result.error ?? message),
          );
          const summary = (status.relinkRetranslateSummary ??= { updated: 0, failed: 0 });
          summary.failed++;
          records.push({
            entryId: result.entryId,
            targetLanguage: result.targetLanguage,
            oldText,
            newText: '',
            error: message,
          });
          return;
        }
        // Hold the reply to the source's placeholder inventory and unmask it
        // before it is persisted, exactly as M9 does with its own module
        // results. This engine has no retry pass, so a mask-broken reply is
        // persisted carrying a blocking `mask-integrity` verdict rather than
        // being re-asked.
        const maskIssues = masking
          ? maskDiagnosticsToIssues(verifyMaskedTranslation(result.translatedText, masking.plan))
          : [];
        if (maskIssues.length > 0) {
          this.logger.warn('relink-retranslate:mask-mismatch', {
            runId,
            entryId: result.entryId,
            targetLanguage: result.targetLanguage,
            moduleId,
            issues: maskIssues.map((issue) => issue.detail),
          });
        }
        const translatedText = masking
          ? restoreFinal(
              sourceText,
              result.translatedText,
              masking.plan,
              NO_GLOSSARY_BY_ID,
              result.targetLanguage,
            )
          : result.translatedText;
        // The rewrite check compares the stored (unmasked) texts. It is skipped
        // when the reply already failed mask integrity: a dropped or extra
        // placeholder inflates the ratio by itself, and the blocking mask issue
        // already reports it.
        const base =
          request.previousTranslations?.[result.targetLanguage] ||
          currentTranslations[result.targetLanguage] ||
          oldText;
        const rewriteWarning =
          maskIssues.length === 0
            ? largeRewriteWarning(base, translatedText, sourceRatio)
            : undefined;
        const pairKey = `${result.entryId}\0${result.targetLanguage}`;
        if (acc && !acc.pairKeys.has(pairKey)) {
          acc.pairKeys.add(pairKey);
          acc.previousValues.push({
            entryId: result.entryId,
            targetLanguage: result.targetLanguage,
            previousValue: entry?.translations[result.targetLanguage] ?? null,
          });
          acc.entries.push({
            entryId: result.entryId,
            sourceText,
            targetLanguage: result.targetLanguage,
          });
        }
        try {
          // No `freewayTier` stamp here: `selectModule` above calls
          // `selectCapableModule` directly with no `requestedId === FREEWAY_MODULE_ID`
          // branch (unlike M25/M26/M29), so this engine can never resolve a
          // Freeway bucket — `moduleId` is always a real registered module id.
          await this.stringStore.setTranslation(projectId, result.entryId, result.targetLanguage, {
            text: translatedText,
            status: 'translated',
            moduleId,
            timestamp: Date.now(),
            needsReview: true,
            runId,
          });
          // Recompute this language's LQA verdict against the text that was
          // just written — see the RelinkLqaGate doc comment above — and
          // persist it with the rewrite warning appended. A warning never
          // changes `passed`. `entry` is always resolvable in practice (every
          // entry of the run is loaded into entriesById up front); the guard
          // mirrors this method's existing defensive `entry?.` usage rather
          // than introducing a new failure mode.
          if (entry) {
            const verdict = await this.lqaGate(
              entry,
              translatedText,
              projectId,
              result.targetLanguage,
              maskIssues,
            );
            if (verdict) {
              // Pass ONLY this language's verdict — updateEntry merges it into
              // the fresh on-disk lqaResults, preserving every sibling language
              // exactly like M9's own lqaGate wiring.
              await this.stringStore.updateEntry(projectId, entry.id, {
                lqaResults: {
                  [result.targetLanguage]: rewriteWarning
                    ? { ...verdict, issues: [...verdict.issues, rewriteWarning] }
                    : verdict,
                },
              });
            }
          }
        } catch (err) {
          const message = toErrorMessage(err);
          this.recordFailure(
            status,
            { entryId: result.entryId, targetLanguage: result.targetLanguage },
            message,
            classifyFailure(err),
          );
          const summary = (status.relinkRetranslateSummary ??= { updated: 0, failed: 0 });
          summary.failed++;
          records.push({
            entryId: result.entryId,
            targetLanguage: result.targetLanguage,
            oldText,
            newText: '',
            error: message,
          });
          return;
        }
        status.completed++;
        const summary = (status.relinkRetranslateSummary ??= { updated: 0, failed: 0 });
        summary.updated++;
        records.push({
          entryId: result.entryId,
          targetLanguage: result.targetLanguage,
          oldText,
          newText: translatedText,
        });
        this.logger.info('relink-retranslate:done', {
          runId,
          entryId: result.entryId,
          targetLanguage: result.targetLanguage,
        });
      },
    });
  }
}

export const relinkRetranslateEngine = new RelinkRetranslateEngine({
  lqaGate: createRelinkLqaGate(),
});
