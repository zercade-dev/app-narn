import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import {
  RunStatusCode,
  type BatchGroupingDimension,
  type StringEntry,
  type TagNode,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
import { apiRequest, ApiError } from '../../hooks/use-api.js';
import { useNoRouteDialog } from '../../hooks/use-no-route-dialog.js';
import { usePageRows } from '../../hooks/use-page-rows.js';
import { noteSent, saveOnItsWay, translationKey } from '../../lib/sent-texts.js';
import { reportUnsaved } from '../../lib/typed-text.js';
import { usePersistentState } from '../../hooks/use-persistent-state.js';
import { useStartedRun } from '../../hooks/use-started-run.js';
import {
  entryMatchesRun,
  entryMatchesSearch,
  orderByReviewSort,
} from '../../lib/filter-entries.js';
import { writableSubset } from '@/lib/collab-locks';
import { useLoggerStore } from '../../stores/logger-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { useRunStore } from '../../stores/run-store.js';
import { useProjectStore, accessFor } from '../../stores/project-store.js';
import { TranslateRunDialog } from './TranslateRunDialog.js';
import { UndoVersionDialog } from './UndoVersionDialog.js';
import { ComparisonToolbar } from './ComparisonToolbar.js';
import { ComparisonGrid } from './ComparisonGrid.js';
import { sortByRegistry } from '../string-table/string-table-helpers.js';
import {
  useRunCompletionNotice,
  collectRunFailureReasons,
  type RunCompletion,
} from './use-run-completion-notice.js';
import {
  COMPARE_LANG_KEY,
  COMPARE_PAGE_SIZE_KEY,
  COMPARE_REF_LANG_KEY,
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  PARSE_CONCURRENCY,
  entryHasEmptyContext,
  entryFromOrphans,
  entryHasLqaIssue,
  entryNeedsAttention,
  entryNeedsReview,
  withParsed,
} from './comparison-tab-types.js';
import { errorMessage } from '@/lib/utils';
import { canUseAi, scoped } from '../../lib/shared-project.js';

/** Stands in for the store's rows while they still belong to another project. */
const NO_ENTRIES: StringEntry[] = [];

interface ComparisonTabProps {
  projectId: string;
  sourceLanguage: string;
  activeLanguages: string[];
}

export function ComparisonTab({
  projectId,
  sourceLanguage,
  activeLanguages,
}: Readonly<ComparisonTabProps>): React.JSX.Element {
  const { t } = useTranslation('strings');
  const { t: tBatch } = useTranslation('batch');
  const { t: tLogs } = useTranslation('logs');
  // Which languages the current access (owner/collaborator + writableLanguages)
  // may WRITE — mirrors the StringTableEditor/RunsTab wiring in collab-locks.ts.
  // Reference columns stay choosable across every active language (read-any);
  // only the write-target select is scoped.
  const access = useProjectStore((s) => accessFor(s, projectId));
  const isCollaborator = access.role === 'collaborator';
  const loadedProjectId = useStringStore((s) => s.loadedProjectId);
  const entries = useStringStore((s) => (s.loadedProjectId === projectId ? s.entries : NO_ENTRIES));
  const updateEntry = useStringStore((s) => s.updateEntry);
  const bulkUpdate = useStringStore((s) => s.bulkUpdate);
  const fetchEntries = useStringStore((s) => s.fetchEntries);
  const fetchEntry = useStringStore((s) => s.fetchEntry);
  const refreshChangedEntries = useStringStore((s) => s.refreshChangedEntries);
  const fetchError = useStringStore((s) => s.error);
  // Shared with the multi-language text tab so the display sort is consistent
  // across both. 'custom' applies the Source-review similarity pre-sort.
  const orderMode = useStringStore((s) => s.filters.orderMode);
  const setFilter = useStringStore((s) => s.setFilter);
  const fetchRuns = useRunStore((s) => s.fetchRuns);
  const allRuns = useRunStore((s) => s.runs);
  const { handle: handleNoRoute, dialog: noRouteDialog } = useNoRouteDialog();

  // Per-cell in-flight retranslates, keyed by `entryId:language` (matches
  // ComparisonCell's `retranslateKey`). A Map — rather than a single slot —
  // so concurrent retranslates on different cells each resolve against their
  // own run instead of a second cell's start overwriting the first's tracked
  // run and resolver (the first cell would then spin forever and never pick
  // up its result).
  const [retranslateRuns, setRetranslateRuns] = useState<
    ReadonlyMap<string, { projectId: string; runId: string; entryId: string; language: string }>
  >(() => new Map());
  // Resolves `handleRetranslate`'s awaited completion promise for a given
  // cell key once that cell's run reaches a terminal status.
  const retranslateResolversRef = useRef(new Map<string, () => void>());
  // One-shot guard per cell key so a terminal run is only processed once even
  // if this effect re-fires before the Map-removal state update commits.
  const notifiedRetranslateKeysRef = useRef(new Set<string>());

  // Watch the run store (durable — polled, not SSE-only) for each in-flight
  // retranslate's terminal status. Generalizes StringTable/the old single-slot
  // useRunCompletionNotice usage to a Map, since several per-cell retranslates
  // can be in flight at once and React hooks can't be called a variable number
  // of times.
  useEffect(() => {
    if (retranslateRuns.size === 0) return;
    const finishedKeys: string[] = [];
    for (const [key, target] of retranslateRuns) {
      if (notifiedRetranslateKeysRef.current.has(key)) continue;
      const run = allRuns.find((r) => r.runId === target.runId);
      if (
        !run ||
        !(
          run.status === RunStatusCode.Completed ||
          run.status === RunStatusCode.Failed ||
          run.status === RunStatusCode.Cancelled
        )
      ) {
        continue;
      }
      notifiedRetranslateKeysRef.current.add(key);
      finishedKeys.push(key);

      // The project that is open by now can have the same text under the same id.
      if (target.projectId === projectId) {
        void fetchEntry(projectId, target.entryId, { afterRun: true }).then(() => {
          // Only flag the cell for review when the re-translation actually produced
          // a new value — a cancelled or fully-failed run leaves the translation
          // unchanged and should not mark it as needing review.
          if (run.status === RunStatusCode.Completed && run.failed === 0) {
            void bulkUpdate(
              projectId,
              [target.entryId],
              { translations: { [target.language]: { needsReview: true } } },
              { afterRun: true },
            );
          }
        });
      }

      retranslateResolversRef.current.get(key)?.();
      retranslateResolversRef.current.delete(key);

      if (run.failed > 0) {
        const reasons = collectRunFailureReasons(run.runId, tLogs);
        toast.warning(
          tBatch('runCompletedWithErrors', { completed: run.completed, failed: run.failed }),
          { description: reasons.length > 0 ? reasons.join(' · ') : undefined },
        );
      } else if (run.status === RunStatusCode.Completed) {
        toast.success(tBatch('runCompleted', { completed: run.completed, total: run.total }));
      }
    }
    if (finishedKeys.length > 0) {
      // Conditional, strictly size-decreasing cleanup (only removes just-
      // finished keys); cannot cascade since it never grows the map or re-adds
      // keys — safe despite the set-state-in-effect heuristic.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRetranslateRuns((prev) => {
        const next = new Map(prev);
        for (const key of finishedKeys) next.delete(key);
        return next;
      });
    }
  }, [allRuns, retranslateRuns, projectId, fetchEntry, bulkUpdate, tBatch, tLogs]);

  // Poll while any per-cell retranslate is in flight. Polling itself is
  // self-managed by the run store: `fetchRuns` (called via `applyQueuedRun`
  // below) starts its own reschedule loop whenever it observes an active run
  // and stops itself once nothing is active — see run-store.ts `fetchRuns` /
  // `pollTick`. An explicit start/stop effect here would tie the SHARED
  // global poller's lifetime to just this state slice; under concurrent
  // bulk-translate + per-cell retranslate, whichever operation's effect
  // cleanup ran first would unconditionally `stopPolling()` and tear down the
  // poller the other still-in-flight operation depends on, hanging its
  // spinner/Cancel button forever. Relying on the store's own active-run
  // bookkeeping avoids that shared-teardown hazard entirely.

  // Ensure entries are loaded when this tab is opened directly.
  useEffect(() => {
    if (projectId) void fetchEntries(projectId);
  }, [projectId, fetchEntries]);

  const [search, setSearch] = useState('');
  // The input stays controlled by `search` (so typing feels instant); the row
  // filter reads `deferredSearch` instead, so a fast typist doesn't force a
  // full row recompute on every keystroke — mirrors the 200ms debounce
  // StringTableFilters' search box uses for the same reason.
  const deferredSearch = useDeferredValue(search);
  const [untranslatedOnly, setUntranslatedOnly] = useState(false);
  const [lqaFilter, setLqaFilter] = useState(false);
  const [needsReviewFilter, setNeedsReviewFilter] = useState(false);
  const [fromOrphansFilter, setFromOrphansFilter] = useState(false);
  const [emptyContextOnly, setEmptyContextOnly] = useState(false);
  // Transient run-id filter ('' = all runs). Not persisted: a run id is
  // project-scoped and ephemeral.
  const [runIdFilter, setRunIdFilter] = useState('');
  // Clear the run filter during render when the project changes — a stale run
  // id from the previous project would otherwise hide every row.
  const [prevRunFilterProjectId, setPrevRunFilterProjectId] = useState(projectId);
  if (prevRunFilterProjectId !== projectId) {
    setPrevRunFilterProjectId(projectId);
    setRunIdFilter('');
  }
  const [mode, setMode] = useState<'raw' | 'rich'>('raw');
  const [isFlagging, setIsFlagging] = useState(false);
  const [isMarkingAllReviewed, setIsMarkingAllReviewed] = useState(false);
  const [bulkTranslateRunId, setBulkTranslateRunId] = useStartedRun('compare', projectId);
  const [translateDialogOpen, setTranslateDialogOpen] = useState(false);
  // Pairs in the about-to-run scope that would auto-apply from translation
  // memory; computed via the dry-run preview endpoint when the dialog opens.
  const [translateMemoryCount, setTranslateMemoryCount] = useState(0);
  // Distinct local Ollama models the run would route to; computed via the
  // dry-run preview endpoint when the dialog opens. ≥2 enables the
  // "run one local model at a time" toggle.
  const [translateLocalModelCount, setTranslateLocalModelCount] = useState(0);
  // The (entry, language) whose previous-versions picker is open; null keeps
  // the dialog closed.
  const [undoTarget, setUndoTarget] = useState<{ entryId: string; language: string } | null>(null);

  // Row selection for batch translation. Local to this tab on purpose: the
  // shared selection store drives the String table and the Batch tab's run
  // scope, and reusing it here would bleed selections across tabs.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const setPageSelected = useCallback((ids: string[], checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => setSelectedIds(new Set<string>()), []);

  // Candidate target languages (non-source, registry-ordered), further
  // scoped to the languages this access may WRITE — a no-op filter for
  // owners (writableSubset/canWriteLanguage always allow owners), so this is
  // byte-identical to the prior unfiltered list for them.
  const targetCandidates = useMemo(
    () =>
      writableSubset(access, sortByRegistry(activeLanguages.filter((l) => l !== sourceLanguage))),
    [activeLanguages, sourceLanguage, access],
  );

  const [selectedLanguage, setSelectedLanguage] = useState<string>(() => {
    const saved = localStorage.getItem(scoped(COMPARE_LANG_KEY)) ?? '';
    if (saved && targetCandidates.includes(saved)) return saved;
    return targetCandidates[0] ?? '';
  });

  // Reconcile during render when active languages change (the guards make
  // this converge in one re-render).
  if (targetCandidates.length === 0) {
    if (selectedLanguage !== '') setSelectedLanguage('');
  } else if (!targetCandidates.includes(selectedLanguage)) {
    setSelectedLanguage(targetCandidates[0]);
  }

  // Persist the language choice.
  useEffect(() => {
    if (selectedLanguage) localStorage.setItem(scoped(COMPARE_LANG_KEY), selectedLanguage);
  }, [selectedLanguage]);

  const targetLang = selectedLanguage;

  // Reference language (read-only comparison column, optional).
  const referenceCandidates = useMemo(
    () =>
      sortByRegistry(activeLanguages.filter((l) => l !== sourceLanguage && l !== selectedLanguage)),
    [activeLanguages, sourceLanguage, selectedLanguage],
  );

  const [referenceLanguage, setReferenceLanguage] = useState<string>(() => {
    const saved = localStorage.getItem(scoped(COMPARE_REF_LANG_KEY)) ?? '';
    if (
      saved &&
      saved !== sourceLanguage &&
      saved !== selectedLanguage &&
      activeLanguages.includes(saved)
    )
      return saved;
    return '';
  });

  // Drop reference lang (during render) if it becomes the target lang,
  // becomes source lang, or leaves active languages.
  if (
    referenceLanguage &&
    (referenceLanguage === selectedLanguage ||
      referenceLanguage === sourceLanguage ||
      !activeLanguages.includes(referenceLanguage))
  ) {
    setReferenceLanguage('');
  }

  // Persist reference language choice. Only persist a non-empty value (mirroring
  // the target-language effect) so a transient during-render clear — e.g. when
  // the reference collides with a freshly-defaulted target — does not wipe the
  // user's saved choice from storage.
  useEffect(() => {
    if (referenceLanguage) localStorage.setItem(scoped(COMPARE_REF_LANG_KEY), referenceLanguage);
  }, [referenceLanguage]);

  const rows = useMemo(() => {
    let base = entries.filter((e) => e.needsTranslation !== false);
    // Free-text search over source + translation text (independent of the
    // status filters and target language). Reads the deferred value, not
    // `search`, so this recompute lags fast typing instead of running per
    // keystroke.
    const needle = deferredSearch.trim().toLowerCase();
    if (needle) {
      base = base.filter((e) => entryMatchesSearch(e, needle));
    }
    // Run-id filter is independent of the target language: an entry matches if
    // any of its translations was produced by the selected run.
    if (runIdFilter) {
      base = base.filter((e) => entryMatchesRun(e, runIdFilter));
    }
    const anyFilterActive =
      untranslatedOnly || lqaFilter || needsReviewFilter || fromOrphansFilter || emptyContextOnly;
    const filtered =
      !anyFilterActive || !targetLang
        ? base
        : base.filter(
            (e) =>
              (untranslatedOnly && entryNeedsAttention(e, targetLang)) ||
              (lqaFilter && entryHasLqaIssue(e, targetLang)) ||
              (needsReviewFilter && entryNeedsReview(e, targetLang)) ||
              (fromOrphansFilter && entryFromOrphans(e, targetLang)) ||
              (emptyContextOnly && entryHasEmptyContext(e)),
          );
    // Display-only re-order applied last so every downstream memo (visible ids,
    // select-all, pagination) inherits it. 'custom' = Source-review pre-sort.
    return orderMode === 'custom' ? orderByReviewSort(filtered) : filtered;
  }, [
    entries,
    targetLang,
    deferredSearch,
    untranslatedOnly,
    lqaFilter,
    needsReviewFilter,
    fromOrphansFilter,
    emptyContextOnly,
    runIdFilter,
    orderMode,
  ]);

  // Ids of the currently-visible (filtered) rows. Built once per `rows` change
  // and reused for selection intersection and select-all, so a row recompute
  // doesn't re-scan the list multiple times per render.
  const visibleIds = useMemo(() => new Set(rows.map((e) => e.id)), [rows]);

  // Selection restricted to the current filtered view, so entries hidden by
  // filters (or removed) never enter a translation run. The empty-selection
  // short-circuit means a search keystroke with no selection skips the scan.
  const effectiveSelection = useMemo(() => {
    if (selectedIds.size === 0) return selectedIds;
    const next = new Set<string>();
    for (const id of selectedIds) if (visibleIds.has(id)) next.add(id);
    return next;
  }, [selectedIds, visibleIds]);

  // Ticks count as long as their rows are in the project, shown or not.
  const hasSelection = useMemo(
    () => selectedIds.size > 0 && entries.some((e) => selectedIds.has(e.id)),
    [entries, selectedIds],
  );
  // What a run covers: the ticked rows, or every row when none is ticked. Ticked
  // rows can stop matching while another run fills them, which must not turn a
  // run over three rows into one over all of them.
  const translateScope = useMemo(
    () => (hasSelection ? rows.filter((e) => selectedIds.has(e.id)) : rows),
    [hasSelection, rows, selectedIds],
  );

  // Select every entry in the current filtered view (across all pages), not
  // just the visible page that the header checkbox toggles.
  const selectAllRows = useCallback(() => {
    setSelectedIds(new Set(visibleIds));
  }, [visibleIds]);

  // Live "X/Y" progress numbers for the toolbar, sourced from SSE
  // `translation:progress` events. Best-effort/display-only: a dropped final
  // SSE event (e.g. on reconnect) just leaves this stale until the run store
  // catches up — it does NOT gate completion (see below).
  const latestBulkRun = useRunStore((s) => s.runs?.find((r) => r.runId === bulkTranslateRunId));
  // Only this run's counters: selecting the log itself would re-render the grid
  // on every flush, nearly all of which carry nothing this tab shows.
  const streamedBulkProgress = useLoggerStore((s) =>
    bulkTranslateRunId ? (s.latestProgressByRunId.get(bulkTranslateRunId) ?? null) : null,
  );
  const bulkTranslateProgress = useMemo(() => {
    if (!bulkTranslateRunId) return null;
    if (streamedBulkProgress) return streamedBulkProgress;
    // Fall back to the run store's own totals (durable — reflects the
    // polled run status even when no SSE progress event has landed yet).
    if (latestBulkRun) {
      return {
        completed: latestBulkRun.completed,
        failed: latestBulkRun.failed,
        total: latestBulkRun.total,
      };
    }
    return null;
  }, [streamedBulkProgress, bulkTranslateRunId, latestBulkRun]);

  // Completion is derived from the run store's polled status — durable,
  // unlike the SSE `translation:progress` stream, which can drop its final
  // event across a reconnect and leave the spinner/Cancel button stuck
  // forever with no refresh. Mirrors StringTable's batch-translate tracking.
  const onBulkTranslateComplete = (c: RunCompletion) => {
    setBulkTranslateRunId(null);
    if (c.failed > 0) {
      // Surface why jobs failed (e.g. "module-disabled", "no-route") instead of
      // a bare failure count — otherwise a fully-failed run (e.g. pseudo target
      // with the pseudo module disabled) looks like it failed for no reason.
      const reasons = collectRunFailureReasons(c.runId, tLogs);
      toast.warning(
        tBatch('runCompletedWithErrors', { completed: c.completed, failed: c.failed }),
        {
          description: reasons.length > 0 ? reasons.join(' · ') : undefined,
        },
      );
    } else if (c.status === RunStatusCode.Completed) {
      toast.success(tBatch('runCompleted', { completed: c.completed, total: c.total }));
    }
  };
  useRunCompletionNotice(bulkTranslateRunId, latestBulkRun ?? null, onBulkTranslateComplete);

  // Polling while a bulk-translate run is in-flight is likewise self-managed
  // by the run store (see the comment on the retranslate effect above) — the
  // `fetchRuns` call in `handleBulkTranslate` below is what arms it; no
  // explicit start/stop effect is needed (or safe under concurrency) here.

  // Pagination state. The page size is persisted as a JSON number (matching the
  // prior `String(pageSize)` writes, which round-trip through JSON unchanged);
  // the validate restricts a stored value to the offered options, falling back
  // to the default for anything else — exactly the old readPersistedPageSize.
  const [pageSize, setPageSize] = usePersistentState<number>(
    COMPARE_PAGE_SIZE_KEY,
    DEFAULT_PAGE_SIZE,
    { validate: (v): v is number => typeof v === 'number' && PAGE_SIZE_OPTIONS.includes(v) },
  );

  // What the reader chose to see: a change of it goes back to page 1. The search
  // is the deferred one, so that the page changes together with the rows.
  const viewKey = JSON.stringify([
    projectId,
    targetLang,
    deferredSearch,
    untranslatedOnly,
    lqaFilter,
    needsReviewFilter,
    fromOrphansFilter,
    emptyContextOnly,
    runIdFilter,
    pageSize,
  ]);
  // The row whose editor is open.
  const [editedId, setEditedId] = useState<string | null>(null);
  const { pageEntries, page, totalPages, setPage } = usePageRows({
    all: entries,
    matching: rows,
    editedId,
    orderMode,
    viewKey,
    pageSize,
  });

  // Compared as text, so that the list stays the same one (and the rows are not
  // drawn again) when an update brings no other tones.
  const tonesText = useMemo(() => {
    const set = new Set<string>();
    for (const entry of entries) {
      if (entry.metadata?.tone) set.add(entry.metadata.tone);
    }
    return JSON.stringify(Array.from(set).sort());
  }, [entries]);
  const knownTones = useMemo(() => JSON.parse(tonesText) as string[], [tonesText]);

  const pageIds = useMemo(
    () => pageEntries.map((e) => e.id).filter((id) => visibleIds.has(id)),
    [pageEntries, visibleIds],
  );
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => effectiveSelection.has(id));
  const somePageSelected = pageIds.some((id) => effectiveSelection.has(id));

  // Status counts for the target language column header.
  const reviewStats = useMemo(() => {
    if (!targetLang) return { translatedCount: 0, reviewedCount: 0 };
    let translatedCount = 0;
    let reviewedCount = 0;
    for (const e of rows) {
      const status = e.translations[targetLang]?.status;
      if (status === 'translated') translatedCount++;
      else if (status === 'reviewed') reviewedCount++;
    }
    return { translatedCount, reviewedCount };
  }, [rows, targetLang]);

  // Tag-parse cache (entryId::language::text). Held in state so renders only
  // read it; the effect below requests parses for whatever the current page
  // shows in rich mode.
  const [parseCache, setParseCache] = useState<ReadonlyMap<string, TagNode[]>>(() => new Map());
  // What the page still needs parsed (key to text), and the requests under way.
  const parsesRef = useRef({
    waiting: new Map<string, string>(),
    running: new Map<string, AbortController>(),
  });
  // The request effect below reads the cache through this ref, not the state
  // value, so a resolved parse does not re-run it and re-scan every key the page
  // wants. Synced in a layout effect — after commit, before that effect runs —
  // so the two never disagree.
  const parseCacheRef = useRef(parseCache);
  useLayoutEffect(() => {
    parseCacheRef.current = parseCache;
  });

  // Drop the cache when the project changes so a new project doesn't start with
  // a full, irrelevant cache. (A parse request already in flight for the old
  // project may still insert one stale entry on resolve; keys are
  // entry-id-scoped so it is harmless and FIFO-evicted.)
  const [prevParseCacheProjectId, setPrevParseCacheProjectId] = useState(projectId);
  if (prevParseCacheProjectId !== projectId) {
    setPrevParseCacheProjectId(projectId);
    setParseCache(new Map());
  }

  const getNodes = useCallback(
    (entryId: string, language: string, text: string): TagNode[] | undefined => {
      if (!text) return undefined;
      return parseCache.get(`${entryId}::${language}::${text}`);
    },
    [parseCache],
  );

  useEffect(() => {
    const wanted = new Map<string, string>();
    for (const entry of mode === 'rich' ? pageEntries : []) {
      const cellTexts: [string, string][] = [[sourceLanguage, entry.sourceText]];
      if (targetLang) cellTexts.push([targetLang, entry.translations[targetLang]?.text ?? '']);
      if (referenceLanguage) {
        cellTexts.push([referenceLanguage, entry.translations[referenceLanguage]?.text ?? '']);
      }
      for (const [language, text] of cellTexts) {
        if (text) wanted.set(`${entry.id}::${language}::${text}`, text);
      }
    }
    // Only a text that is no longer shown is given up. A run changes a few rows
    // at a time, and the requests for the others must not start over each time.
    const parses = parsesRef.current;
    for (const [key, controller] of parses.running) {
      if (wanted.has(key)) continue;
      controller.abort();
      parses.running.delete(key);
    }
    parses.waiting = new Map(
      [...wanted].filter(([key]) => !parses.running.has(key) && !parseCacheRef.current.has(key)),
    );
    const startWaiting = () => {
      for (const [key, text] of parses.waiting) {
        if (parses.running.size >= PARSE_CONCURRENCY) return;
        parses.waiting.delete(key);
        const controller = new AbortController();
        parses.running.set(key, controller);
        void apiRequest<TagNode[]>(`/projects/${projectId}/parse-tags`, {
          method: 'POST',
          body: JSON.stringify({ text }),
          signal: controller.signal,
        })
          .catch((err: unknown): TagNode[] => {
            if (!controller.signal.aborted && err instanceof Error) {
              console.warn('parse-tags failed', err.message);
            }
            return [{ type: 'text', content: text }];
          })
          .then((nodes) => {
            // An abort is the page or mode moving on, not a parse failure:
            // caching the plain-text fallback here would pin the raw source in
            // place for the next visit.
            if (controller.signal.aborted) return;
            parses.running.delete(key);
            setParseCache((prev) => withParsed(prev, key, nodes));
            startWaiting();
          });
      }
    };
    startWaiting();
  }, [mode, pageEntries, sourceLanguage, targetLang, referenceLanguage, projectId]);
  useEffect(() => {
    const { running } = parsesRef.current;
    return () => {
      for (const controller of running.values()) controller.abort();
      running.clear();
    };
  }, []);

  // The rows are memoized, so their handlers must stay the same while a run
  // changes the list: they look an entry up here and do not close over it.
  const entriesRef = useRef(entries);
  useLayoutEffect(() => {
    entriesRef.current = entries;
  });
  const findEntry = useCallback((id: string) => entriesRef.current.find((e) => e.id === id), []);

  const saveRecord = useCallback(
    (
      entryId: string,
      language: string,
      content: Omit<TranslationRecord, 'timestamp'>,
      { isTyped = false, over }: { isTyped?: boolean; over?: string } = {},
    ) => {
      const record = { ...content, timestamp: Date.now() };
      const stored = findEntry(entryId)?.translations[language];
      const translations = { [language]: record };
      const save = updateEntry(projectId, entryId, { translations }, { over });
      noteSent(translationKey(projectId, entryId, language), { record, stored, save, isTyped });
      return save;
    },
    [projectId, updateEntry, findEntry],
  );

  const handleSaveTranslation = useCallback(
    async (entryId: string, language: string, text: string, over?: string): Promise<void> => {
      // The text shown before this edit; restoring it is the Undo action below.
      const prior = findEntry(entryId)?.translations[language];
      const priorText = prior?.text ?? '';
      try {
        await saveRecord(
          entryId,
          language,
          {
            text,
            status: text ? 'translated' : 'pending',
            moduleId: 'manual',
            needsReview: Boolean(text),
            ...(prior?.reviewSource ? { reviewSource: prior.reviewSource } : {}),
          },
          { isTyped: text !== '', over },
        );
        // Offer to undo back to the prior record. Only when text actually
        // changed and there was a non-empty prior value to restore. Restores
        // the full prior record (status/needsReview/moduleId) — not just text —
        // so an undo does not silently re-flag a previously reviewed cell.
        if (prior && priorText && priorText !== text) {
          toast.success(t('compare.editSaved'), {
            action: {
              label: t('compare.undo'),
              onClick: () => {
                saveRecord(entryId, language, prior, { over: text }).catch((err: unknown) => {
                  toast.error(errorMessage(err, 'Failed to undo'));
                });
              },
            },
          });
        }
      } catch (err) {
        reportUnsaved(err, { projectId, entryId, language, text }, 'Failed to save translation');
      }
    },
    [projectId, saveRecord, findEntry, t],
  );

  const handleRestoreVersion = useCallback(
    async (version: { text: string; moduleId: string; timestamp: number }): Promise<void> => {
      if (!undoTarget) return;
      const prior = entries.find((e) => e.id === undoTarget.entryId)?.translations[
        undoTarget.language
      ];
      try {
        await saveRecord(undoTarget.entryId, undoTarget.language, {
          text: version.text,
          status: 'translated',
          moduleId: 'manual',
          needsReview: true,
          ...(prior?.reviewSource ? { reviewSource: prior.reviewSource } : {}),
        });
        toast.success(t('compare.undoRestored'));
      } catch (err) {
        toast.error(errorMessage(err, 'Failed to restore version'));
        throw err;
      }
    },
    [undoTarget, saveRecord, entries, t],
  );

  const handleRetranslate = useCallback(
    async (entryId: string, language: string): Promise<void> => {
      const key = `${entryId}:${language}`;
      const completionPromise = new Promise<void>((resolve) => {
        retranslateResolversRef.current.set(key, resolve);
      });
      const applyQueuedRun = (result: { runId: string; total: number }) => {
        // A retry of a previously-terminal run at this key would otherwise be
        // skipped as already-notified.
        notifiedRetranslateKeysRef.current.delete(key);
        setRetranslateRuns((prev) => {
          const next = new Map(prev);
          next.set(key, { projectId, runId: result.runId, entryId, language });
          return next;
        });
        void fetchRuns(projectId);
        toast.info('Re-translation queued');
      };
      try {
        const result = await apiRequest<{ runId: string; total: number }>(
          `/projects/${projectId}/translate`,
          {
            method: 'POST',
            body: JSON.stringify({
              entryIds: [entryId],
              targetLanguages: [language],
              reTranslate: true,
            }),
            vaultRetryKey: key,
            onVaultLockedRetry: applyQueuedRun,
          },
        );
        applyQueuedRun(result);
        await completionPromise;
      } catch (err) {
        // Resolve the leaked completion promise and clear the stashed resolver
        // before bailing — otherwise the awaited promise stays pending forever
        // and the resolver map is left holding a stale entry for this cell.
        retranslateResolversRef.current.get(key)?.();
        retranslateResolversRef.current.delete(key);
        if (err instanceof ApiError && err.status === 423) return;
        // A refused run (no routing rule for this language) gets the actionable
        // dialog instead of a toast; every other failure is unchanged.
        if (handleNoRoute(err)) return;
        toast.error(errorMessage(err, 'Failed to queue re-translation'));
      }
    },
    [projectId, fetchRuns, handleNoRoute],
  );

  // Marks the texts these rows show as reviewed, and says how many. The server leaves
  // out one that was replaced since: nobody has read the new one.
  const markReviewed = useCallback(
    async (shown: StringEntry[], language: string): Promise<number> => {
      const timestamps: Record<string, number> = {};
      await Promise.all(
        shown.map(async (entry) => {
          const save = saveOnItsWay(translationKey(projectId, entry.id, language));
          // A text that was just typed counts once it is saved. If that fails, the row
          // shows the old one again, which is not what was meant.
          const record = save ? await save : entry.translations[language];
          if (record?.text) timestamps[entry.id] = record.timestamp;
        }),
      );
      const ids = Object.keys(timestamps);
      if (ids.length === 0) return 0;
      const marked = await bulkUpdate(
        projectId,
        ids,
        { translations: { [language]: { status: 'reviewed', needsReview: false } } },
        { timestamps },
      );
      const skipped = ids.length - marked;
      if (skipped > 0) {
        toast.warning(t('review:approveSkipped', { count: skipped }));
        // The new texts come by themselves, too, only later.
        await refreshChangedEntries(projectId).catch(() => {});
      }
      return marked;
    },
    [projectId, refreshChangedEntries, bulkUpdate, t],
  );

  const handleMarkReviewed = useCallback(
    async (entryId: string, language: string): Promise<void> => {
      const entry = findEntry(entryId);
      if (!entry?.translations[language]) return;
      try {
        await markReviewed([entry], language);
      } catch (err) {
        toast.error(errorMessage(err, 'Failed to mark as reviewed'));
      }
    },
    [findEntry, markReviewed],
  );

  const handleSaveContext = useCallback(
    async (entryId: string, value: string): Promise<void> => {
      try {
        await updateEntry(projectId, entryId, { context: value });
      } catch (err) {
        toast.error(errorMessage(err, t('contextMenu.updateFailed'), t));
      }
    },
    [projectId, updateEntry, t],
  );

  const handleSaveTone = useCallback(
    async (entryId: string, value: string): Promise<void> => {
      const entry = findEntry(entryId);
      try {
        await updateEntry(projectId, entryId, { metadata: { ...entry?.metadata, tone: value } });
      } catch (err) {
        toast.error(errorMessage(err, t('contextMenu.updateFailed'), t));
      }
    },
    [projectId, updateEntry, findEntry, t],
  );

  const handleToggleIgnored = useCallback(
    async (entryId: string): Promise<void> => {
      const entry = findEntry(entryId);
      try {
        await updateEntry(projectId, entryId, { ignored: !entry?.ignored });
      } catch (err) {
        toast.error(errorMessage(err, t('contextMenu.updateFailed'), t));
      }
    },
    [projectId, updateEntry, findEntry, t],
  );

  const openUndo = useCallback(
    (entryId: string, language: string) => setUndoTarget({ entryId, language }),
    [],
  );

  const handleFlagAllNeedsReview = useCallback(async (): Promise<void> => {
    if (!targetLang) return;
    const ids = rows.filter((e) => e.translations[targetLang]?.text).map((e) => e.id);
    if (ids.length === 0) {
      toast.error(t('compare.flagAllNeedsReviewNone'));
      return;
    }
    setIsFlagging(true);
    try {
      await bulkUpdate(projectId, ids, {
        translations: { [targetLang]: { needsReview: true } },
      });
      toast.success(t('compare.flagAllNeedsReviewDone', { count: ids.length }));
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to flag translations'));
    } finally {
      setIsFlagging(false);
    }
  }, [projectId, targetLang, rows, bulkUpdate, t]);

  const handleMarkAllReviewed = useCallback(async (): Promise<void> => {
    if (!targetLang) return;
    const shown = rows.filter((e) => e.translations[targetLang]?.status === 'translated');
    if (shown.length === 0) {
      toast.error(t('compare.markAllReviewedNone'));
      return;
    }
    setIsMarkingAllReviewed(true);
    try {
      const count = await markReviewed(shown, targetLang);
      if (count > 0) toast.success(t('compare.markAllReviewedDone', { count }));
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to mark translations as reviewed'));
    } finally {
      setIsMarkingAllReviewed(false);
    }
  }, [targetLang, rows, markReviewed, t]);

  const openTranslateDialog = useCallback(async (): Promise<void> => {
    if (!targetLang) return;
    setTranslateMemoryCount(0);
    setTranslateLocalModelCount(0);
    setTranslateDialogOpen(true);
    // The dialog defaults to "only fill untranslated entries", so preview the
    // memory count against exactly that scope — counting already-translated
    // entries (which a default run skips) would over-state the warning.
    const ids = translateScope.filter((e) => !e.translations[targetLang]?.text).map((e) => e.id);
    if (ids.length === 0) return;
    try {
      const { memoryCount } = await apiRequest<{ memoryCount: number; total: number }>(
        `/projects/${projectId}/translate/memory-preview`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entryIds: ids, targetLanguages: [targetLang] }),
        },
      );
      setTranslateMemoryCount(memoryCount);
    } catch {
      // Preview is advisory; a failed lookup just hides the warning.
    }
    try {
      const { models } = await apiRequest<{ models: Array<{ model: string }> }>(
        `/projects/${projectId}/translate/local-model-preview`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entryIds: ids, targetLanguages: [targetLang] }),
        },
      );
      setTranslateLocalModelCount(models.length);
    } catch {
      // Preview is advisory; a failed lookup leaves the toggle hidden.
    }
  }, [projectId, targetLang, translateScope]);

  const handleBulkTranslate = useCallback(
    async (opts: {
      reTranslate: boolean;
      useReference: boolean;
      disableMemory: boolean;
      batchGrouping?: BatchGroupingDimension;
      ignoreBatchSizeLimit?: boolean;
      customBatchSize?: number;
      splitByModel?: boolean;
    }): Promise<void> => {
      if (!targetLang) return;
      const ids = opts.reTranslate
        ? translateScope.map((e) => e.id)
        : translateScope.filter((e) => !e.translations[targetLang]?.text).map((e) => e.id);
      if (ids.length === 0) {
        toast.error(t('compare.translateNothingToDo'));
        return;
      }
      try {
        const result = await apiRequest<{ runId: string; total: number }>(
          `/projects/${projectId}/translate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              entryIds: ids,
              targetLanguages: [targetLang],
              reTranslate: opts.reTranslate,
              ...(opts.useReference && referenceLanguage ? { referenceLanguage } : {}),
              ...(opts.disableMemory ? { disableMemory: true } : {}),
              ...(opts.batchGrouping !== undefined
                ? {
                    batchGrouping: opts.batchGrouping,
                    ignoreBatchSizeLimit: opts.ignoreBatchSizeLimit ?? false,
                  }
                : {}),
              ...(opts.customBatchSize !== undefined
                ? { customBatchSize: opts.customBatchSize }
                : {}),
              ...(opts.splitByModel ? { splitByModel: true } : {}),
            }),
          },
        );
        setBulkTranslateRunId(result.runId);
        // Ensures the run store observes this run (and starts polling it) even
        // before the effect above re-runs, so completion is derived from run
        // status rather than depending solely on the SSE progress stream.
        void fetchRuns(projectId);
        setTranslateDialogOpen(false);
      } catch (err) {
        if (handleNoRoute(err)) return;
        toast.error(errorMessage(err, 'Failed to start translation'));
      }
    },
    [
      projectId,
      targetLang,
      translateScope,
      referenceLanguage,
      t,
      fetchRuns,
      handleNoRoute,
      setBulkTranslateRunId,
    ],
  );

  const handleBulkTranslateCancel = useCallback(async (): Promise<void> => {
    if (!bulkTranslateRunId) return;
    try {
      await apiRequest(`/projects/${projectId}/translate/${bulkTranslateRunId}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore cancel errors
    }
    setBulkTranslateRunId(null);
    // `batch:runCancelled` ends in a colon that nothing appends to — this is
    // its only call site, and always has been — so the colon comes off here.
    //
    // Strip either width. A CJK locale writes the full-width "：" its
    // typography calls for, and stripping only the ASCII one would leave it
    // dangling at the end of the toast. No shipped locale trips that today
    // because the Japanese batch found it and wrote its value with no colon at
    // all; the widened strip is so the next CJK locale does not have to.
    //
    // (An earlier version of this comment said the string was shared with a
    // context that appends a reason. That was inferred from the colon and was
    // never true.)
    toast.info(
      tBatch('runCancelled')
        .replace(/[:：]\s*$/u, '')
        .trim(),
    );
  }, [projectId, bulkTranslateRunId, setBulkTranslateRunId, tBatch]);

  // Minimum readable width per flexible (non-checkbox) column. With `1fr`
  // columns the grid otherwise squishes to fit any width; pinning a min width
  // makes the matrix scroll horizontally inside its overflow-auto container on
  // narrow/phone viewports instead of collapsing. Header and rows share this so
  // their sticky columns stay aligned while scrolling.
  const MIN_FLEX_COL_PX = 240;
  const flexColCount = 2 + (targetLang ? 1 : 0) + (referenceLanguage ? 1 : 0);
  // The boxes in front only choose what the AI translates.
  const colTemplate = `${canUseAi ? '36px ' : ''}repeat(${flexColCount}, minmax(0, 1fr))`;
  const gridMinWidth = (canUseAi ? 36 : 0) + flexColCount * MIN_FLEX_COL_PX;

  // Only the first load of a project shows this; a reload keeps the rows and an
  // open editor on screen, and a failed first load falls through.
  if (!fetchError && loadedProjectId !== projectId) {
    return (
      <div
        className="flex items-center justify-center h-full text-muted-foreground text-sm"
        data-testid="comparison-tab-loading"
      >
        {t('compare.loading')}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="comparison-tab">
      {noRouteDialog}
      {isCollaborator && (
        <div
          className="px-3 py-1.5 text-xs text-muted-foreground border-b border-border shrink-0"
          data-testid="comparison-collab-hint"
        >
          {t('collab:locks.compareTargetsScoped')}
        </div>
      )}
      <ComparisonToolbar
        search={search}
        onSearchChange={setSearch}
        selectedLanguage={selectedLanguage}
        onSelectedLanguageChange={setSelectedLanguage}
        targetCandidates={targetCandidates}
        referenceLanguage={referenceLanguage}
        onReferenceLanguageChange={setReferenceLanguage}
        referenceCandidates={referenceCandidates}
        untranslatedOnly={untranslatedOnly}
        onUntranslatedOnlyChange={setUntranslatedOnly}
        lqaFilter={lqaFilter}
        onLqaFilterChange={setLqaFilter}
        needsReviewFilter={needsReviewFilter}
        onNeedsReviewFilterChange={setNeedsReviewFilter}
        fromOrphansFilter={fromOrphansFilter}
        onFromOrphansFilterChange={setFromOrphansFilter}
        emptyContextOnly={emptyContextOnly}
        onEmptyContextOnlyChange={setEmptyContextOnly}
        projectId={projectId}
        runIdFilter={runIdFilter}
        onRunIdFilterChange={setRunIdFilter}
        mode={mode}
        onModeChange={setMode}
        targetLang={targetLang}
        rowsLength={rows.length}
        onFlagAllNeedsReview={handleFlagAllNeedsReview}
        isFlagging={isFlagging}
        onMarkAllReviewed={handleMarkAllReviewed}
        isMarkingAllReviewed={isMarkingAllReviewed}
        bulkTranslateRunId={bulkTranslateRunId}
        bulkTranslateProgress={bulkTranslateProgress}
        onBulkTranslateCancel={handleBulkTranslateCancel}
        onOpenTranslateDialog={openTranslateDialog}
        hasSelection={hasSelection}
        effectiveSelectionSize={effectiveSelection.size}
        onSelectAllRows={selectAllRows}
        onClearSelection={clearSelection}
        orderMode={orderMode ?? 'import'}
        onOrderModeChange={setFilter}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        safePage={page}
        totalPages={totalPages}
        onPrevPage={() => setPage(Math.max(1, page - 1))}
        onNextPage={() => setPage(Math.min(totalPages, page + 1))}
      />

      <ComparisonGrid
        isCollaborator={isCollaborator}
        colTemplate={colTemplate}
        gridMinWidth={gridMinWidth}
        sourceLanguage={sourceLanguage}
        targetLang={targetLang}
        referenceLanguage={referenceLanguage}
        reviewStats={reviewStats}
        mode={mode}
        pageEntries={pageEntries}
        pageIds={pageIds}
        allPageSelected={allPageSelected}
        somePageSelected={somePageSelected}
        onPageSelectedChange={setPageSelected}
        effectiveSelection={effectiveSelection}
        onToggleSelected={toggleSelected}
        getNodes={getNodes}
        onSaveTranslation={handleSaveTranslation}
        onEdit={setEditedId}
        onRetranslate={handleRetranslate}
        onMarkReviewed={handleMarkReviewed}
        onSaveContext={handleSaveContext}
        onSaveTone={handleSaveTone}
        knownTones={knownTones}
        onOpenUndo={openUndo}
        onToggleIgnored={handleToggleIgnored}
        projectId={projectId}
      />

      <TranslateRunDialog
        open={translateDialogOpen}
        onOpenChange={setTranslateDialogOpen}
        scopeCount={translateScope.length}
        scopeIsSelection={hasSelection}
        referenceLanguage={referenceLanguage}
        memoryCount={translateMemoryCount}
        localModelCount={translateLocalModelCount}
        onStart={(opts) => void handleBulkTranslate(opts)}
      />

      <UndoVersionDialog
        open={undoTarget !== null}
        onOpenChange={(open) => {
          if (!open) setUndoTarget(null);
        }}
        language={undoTarget?.language ?? ''}
        record={
          undoTarget
            ? entries.find((e) => e.id === undoTarget.entryId)?.translations[undoTarget.language]
            : undefined
        }
        onRestore={handleRestoreVersion}
      />
    </div>
  );
}
