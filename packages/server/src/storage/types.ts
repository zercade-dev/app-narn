import type {
  CategorySuggestion,
  FreewayWindowKind,
  GlobalConfig,
  GlobalModuleConfigEntry,
  Glossary,
  GlossarySuggestion,
  GlossarySummary,
  GlossaryTerm,
  JudgeLogEntry,
  LQAResult,
  JudgeVerdictRecord,
  ModuleInstance,
  NotificationRecord,
  OrphanAiDraftRecord,
  CsvCollection,
  Project,
  ProjectTemplate,
  ProjectTemplateConfig,
  RefusalReason,
  RoutingRule,
  RoutingRuleGroup,
  RunDetailApproval,
  RunDetailPreviousValue,
  RunDetails,
  RunStatus,
  SourceReviewFinding,
  StringEntry,
  TextAuthor,
  TmFingerprint,
  TmSegment,
  TranslationRecord,
  TranslationVersion,
  WorkspaceSettings,
} from '@zercade-dev/narn-shared';
import type { TmLookupQuery, TmLookupResult } from '../modules/M23-translation-memory.js';
import type { BackupTrigger } from '../modules/backup-trigger.js';
import type { CopyAccess, KeyInfo } from '../sync/protocol.js';
import type { Queryable } from './pg/pool.js';

export type ProjectChange = Partial<Omit<Project, 'id' | 'createdAt'>>;

/**
 * Port: project config persistence. Local default = PgProjectStore (single
 * 'local' tenant); a cloud composition root injects a multi-tenant adapter
 * later. Signatures are identical to the former M1 ProjectStore class so
 * consumers are unaffected.
 */
export interface ProjectStore {
  createProject(
    name: string,
    sourceLanguage: string,
    activeLanguages: string[],
    icon?: string,
  ): Promise<Project>;
  loadProject(id: string): Promise<Project>;
  switchProject(id: string): Promise<void>;
  getActiveProjectId(): Promise<string | null>;
  deleteProject(id: string): Promise<void>;
  listProjects(): Promise<Project[]>;
  duplicateProject(id: string): Promise<Project>;
  /**
   * Changes the fields that are named. A function gets the project as it is right before the
   * write, and changes nothing when it returns `undefined`.
   */
  updateProject(
    id: string,
    change: ProjectChange | ((current: Project) => ProjectChange | undefined),
  ): Promise<Project>;
}

/**
 * Port: project-template persistence. Templates are GLOBAL (workspace-wide,
 * not per-project) — the local default keys them to the single 'local' tenant
 * with no `project_id`. A cloud composition root injects a multi-tenant
 * adapter later. Signatures match the former M24 TemplateStore class so the
 * routes are unaffected.
 */
export interface TemplateStore {
  listTemplates(): Promise<ProjectTemplate[]>;
  getTemplate(templateId: string): Promise<ProjectTemplate>;
  createTemplate(name: string, config: ProjectTemplateConfig): Promise<ProjectTemplate>;
  deleteTemplate(templateId: string): Promise<void>;
}

/**
 * A change of the settings. `null` clears one. What is set per provider changes
 * only for the providers that are named, and `null` there clears the one of that
 * provider: whoever sends it may not know what others have chosen meanwhile. A
 * list of disabled providers replaces the whole list.
 */
export type SettingsChange = {
  [
    K in Exclude<keyof WorkspaceSettings, 'freewayInstanceOverrides' | 'freewayDisabledProviders'>
  ]?: WorkspaceSettings[K] | null | undefined;
} & {
  freewayInstanceOverrides?: Record<string, string | null> | null | undefined;
  freewayDisabledProviders?: string[] | Record<string, true | null> | null | undefined;
};

/**
 * Port: workspace-wide module configuration persistence (the former M19
 * GlobalConfigStore consumer surface). The local default = PgGlobalConfigStore
 * (single 'local' tenant); a cloud composition root injects a multi-tenant
 * adapter later. `cachedSettings()` is intentionally synchronous — M6 reads
 * `requestTimeoutMs` without an async hop when building module factories.
 */
export interface GlobalConfigStore {
  load(): Promise<GlobalConfig>;
  /**
   * Reads what is stored now, also if something is held in memory. That stays there
   * until the answer has come: `cachedSettings()` is asked without waiting.
   */
  reload(): Promise<GlobalConfig>;
  listModuleInstances(): Promise<ModuleInstance[]>;
  getSettings(): Promise<WorkspaceSettings>;
  cachedSettings(): WorkspaceSettings | undefined; // synchronous — M6 reads requestTimeoutMs
  save(cfg: GlobalConfig): Promise<void>;
  updateModule(moduleId: string, entry: GlobalModuleConfigEntry): Promise<GlobalConfig>;
  addModuleInstance(instance: ModuleInstance): Promise<GlobalConfig>;
  renameModuleInstance(
    instanceId: string,
    displayName: string,
  ): Promise<ModuleInstance | undefined>;
  /** Names the key an instance runs on. False if there is no such instance. */
  setInstanceKey(instanceId: string, vaultKey: string): Promise<boolean>;
  /** One that was made for Freeway takes the choice of it along, in the same step. */
  removeModuleInstance(instanceId: string): Promise<boolean>;
  updateSettings(changes: SettingsChange): Promise<GlobalConfig>;
  /** Drop what is held in memory for a tenant whose data has been erased. */
  forget(userId: string): void;
}

/**
 * Port: global (cross-project) translation-memory persistence (the former M23
 * TranslationMemoryStore consumer surface). TM is GLOBAL by design — keyed to
 * the single 'local' tenant with NO `project_id`, so a variant approved in one
 * project can auto-apply in another. The local default = PgTranslationMemory
 * (row-per-variant); a cloud composition root injects a multi-tenant adapter
 * later. `TmLookupQuery`/`TmLookupResult` stay defined on M23 (with the ranking /
 * fingerprint / hint helpers the adapter reuses) so consumers are unaffected.
 */
export interface TranslationMemory {
  lookup(query: TmLookupQuery): Promise<TmLookupResult>;
  record(input: {
    maskedSource: string;
    targetLanguage: string;
    translatedText: string;
    moduleId: string;
    lqaPassed: boolean;
    fingerprint: TmFingerprint;
  }): Promise<void>;
  list(): Promise<TmSegment[]>;
  deleteVariant(key: string, variantId: string): Promise<boolean>;
  clearAll(): Promise<number>;
}

/** One project glossary that lacks translations for some run target languages. */
export interface IncompleteGlossary {
  glossaryId: string;
  glossaryName: string;
  /** Target languages (codes) for which at least one non-constant term has no translation. */
  missingLanguages: string[];
  /** How many non-constant terms have at least one missing language. */
  missingTermCount: number;
}

/**
 * Optional memo a caller builds once (via `createGlossaryTermsCache`) and passes
 * into every `getTermsForLanguage` call of one piece of work, so the summaries,
 * the `glossary_overrides` row and each glossary are read from Postgres at most
 * once instead of once per entry. Without it every call reads them afresh.
 */
export interface GlossaryTermsCache {
  summaries?: GlossarySummary[];
  overrides?: Record<string, boolean>;
  glossariesById: Map<string, Glossary>;
}

/** What `GlossaryStore.changeTerms` writes at once. */
export interface GlossaryTermChanges {
  add: readonly Omit<GlossaryTerm, 'id'>[];
  /** By the id of the term. */
  update: ReadonlyMap<string, Partial<GlossaryTerm>>;
  /** Ids of terms to delete. */
  remove: readonly string[];
}

/**
 * Port: project-scoped glossary persistence (the former M8 GlossaryManager
 * consumer surface — signatures copied verbatim, including the two-overload
 * `addTerm`/`updateTerm`/`deleteTerm` that discriminate on whether the second
 * arg is a glossary id or the term/partial). Glossaries are PER-PROJECT (rows
 * keyed `(project_id, id)`); a per-project overrides row holds the enabled
 * toggles for the static global glossaries. The local default =
 * PgGlossaryStore (single 'local' tenant); a cloud composition root injects
 * a multi-tenant adapter later.
 */
export interface GlossaryStore {
  getEnabledOverrides(projectId: string): Promise<Record<string, boolean>>;
  setEnabledOverrides(projectId: string, overrides: Record<string, boolean>): Promise<void>;
  listGlossaries(projectId: string): Promise<GlossarySummary[]>;
  getGlossary(projectId: string, glossaryId?: string): Promise<Glossary>;
  createGlossary(
    projectId: string,
    name: string,
    opts?: { readOnly?: boolean; id?: string },
  ): Promise<Glossary>;
  updateGlossary(
    projectId: string,
    glossaryId: string,
    patch: { name?: string; enabled?: boolean },
  ): Promise<Glossary>;
  deleteGlossary(projectId: string, glossaryId: string): Promise<void>;
  // Overload: addTerm(projectId, term) — default glossary (backward compat)
  // Overload: addTerm(projectId, glossaryId, term) — specific glossary
  addTerm(projectId: string, term: Omit<GlossaryTerm, 'id'>): Promise<GlossaryTerm>;
  addTerm(
    projectId: string,
    glossaryId: string,
    term: Omit<GlossaryTerm, 'id'>,
  ): Promise<GlossaryTerm>;
  // Overload: updateTerm(projectId, termId, partial) — default glossary (backward compat)
  // Overload: updateTerm(projectId, glossaryId, termId, partial) — specific glossary
  //
  // `partial.translations` merges onto the stored map PER LANGUAGE: a language
  // absent from the patch keeps its stored value. Callers routinely send a
  // subset — the collaborator term PATCH may only ever name languages it can
  // write — so replacing the map wholesale destroys sibling languages. To clear
  // one language, send it as an empty string. This is part of the port
  // contract, not an implementation detail of the Postgres adapter.
  updateTerm(
    projectId: string,
    termId: string,
    partial: Partial<GlossaryTerm>,
  ): Promise<GlossaryTerm>;
  updateTerm(
    projectId: string,
    glossaryId: string,
    termId: string,
    partial: Partial<GlossaryTerm>,
  ): Promise<GlossaryTerm>;
  // Overload: deleteTerm(projectId, termId) — default glossary (backward compat)
  // Overload: deleteTerm(projectId, glossaryId, termId) — specific glossary
  deleteTerm(projectId: string, termId: string): Promise<void>;
  deleteTerm(projectId: string, glossaryId: string, termId: string): Promise<void>;
  /**
   * Adds, changes and deletes any number of terms in one transaction. Changes
   * merge as in `updateTerm`. `readAt` is the `updatedAt` of the glossary the
   * changes were made for: if it has another one by now, nothing is changed and
   * the answer is `undefined`. Otherwise it has the terms that were changed or
   * added, and the new `updatedAt`.
   */
  changeTerms(
    projectId: string,
    glossaryId: string,
    changes: GlossaryTermChanges,
    readAt: number,
  ): Promise<{ saved: GlossaryTerm[]; updatedAt: number } | undefined>;
  pushToDeepL(
    projectId: string,
    glossaryId?: string,
    sessionId?: string,
    opts?: { replace?: boolean },
  ): Promise<{ pushed: number }>;
  getTermsForLanguage(
    projectId: string,
    targetLanguage: string,
    glossaryIds?: string[],
    /**
     * The project's configured target languages (source + pseudo-test
     * excluded), used only to auto-ignore incomplete terms in read-only
     * glossaries. Callers that already loaded the project should pass it
     * (`projectTargetLanguages(project)`) to avoid a redundant load; omitted ⇒
     * the store loads the project itself, but only when a read-only glossary
     * is actually present among the effective summaries.
     */
    projectTargetLangs?: string[],
    /** One memo for many calls in a row, see {@link GlossaryTermsCache}. */
    cache?: GlossaryTermsCache,
  ): Promise<GlossaryTerm[]>;
  findIncompleteGlossaries(
    projectId: string,
    targetLanguages: string[],
  ): Promise<IncompleteGlossary[]>;
}

export interface StringQueryFilters {
  category?: string;
  source?: string;
  translationStatus?: 'pending' | 'translated' | 'reviewed' | 'flagged';
  language?: string;
  untranslatedOnly?: boolean;
  untranslatedForLanguage?: string;
  lqaFailed?: boolean;
  freewayBelowTarget?: boolean;
  /** Match entries with at least one translation produced by this run id. */
  runId?: string;
  /** Match entries whose `updatedAt` is later than this (milliseconds). */
  changedSince?: number;
}

/** One ranked relink candidate: a live (non-orphan) entry plus its source text. */
export interface RelinkCandidate {
  id: string;
  sourceText: string;
  /** Present on client-collection candidates. */
  textKey?: string;
  /** True on the live string sharing the orphan's key; listed first. */
  suggested?: true;
}

/** A relink candidate with its trigram similarity to the query (0..1). */
export interface ScoredCandidate extends RelinkCandidate {
  similarity: number;
}

/** The parts of an entry a write may change. The source text only comes from imports. */
export type EntryPatch = Partial<Omit<StringEntry, 'id' | 'createdAt' | 'sourceText'>>;

/** A text that an agent has approved, and how it was before. */
export type ApprovedPair = Omit<RunDetailApproval, 'sourceText'>;

/** One translation that gets another status, see `setTranslationStatuses`. */
export interface StatusChange {
  entryId: string;
  targetLanguage: string;
  patch: Partial<Pick<TranslationRecord, 'status' | 'needsReview' | 'approvedIn'>>;
  /** Decides on the record as it is stored now. */
  onlyIf?(current: TranslationRecord): boolean;
}

/**
 * Port: project-scoped string-entry persistence (the former M3 StringStore
 * consumer surface — originally the exact 10-method surface, since extended
 * with `restoreTranslation` for run-revert and `rankBySourceSimilarity` for
 * relink candidate ranking). Strings are PER-PROJECT, one row per entry keyed
 * `(project_id, id)`, the full StringEntry stored in `data jsonb` with `seq`
 * preserving insertion order. The local default = PgStringStore (single
 * 'local' tenant); a cloud composition root injects a multi-tenant adapter
 * later.
 */
export interface StringStore {
  load(projectId: string): Promise<StringEntry[]>;
  /**
   * Every entry with the texts and check results of these languages only, and
   * without version history, drafts and source reviews. Far smaller than `load`
   * in a project with many languages. Never write such an entry back.
   */
  loadLanguages(projectId: string, languages: readonly string[]): Promise<StringEntry[]>;
  getById(projectId: string, id: string): Promise<StringEntry>;
  /**
   * Entries whose id begins with one of `prefixes`, in stored order. A prefix
   * has at least 8 characters, not counting the `client:` of client script texts.
   */
  findByIdPrefix(projectId: string, prefixes: readonly string[]): Promise<StringEntry[]>;
  /**
   * The list-view read: every entry matching `filters`, in `seq` order, yielded
   * ONE AT A TIME so no caller is forced to hold the whole project in memory.
   *
   * Deliberately an `AsyncIterable` rather than the `Promise<StringEntry[]>` it
   * replaced. The single consumer (`GET /:id/strings`) serialises straight to
   * the response, and a 10k-entry x 15-language project is tens of MB — as an
   * array that is resident twice over (parsed objects, then the JSON string
   * `res.json` builds from them). Iterating keeps ONE entry live at a time.
   *
   * Iterating is NOT a promise of a per-entry round trip, and implementations
   * must not make it one: `GET /:id/strings` is a list view, so every entry it
   * returns must come from ONE consistent read. See `PgStringStore.queryEach`.
   */
  queryEach(projectId: string, filters: StringQueryFilters): AsyncIterable<StringEntry>;
  /**
   * Another one once the entries that changed don't tell everything any more: some were
   * deleted or added, or all of them were replaced at once, as by a restored backup, which
   * keeps its old time stamps.
   */
  listVersion(projectId: string): Promise<string>;
  /**
   * Runs `work` in one transaction while nobody else writes entries of the project, for
   * writing entries together with rows of other tables. `work` must not call this store.
   */
  writeTogether<T>(projectId: string, work: (tx: Queryable) => Promise<T>): Promise<T>;
  /** Hears the project each time somebody may have written entries of it. */
  onWritten: ((projectId: string) => void) | undefined;
  /**
   * Count of every entry the CURRENT TENANT can see, across all their projects
   * (RLS-scoped — no projectId arg). Used by the per-tenant stored-entry quota,
   * the storage counterpart of {@link RunStore.countActiveRuns}.
   */
  countAllEntries(): Promise<number>;
  save(projectId: string, entries: StringEntry[]): Promise<void>;
  /**
   * Hands all entries to `fn` under the project's write lock, to change them in place
   * or to return another list. Only entries that differ afterwards are written, each
   * with a new `updatedAt`.
   */
  mutateAll(
    projectId: string,
    fn: (entries: StringEntry[]) => StringEntry[] | void | Promise<StringEntry[] | void>,
  ): Promise<void>;
  /**
   * Writes AI drafts onto an orphan under the project's write lock. `decide`
   * gets the stored entry and returns the drafts to merge in, by language.
   * Nothing is written when the entry is gone or is no longer an orphan (a
   * re-import revived it), or when `decide` returns none. Returns the drafts
   * written.
   */
  updateOrphanDrafts(
    projectId: string,
    orphanId: string,
    decide: (orphan: StringEntry) => Record<string, OrphanAiDraftRecord>,
  ): Promise<Record<string, OrphanAiDraftRecord>>;

  /**
   * `opts.recordManualEdits` (default false, existing callers unchanged): when
   * true, records one `manual_edits` audit row per language whose incoming
   * text differs from the currently-stored text, inside the same
   * per-project write-lock transaction as the entry write. A list of language
   * codes records only those languages, for a write that mixes a person's
   * edits with texts nobody typed. Callers gate this on the manual-edit-audit
   * project flag + sharing eligibility (see `routes/strings.ts`'s PUT/PATCH
   * handlers) — never pass it unconditionally.
   *
   * `opts.seedHistory`: for a language named here the stored record's
   * `previousVersions` becomes `[...stored history, ...seed, stored text]`
   * (stored text only when non-empty and different from the incoming text),
   * consecutive identical texts collapsed and capped at MAX_PREVIOUS_VERSIONS
   * (oldest evicted). Applies even when the incoming text equals the stored
   * text. Other languages behave as without the option.
   *
   * `partial.orphanAiDrafts` merges into the stored drafts by language, as
   * `lqaResults` does, so one language's draft never drops another's.
   *
   * `opts.seen` names, by language, the texts that the person had seen before they wrote
   * the new one. In a copy of a web project, a sync can have stored another one since. The
   * web version then keeps that one, and the person can choose.
   */
  updateEntry(
    projectId: string,
    id: string,
    partial: EntryPatch,
    opts?: {
      recordManualEdits?: boolean | readonly string[];
      seedHistory?: Record<string, TranslationVersion[]>;
      seen?: Readonly<Record<string, readonly string[]>>;
    },
  ): Promise<StringEntry>;
  /**
   * Writes many entries under one lock in one transaction, each with its own
   * change. `decide` gets the entry as it is stored at that moment and returns
   * what to change, or nothing to leave it alone. It can't wait for anything,
   * because the whole project is locked meanwhile. Changes merge as in
   * `updateEntry`. Unknown ids are skipped. Returns the entries written.
   */
  updateMany(
    projectId: string,
    ids: readonly string[],
    decide: (current: StringEntry) => EntryPatch | undefined,
    opts?: { recordManualEdits?: boolean },
  ): Promise<StringEntry[]>;
  /**
   * Merges a single translation record into an entry's translations map,
   * atomically under the per-project write lock. When
   * `opts.preserveReviewedIfSameText` is set and the entry's CURRENT record for
   * `targetLanguage` has `status: 'reviewed'` and exactly the same `text` as
   * `record`, the stored record keeps `status: 'reviewed'` and
   * `needsReview: false` (human review survives an identical re-write); all
   * other fields (`moduleId`, `timestamp`, `runId`, history) still come from
   * `record`. When the flag is absent, or the current record is not reviewed,
   * or the text differs, `record` wins verbatim (with the normal history fold).
   */
  setTranslation(
    projectId: string,
    entryId: string,
    targetLanguage: string,
    record: TranslationRecord,
    opts?: {
      preserveReviewedIfSameText?: boolean;
      /**
       * Write only if this accepts the CURRENT record; otherwise nothing is
       * written and `StaleTranslationError` is thrown. Checked under the write lock.
       */
      onlyIf?: (stored: TranslationRecord | undefined) => boolean;
    },
  ): Promise<StringEntry>;
  /**
   * Restores (or clears) a single language's translation record WITHOUT
   * folding the record being replaced into version history — the run-revert
   * counterpart to `setTranslation`'s forward write. `record: null` removes
   * the language key entirely (used when the pair had no translation before
   * the run that is being reverted). Also clears `lqaResults[targetLanguage]`,
   * since that verdict was computed against the text being discarded. Atomic
   * under the same per-project write lock as every other single-entry write.
   * With `keep`, a stored record it returns `true` for stays, and the answer is
   * `null`.
   */
  restoreTranslation(
    projectId: string,
    entryId: string,
    targetLanguage: string,
    record: TranslationRecord | null,
  ): Promise<StringEntry>;
  restoreTranslation(
    projectId: string,
    entryId: string,
    targetLanguage: string,
    record: TranslationRecord | null,
    keep: (stored: TranslationRecord | undefined) => boolean,
  ): Promise<StringEntry | null>;
  /**
   * Puts back what a run replaced, in one transaction, but only where the
   * stored text is still the one from that run and nobody has approved it.
   * Takes back its `approvals`, too, where nobody else has decided since.
   * Returns how many texts were changed.
   */
  undoRun(
    projectId: string,
    runId: string,
    previousValues: readonly RunDetailPreviousValue[],
    approvals?: readonly ApprovedPair[],
  ): Promise<number>;
  /**
   * Atomic read-modify-write of a SINGLE language's LQA verdict under the
   * per-project write lock: reads the entry inside the lock, computes `next =
   * fn(current verdict for `targetLanguage`)`, and writes back with ONLY
   * `lqaResults[targetLanguage]` replaced (all other languages/fields
   * preserved). `fn` receives the FRESH per-language verdict, never a caller's
   * pre-lock snapshot — so a judge pass appending its issues merges into the
   * current gate result instead of reverting a concurrent verdict. It also gets
   * the entry as it is stored then. When `fn` returns `undefined`, nothing is
   * written and the stored entry comes back as it is. Throws
   * `EntryNotFoundError` when the entry is gone.
   */
  mutateLqaResult(
    projectId: string,
    entryId: string,
    targetLanguage: string,
    fn: (current: LQAResult | undefined, entry: StringEntry) => LQAResult | undefined,
  ): Promise<StringEntry>;
  /**
   * Changes `status` and `needsReview` of many translations, a few hundred
   * strings per transaction. NEVER carries `text`: every record is read again under
   * the per-project write lock, so this cannot revert a concurrent text write
   * (unlike passing a whole snapshot record through `updateEntry`). A change is
   * left out when there is no such record or its `onlyIf` refuses the stored one.
   * Answers the changes that were made, each with its entry as it is now.
   */
  setTranslationStatuses<Change extends StatusChange>(
    projectId: string,
    changes: readonly Change[],
  ): Promise<Map<Change, StringEntry>>;
  deleteEntry(projectId: string, id: string): Promise<void>;
  /**
   * See `updateEntry` — same optional, default-false `recordManualEdits` audit
   * opt-in, without the language list. With `timestamps`, an entry is left out unless
   * its translations into the languages of `partial` still have the time stamp given
   * for its id.
   */
  bulkUpdate(
    projectId: string,
    ids: string[],
    partial: Partial<Omit<StringEntry, 'id' | 'createdAt' | 'sourceText' | 'translations'>> & {
      translations?: Record<string, Partial<TranslationRecord>>;
    },
    opts?: { recordManualEdits?: boolean; timestamps?: Readonly<Record<string, number>> },
  ): Promise<StringEntry[]>;
  setReviewSortIndices(projectId: string, indexById: ReadonlyMap<string, number>): Promise<number>;
  /**
   * `overwriteTranslations` (full-replace CSV import): an incoming translation
   * whose text differs from the stored one replaces it whatever its source
   * (AI, DeepL, manual). Default: only records from a file are refreshed.
   * `keepTexts` rules both out: a stored translation or note always stays, and
   * incoming ones only fill what is empty. An incoming check result is stored
   * together with the text it belongs to.
   */
  bulkUpsert(
    projectId: string,
    incoming: StringEntry[],
    opts?: { overwriteTranslations?: boolean; keepTexts?: boolean },
  ): Promise<{ entries: StringEntry[]; ghostsBlocked: number }>;
  /**
   * Stamps `orphanedAt = timestamp` on each listed entry (full-replace CSV
   * import's soft delete). Ids with no stored row are skipped silently (the
   * entry vanished between diff and
   * apply). Returns the number of rows actually stamped. Runs under the same
   * per-project write lock as every other write.
   */
  markOrphaned(projectId: string, ids: string[], timestamp: number): Promise<number>;
  /**
   * Relink-tab candidates: live (non-excluded) entries ranked by how similar
   * their `sourceText` is to `query`, most-similar first, via native Postgres
   * pg_trgm trigram `similarity()` (migration 0018). Falls back to
   * unranked stored order when the extension is unavailable — see the
   * implementation's guard. Only entries of `collection` (default `'main'`)
   * are candidates.
   */
  rankBySourceSimilarity(
    projectId: string,
    query: string,
    excludeIds: string[],
    collection?: CsvCollection,
  ): Promise<RelinkCandidate[]>;
  /**
   * Orphans: the rows stamped `orphanedAt`, which every import sets on the
   * rows it orphans. One SQL count.
   */
  countOrphans(projectId: string): Promise<number>;
  /**
   * Top `limit` live entries of `collection` by pg_trgm similarity to `query`,
   * with the score; `null` when pg_trgm is unavailable (SQLSTATE 42883) —
   * callers must treat null as "not evaluated", never as "no match".
   */
  topSimilarLive(
    projectId: string,
    query: string,
    excludeIds: string[],
    collection: CsvCollection,
    limit: number,
  ): Promise<ScoredCandidate[] | null>;
}

/**
 * One persisted per-entry source-review result. The full list is stored in a
 * `source-review-<runId>.json` sidecar — kept out of `runs.json` so the
 * hot-path run-progress writes stay small — and surfaced as the disaggregated
 * detail behind the run's findings summary.
 */
export interface SourceReviewRecord {
  entryId: string;
  /** The source text reviewed, captured at review time. */
  sourceText: string;
  findings: SourceReviewFinding[];
  /**
   * Optional unified corrected source for the whole entry — the exact
   * replacement value only. Absent when the source is clean.
   */
  suggestion?: string;
  /**
   * True once the user approved this entry in the Source AI review tab.
   * Persisted so a reload keeps the approved state and navigation can skip it.
   */
  approved?: boolean;
}

/**
 * One persisted per-(entry, target language) result from a Relink-tab AI
 * retranslate run. The full list is stored in a
 * `relink-retranslate-<runId>.json` sidecar, mirroring `SourceReviewRecord`.
 */
export interface RelinkRetranslateRecord {
  /**
   * The entry the result belongs to, so the records of a run spanning several
   * entries stay attributable. Absent on records written before it existed.
   */
  entryId?: string;
  targetLanguage: string;
  /** The translation text before the retranslate pass. */
  oldText: string;
  /** The translation text after the retranslate pass; empty on failure. */
  newText: string;
  error?: string;
}

/**
 * Port: per-project translation/AI-review run persistence (the former M22
 * RunStore consumer surface — originally the exact 16-method surface, since
 * extended). Runs are PER-PROJECT, one row per run; the whole RunStatus lives
 * in `data jsonb` with scalar write-mirror columns for ordering/filtering. The
 * large per-run payloads (details/verdicts/judge-logs/source-review/glossary-
 * suggestions/category-suggestions/relink-retranslate) persist one row per
 * `(run_id, kind)` in `run_sidecars`. The local default = PgRunStore (single
 * 'local' tenant); a cloud composition root injects a multi-tenant adapter
 * later. Signatures match the former M22 RunStore class so consumers are
 * unaffected.
 */
export interface RunStore {
  saveJudgeLogs(projectId: string, runId: string, logs: JudgeLogEntry[]): Promise<void>;
  getJudgeLogs(projectId: string, runId: string): Promise<JudgeLogEntry[]>;
  saveRunDetails(projectId: string, runId: string, details: RunDetails): Promise<void>;
  getRunDetails(projectId: string, runId: string): Promise<RunDetails | null>;
  saveVerdicts(projectId: string, runId: string, verdicts: JudgeVerdictRecord[]): Promise<void>;
  getVerdicts(projectId: string, runId: string): Promise<JudgeVerdictRecord[]>;
  /**
   * Atomic read-modify-write of the run's verdicts sidecar under the per-project
   * write lock, in one tenant transaction: loads the current records, applies
   * `mutate`, and persists the result — so two concurrent edits (a
   * `suggestVerdict` racing a judge flush, two reviewers) can't lose one
   * another's write, unlike a plain get→mutate→`saveVerdicts`. `mutate`
   * returning `undefined` skips the write (no change) and returns the current
   * records; a throwing `mutate` persists nothing and propagates.
   */
  updateVerdicts(
    projectId: string,
    runId: string,
    mutate: (current: JudgeVerdictRecord[]) => JudgeVerdictRecord[] | undefined,
  ): Promise<JudgeVerdictRecord[]>;
  saveSourceReview(projectId: string, runId: string, records: SourceReviewRecord[]): Promise<void>;
  getSourceReview(projectId: string, runId: string): Promise<SourceReviewRecord[]>;
  /**
   * Atomic read-modify-write of the run's source-review sidecar — the
   * source-review counterpart of {@link updateVerdicts}, same locking/tx and
   * `undefined`-means-no-write semantics (used by the approve/ignore routes'
   * 404 paths).
   */
  updateSourceReview(
    projectId: string,
    runId: string,
    mutate: (current: SourceReviewRecord[]) => SourceReviewRecord[] | undefined,
  ): Promise<SourceReviewRecord[]>;
  saveGlossarySuggestions(
    projectId: string,
    runId: string,
    suggestions: GlossarySuggestion[],
  ): Promise<void>;
  getGlossarySuggestions(projectId: string, runId: string): Promise<GlossarySuggestion[]>;
  saveCategorySuggestions(
    projectId: string,
    runId: string,
    suggestions: CategorySuggestion[],
  ): Promise<void>;
  getCategorySuggestions(projectId: string, runId: string): Promise<CategorySuggestion[]>;
  saveRelinkRetranslate(
    projectId: string,
    runId: string,
    records: RelinkRetranslateRecord[],
  ): Promise<void>;
  getRelinkRetranslate(projectId: string, runId: string): Promise<RelinkRetranslateRecord[]>;
  listRuns(projectId: string): Promise<RunStatus[]>;
  /**
   * The run list in its SUMMARY shape, ordered by start time, with the two
   * unbounded per-run payloads projected away in SQL — `request` (whose
   * `entryIds` runs to tens of thousands of ids and is never cleared; only
   * `request.targetLanguages` is kept) and
   * `waitingForQuota.pairs` (replaced by `waitingForQuota.pairCount`). Backs
   * `GET /api/projects/:projectId/runs`, which the Activity tab re-polls every
   * two seconds while any run is active.
   *
   * **Row count is bounded (X2-06)**: every non-terminal run is always
   * included regardless of age (so the poller's own control loop never loses
   * sight of a still-active run), but terminal/historical rows beyond `limit`
   * (most recent first, default `DEFAULT_RUN_LIST_LIMIT` in the PG
   * implementation) are omitted — see `PgRunStore.listRunSummaries`'s doc for
   * why a naive top-N cannot be used here.
   *
   * Every OTHER caller — project snapshot/backup, tenant export, the M9 orphan
   * sweep, chat-usage, the revert route's multi-run guard — needs the full,
   * UNBOUNDED record set and must keep using {@link listRuns}: these records
   * are also LOSSY, so one written back through `updateRun` would erase that
   * run's stored `request` (a queued run without it cannot be routed) and its
   * parked pairs.
   */
  listRunSummaries(projectId: string, limit?: number): Promise<RunStatus[]>;
  /**
   * Count of the CURRENT TENANT's non-terminal runs across all their projects
   * (RLS-scoped — no projectId arg). Non-terminal = pending/queued/running/
   * paused. Used by the per-tenant run-concurrency cap.
   */
  countActiveRuns(): Promise<number>;
  getRun(projectId: string, runId: string): Promise<RunStatus | null>;
  /**
   * `opts.keepPendingCorrections` marks a counter-only progress flush whose
   * `run` omits `pendingCorrections`: the stored list is kept instead of
   * cleared. Never persisted; every other write replaces the record.
   */
  updateRun(
    projectId: string,
    run: RunStatus,
    opts?: { keepPendingCorrections?: boolean },
  ): Promise<void>;
  forceCancel(projectId: string, runId: string): Promise<RunStatus | null>;
  /**
   * Project ids (RLS-scoped to the current tenant's memberships) that have at
   * least one run created by someone OTHER than the current tenant — i.e. run
   * HISTORY of being shared, independent of current membership count (a
   * collaborator can leave a project and its owner still needs `sharedEver`
   * to stay true). Used by `GET /api/projects`'s `sharedEver` widening.
   */
  listProjectsWithForeignRuns(): Promise<string[]>;
  /**
   * Removes `entryId`'s record from the `verdicts` and `source-review` sidecar
   * arrays, across every run in `projectId`. Called by
   * `StringStore.deleteEntry` so a deleted entry's judge verdicts and
   * source-review findings don't silently reattach to a later entry that
   * reuses the same content-addressed id.
   */
  deleteSidecarsForEntry(projectId: string, entryId: string): Promise<void>;
}

/**
 * Port: the review-order pre-sort's "last sorted" META persistence (the meta
 * the former `ReviewOrderService` wrote to `projects/<id>/review-order.json`).
 * Per-project, one row keyed `(project_id)`. The local default =
 * PgReviewOrderStore (single 'local' tenant); a cloud composition root
 * injects a multi-tenant adapter later. The per-entry `reviewSortIndex`
 * itself is NOT here — it persists through StringStore.setReviewSortIndices.
 * `ReviewOrderMeta` is defined here (the storage contract) and imported by
 * `modules/review-order.ts` — the service that computes and reads it — so
 * the edge points downward.
 */

/** Persisted "last sorted" meta describing the most recent review-order pre-sort. */
export interface ReviewOrderMeta {
  version: number;
  /** Epoch ms when the order was computed (supplied by the route handler). */
  computedAt: number;
  /** Number of entries assigned a reviewSortIndex. */
  count: number;
}

export interface ReviewOrderStore {
  getMeta(projectId: string): Promise<ReviewOrderMeta | null>;
  saveMeta(projectId: string, meta: ReviewOrderMeta): Promise<void>;
}

/**
 * One row of the `project_backups` listing — the searchable metadata mirror of
 * a stored project backup, WITHOUT the (large, compressed) `payload` blob, so
 * list/preview never decompresses. The gzip'd `ProjectSnapshot` JSON itself is
 * fetched separately via `BackupStore.getPayload`. `createdAt` is the ISO-8601
 * rendering of the `timestamptz` column; every count/size/hash field is
 * nullable because the columns are (a future/partial ingest path may omit them,
 * even though the live store sets them all). PROJECT-scoped: a backup belongs to
 * a project and RLS keys on `project_members`.
 */
export interface BackupRecord {
  id: string;
  projectId: string;
  trigger: BackupTrigger;
  schemaVersion: number;
  createdAt: string; // ISO 8601 (timestamptz → toISOString)
  sizeBytes: number | null; // compressed payload byteLength
  uncompressedBytes: number | null; // decompressed JSON length
  sha256: string | null; // hex SHA-256 of the UNcompressed snapshot JSON
  label: string | null;
  projectName: string | null;
  stringCount: number | null;
  languageCount: number | null;
  runCount: number | null;
  createdBy: string | null;
}

/**
 * What `BackupStore.insert` persists alongside the payload. The STORE owns
 * gzip: the caller supplies `snapshotJson` (the UNcompressed
 * `JSON.stringify(snapshot)` Buffer) and the store runs `gzipSync` to
 * produce the stored `payload` and stamps `sizeBytes = payload.byteLength`.
 * The caller still computes `sha256`/`uncompressedBytes`/the denormalized stats
 * from the same uncompressed buffer (it is the side that knows the snapshot
 * shape); keeping gzip in the store means a future codec swap touches one place.
 */
export interface NewBackupInput {
  id: string;
  projectId: string;
  trigger: BackupTrigger;
  schemaVersion: number;
  snapshotJson: Buffer; // UNcompressed JSON.stringify(snapshot); the store gzips it
  uncompressedBytes: number; // snapshotJson.byteLength
  sha256: string; // sha256Hex(snapshotJson)
  projectName: string;
  stringCount: number;
  languageCount: number;
  runCount: number;
  createdBy: string;
  label?: string | null;
}

/**
 * Port: per-project backup persistence (replaces the on-disk `.backups/` zips
 * with PG rows so the read-only cloud container can snapshot). Every method
 * carries `projectId` so each query is additionally scoped `where project_id =
 * $1` — belt-and-braces over RLS, so a backup id from project A can never
 * address project B's row even within one tenant. The local default =
 * PgBackupStore (single 'local' tenant); a cloud composition root injects a
 * multi-tenant adapter later.
 */
export interface BackupStore {
  insert(input: NewBackupInput): Promise<BackupRecord>;
  list(projectId: string): Promise<BackupRecord[]>; // metadata only, newest first
  getRecord(projectId: string, id: string): Promise<BackupRecord | null>; // metadata only
  getPayload(projectId: string, id: string): Promise<Buffer | null>; // the bytea blob (compressed)
  delete(projectId: string, id: string): Promise<boolean>; // false if not found
  prune(projectId: string, maxPerTrigger: number): Promise<void>; // retention; manual never pruned
}

/**
 * Port: current-tenant in-app notification persistence. Every method is
 * scoped to the AMBIENT tenant only (RLS on `user_id`, no explicit filter) —
 * mirrors PgTranslationMemory.list(). Broadcast fan-out (one row per
 * addressee) happens at INSERT time via the separate
 * module-level `insertNotificationForUser` helper (the future admin/ops
 * path), which is NOT part of this port — this port is the user-facing
 * read/ack/dismiss surface only. Latest-50, no pagination for v1 (no
 * retention/expiry job yet). The local default = PgNotificationStore (single
 * 'local' tenant); a cloud composition root injects a multi-tenant adapter
 * later.
 */
export interface NotificationStore {
  listForCurrentUser(): Promise<NotificationRecord[]>; // newest 200 plus older unread, newest-first
  countUnread(): Promise<number>;
  markRead(id: string): Promise<void>; // idempotent; foreign/missing id is a no-op
  markAllRead(): Promise<{ count: number }>;
  // Marks unread broadcasts and non-problem kinds read; leaves PROBLEM_NOTIFICATION_KINDS unread.
  markInformationalRead(): Promise<{ count: number }>;
  delete(id: string): Promise<void>; // foreign/missing id is a no-op
  deleteRead(): Promise<{ count: number }>;
  // Enough to tell whether the list has changed, without loading it.
  latest(): Promise<{ latestAt: string | null; unreadCount: number; total: number }>;
}

/**
 * One `device_vaults` row's PUBLIC metadata — deviceId + timestamps only.
 * `ciphertext`/`kdf_salt` (the encrypted vault envelope + its salt) are secret
 * material and are NEVER part of this shape; only `CloudVaultStore` reads
 * those two columns, for the actual vault unlock/setup path, which is
 * untouched by this port. `createdAt`/`updatedAt` are the ISO-8601 rendering
 * of the `timestamptz` columns.
 */
export interface DeviceVaultRecord {
  deviceId: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Port: current-tenant device-vault METADATA persistence — the Account →
 * Security → Devices list/"forget device" surface (`/auth/devices`,
 * cloud-only). Every method is scoped to the AMBIENT tenant only (RLS on
 * `user_id`, no explicit filter) — mirrors NotificationStore/
 * PgNotificationStore. The local default = PgDeviceVaultStore; `device_vaults`
 * rows only ever exist in cloud mode (written by CloudVaultStore during vault
 * setup), so this port is unused but harmless in open-core (an empty list).
 */
export interface DeviceVaultStore {
  listForCurrentUser(): Promise<DeviceVaultRecord[]>; // newest-first, no cap
  delete(deviceId: string): Promise<void>; // foreign/missing id is a no-op
}

/**
 * One `project_members` row (the membership anchor; migration 0021 adds
 * `writable_languages`/`joined_at`). `role: 'owner'` rows are created solely
 * by `PgProjectStore.createProject` (one per project, `project_members_single_owner`,
 * migration 0015) and can never be language-scoped or removed through
 * MemberStore. `joinedAt` is the ISO-8601 rendering of the `timestamptz`
 * column.
 */
export interface ProjectMember {
  projectId: string;
  userId: string;
  role: 'owner' | 'collaborator';
  writableLanguages: string[];
  joinedAt: string; // ISO 8601
}

/**
 * Port: project membership. Backed by the 0021 owner-managed RLS policy on
 * `project_members` — the USING clause lets a project's owner see every
 * member row, a collaborator only their own; the WITH CHECK clause only
 * allows a `role='collaborator'` insert when the ambient tenant is the
 * project's owner (`narn_is_project_owner`). The local default =
 * PgMemberStore (single 'local' tenant); a cloud composition root's
 * project-join flow establishes owner tenant context explicitly for
 * addCollaborator (mirrors `insertNotificationForUser`'s explicit-tenant
 * pattern).
 */
export interface MemberStore {
  /** The AMBIENT tenant's own membership row for the project, or null. */
  getMembership(projectId: string): Promise<ProjectMember | null>;
  /** All member rows RLS lets the ambient tenant see (owner: all; collaborator: self). */
  listMembers(projectId: string): Promise<ProjectMember[]>;
  /** Insert a collaborator row. MUST run under the project owner's tenant context. */
  addCollaborator(projectId: string, userId: string): Promise<ProjectMember>;
  /** Replace a member's writable set; null when the row isn't visible/absent. */
  updateWritableLanguages(
    projectId: string,
    userId: string,
    writableLanguages: string[],
  ): Promise<ProjectMember | null>;
  /** Delete a member row (owner removing a member, or a member leaving). */
  removeMember(projectId: string, userId: string): Promise<boolean>;
  /** All membership rows of the AMBIENT tenant across projects (own rows only, by RLS). */
  listMyMemberships(): Promise<ProjectMember[]>;
  /**
   * Member count per project id, over every row RLS lets the tenant see —
   * for an owner that's the full member list of owned projects, so a count
   * > 1 on an owned project means "currently shared".
   */
  countMembersByProject(): Promise<Record<string, number>>;
}

/** The web version that this NARN is connected to. */
export interface WebConnection {
  /** Such as `https://narn.example`. */
  address: string;
  /** The whole NARN API key. */
  key: string;
  /** What the web version said last about the key and its projects. */
  info: KeyInfo;
}

/** A project of the web version that this NARN keeps a copy of. */
export interface WebCopy {
  projectId: string;
  /** The id of the project in the web version. */
  webId: string;
  /** The {@link WebConnection.address} it came from. */
  address: string;
  /** Where the last answer ended. The next request goes on from there. */
  cursor: string;
  /** The digests of what the copy has besides its strings. */
  have: { project: string; glossaries: string };
  /** `false` while the copy has other strings than the web version and needs all of them. */
  isComplete: boolean;
  access: CopyAccess;
  /** When the copy last got everything from the web version. */
  syncedAt: number;
}

/** A text of a copy that the web version didn't take. The copy has the one from there instead. */
export interface SetAside {
  record: TranslationRecord;
  /** What the checks had found in it. */
  check?: LQAResult;
  reason: RefusalReason;
  /** Who changed the text in the web version. */
  author?: TextAuthor;
  /** The source text, once the string is gone. */
  source?: string;
}

/** A text in which a copy differs from the web version. */
export interface CopyText {
  entryId: string;
  language: string;
  /**
   * What the web version had when the text was changed here. It has the status `unseen` if
   * the person didn't know it, so it is the same as no text, and the change is refused.
   */
  base:
    (Omit<TranslationRecord, 'status'> & { status: TranslationRecord['status'] | 'unseen' }) | null;
  /** Whether the text the copy has now still has to be sent. */
  isUnsent: boolean;
  /** The `valueOf` of what was sent and not answered. It may have arrived all the same. */
  sent: string[];
  /** Another text of this side, which the web version didn't take. */
  setAside: SetAside | null;
}

/** A text that still has to be sent, as it is now. */
export interface UnsentText extends Pick<CopyText, 'entryId' | 'language' | 'base'> {
  mine: TranslationRecord | null;
  check: LQAResult | null;
}

/** What {@link WebCopyStore.change} can do in its transaction. */
export interface CopyWriter {
  readCopy(): Promise<WebCopy | null>;
  /** Without `ids` all entries of the project, in stored order. */
  readEntries(ids?: readonly string[]): Promise<StringEntry[]>;
  /** Without `entryIds` all that is noted, the oldest first. */
  readTexts(entryIds?: readonly string[]): Promise<CopyText[]>;
  /** Tells whether the copy has the strings of the web version, see `STRINGS_DIGEST`. */
  readStrings(): Promise<string>;
  /** Overwrites the project or makes a new one. */
  writeProject(project: Project): Promise<void>;
  /** Makes the person a collaborator who may write these languages. */
  writeLanguages(languages: readonly string[]): Promise<void>;
  writeCopy(copy: WebCopy): Promise<void>;
  /** Overwrites entries and adds new ones at the end. */
  writeEntries(entries: readonly StringEntry[]): Promise<void>;
  removeAllEntries(): Promise<void>;
  writeGlossaries(
    glossaries: readonly Glossary[],
    overrides: Readonly<Record<string, boolean>>,
  ): Promise<void>;
  writeTexts(texts: readonly CopyText[]): Promise<void>;
  removeTexts(texts: readonly Pick<CopyText, 'entryId' | 'language'>[]): Promise<void>;
  /** Turns the copy into a project of the person's own. */
  release(): Promise<void>;
}

/** Port: what a NARN on somebody's computer keeps about the web version. */
export interface WebCopyStore {
  getConnection(): Promise<WebConnection | null>;
  saveConnection(connection: WebConnection): Promise<void>;
  /** Keeps what the web version said about a key, unless there is another one by now. */
  updateInfo(key: string, info: KeyInfo): Promise<void>;
  removeConnection(): Promise<void>;
  listCopies(): Promise<WebCopy[]>;
  getCopy(projectId: string): Promise<WebCopy | null>;
  /** The texts that have to be sent, the oldest first. */
  listUnsent(projectId: string, limit: number): Promise<UnsentText[]>;
  /** Notes what is about to be sent, in case the answer gets lost. */
  noteSent(
    projectId: string,
    texts: readonly (Pick<CopyText, 'entryId' | 'language'> & { value: string })[],
  ): Promise<void>;
  /** The texts that the web version didn't take, the oldest first. */
  listSetAside(projectId: string): Promise<(CopyText & { setAside: SetAside })[]>;
  /** How many texts of each copy have to be sent and how many were set aside, by project. */
  countTexts(): Promise<ReadonlyMap<string, { unsent: number; setAside: number }>>;
  /**
   * Changes a copy in one transaction while nobody else writes its strings. What this
   * writes counts as coming from the web version, so it isn't sent.
   */
  change<T>(projectId: string, work: (writer: CopyWriter) => Promise<T>): Promise<T>;
}

/**
 * One tenant's routing document: a collaborator's routing rules are keyed to
 * THEM, not to any one project — the same rule set applies across every
 * project they collaborate on (their own projects keep the existing
 * per-project `Project.routingRules`). Shape
 * mirrors the per-project routing fields (`Project.routingRules`/
 * `routingRuleGroups`/`activeRoutingRuleGroupId`) so the frontend can reuse the
 * same routing-editor components against either source.
 */
export interface CollabRoutingConfig {
  routingRules: RoutingRule[];
  routingRuleGroups?: RoutingRuleGroup[];
  activeRoutingRuleGroupId?: string | null;
}

/**
 * Port: per-user collaboration routing persistence. User-global, one
 * document per tenant — exactly like TemplateStore/GlobalConfigStore's
 * `workspace_settings`, keyed by `tenant_id` alone (no `project_id`). The
 * local default = PgCollabRoutingStore (single 'local' tenant); a cloud
 * composition root injects a multi-tenant adapter later.
 */
export interface CollabRoutingStore {
  /** The AMBIENT tenant's personal collab routing, or null when never saved. */
  get(): Promise<CollabRoutingConfig | null>;
  /** Upsert the ambient tenant's config (whole-document replace). */
  save(config: CollabRoutingConfig): Promise<CollabRoutingConfig>;
}

/** Additive usage recorded for one dispatch attempt (all fields default 0). */
export interface FreewayUsageDelta {
  requests?: number;
  inputTokens?: number;
  outputTokens?: number;
  chars?: number;
}

/** One (window kind, window start) cell a caller wants counted or read. */
export interface FreewayWindowRef {
  kind: FreewayWindowKind;
  /** Epoch ms — computed by the caller via shared `windowStart()`. */
  start: number;
}

export interface FreewayWindowUsage extends FreewayWindowRef {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  chars: number;
}

/**
 * One (bucket, language) gate-pass record: decayed Beta-Binomial counts. Lives
 * in the `freeway_buckets.stats` jsonb, so a reader must treat any shape it did
 * not write — including the bare EMA numbers this replaced — as absent. See
 * M32's `isGatePassRecord`.
 */
export interface FreewayGatePassRecord {
  /** Decayed successful gate passes. */
  s: number;
  /** Decayed total attempts. */
  n: number;
  /** Epoch ms of the last update — the origin for time decay. */
  t: number;
}

export interface FreewaySpeedRecord {
  totalMs: number;
  strings: number;
  t: number;
}

/** Per-(model, language) quality stats, stored in freeway_buckets.stats. */
export interface FreewayBucketStats {
  /** key: target language → decayed gate-pass counts. The router's only live quality input. */
  gatePassStats?: Record<string, FreewayGatePassRecord>;
  /**
   * key: target language → observed gate-pass rate (0..1), the `s / n` of the
   * matching `gatePassStats` record. DISPLAY ONLY: written for the Freeway
   * status route and panel, never read by the router.
   */
  gatePassByLanguage?: Record<string, number>;
  /**
   * key: target language → decayed AI-review score counts for the bucket that
   * PRODUCED the translations, kept deliberately apart from `gatePassStats`.
   * The two measure different things (an LQA gate verdict and a judge model's
   * score), and keeping one statistic per signal means either can be read,
   * weighted or disabled without disturbing the other.
   *
   * Reuses FreewayGatePassRecord verbatim by storing the score normalized to
   * [0,1]: `s += score / 100`, `n += 1`. That keeps `s <= n` — the invariant
   * the shared guard, decay and cap arithmetic all rely on — so no second copy
   * of that arithmetic exists.
   */
  judgeScoreStats?: Record<string, FreewayGatePassRecord>;
  /** key: language → mean normalized judge score (0..1). DISPLAY ONLY. */
  judgeScoreByLanguage?: Record<string, number>;
  /** EMA of 429-per-request (0..1). */
  rateLimitRate?: number;
  /** Decayed provider time and delivered strings across all languages. */
  speedStats?: FreewaySpeedRecord;
  /** Legacy EMA of latency ms per request; not used for speed scoring. */
  latencyMs?: number;
}

/** Why a Freeway bucket is cooling, when it isn't a quota wait. */
export type FreewayCooldownReason = 'provider-error';

export interface FreewayBucketState {
  /**
   * `'<baseModuleId>::<modelId>'`, e.g. `google::gemini-2.5-flash`,
   * `groq::openai/gpt-oss-120b` — but NOT always a bucket: the same table
   * also holds the reserved `credential::<moduleId>` namespace (M32's
   * `freewayCredentialKey`), whose rows carry a module's bad-credential mark in
   * `disabledReason`. Any query that iterates rows as buckets must exclude that
   * prefix.
   */
  bucketKey: string;
  cooldownUntil?: number;
  /** Set when a provider failure caused the cooldown; absent means a quota wait. */
  cooldownReason?: FreewayCooldownReason;
  disabledReason?: string;
  flapCount: number;
  stats: FreewayBucketStats;
  updatedAt: number;
}

export interface FreewayLedgerStore {
  /** Atomically add `delta` to EVERY listed window cell of `bucketKey` (upsert). */
  recordAttempt(
    bucketKey: string,
    windows: FreewayWindowRef[],
    delta: FreewayUsageDelta,
  ): Promise<void>;
  /** Read the listed window cells (missing cells come back zeroed). */
  usage(bucketKey: string, windows: FreewayWindowRef[]): Promise<FreewayWindowUsage[]>;
  /** All bucket states for the tenant (empty array when none). */
  listBuckets(): Promise<FreewayBucketState[]>;
  /** Single-row read of one bucket's state, or undefined when the row is absent. */
  getBucket(bucketKey: string): Promise<FreewayBucketState | undefined>;
  /**
   * Overwrites cooldown_until and cooldown_reason together (last write wins);
   * bumps flap_count when `flap` is true. Upserts.
   */
  setCooldown(
    bucketKey: string,
    until: number,
    opts?: { flap?: boolean; reason?: FreewayCooldownReason },
  ): Promise<void>;
  /** Clear cooldown and reset flap_count to 0. No-op when the row is absent. */
  clearCooldown(bucketKey: string): Promise<void>;
  /**
   * Reset flap_count to 0 without touching cooldown_until. Plain UPDATE, not
   * an upsert — a no-op when the row is absent or already at 0.
   */
  resetFlap(bucketKey: string): Promise<void>;
  /**
   * Mark a bucket disabled (bad credentials) or re-enabled (null). Upserts.
   * Also the writer for the `credential::<moduleId>` rows — see
   * {@link FreewayBucketState.bucketKey} — so a caller may pass either a bucket
   * key or a credential key here.
   */
  setDisabled(bucketKey: string, reason: string | null): Promise<void>;
  /** Shallow-merge `stats` into the stored stats object. Upserts. */
  mergeStats(bucketKey: string, stats: FreewayBucketStats): Promise<void>;
  /**
   * Overwrite a window cell with authoritative usage from a provider probe
   * (DeepL /v2/usage, OpenRouter /api/v1/key) — sets, does not add.
   * Unspecified counter fields are written as 0 (the cell is fully
   * overwritten, not partially patched).
   */
  syncAuthoritativeUsage(
    bucketKey: string,
    window: FreewayWindowRef,
    usage: FreewayUsageDelta,
  ): Promise<void>;
}
