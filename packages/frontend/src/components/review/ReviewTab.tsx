import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  ListChecks,
  Loader2,
  Pencil,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import { RunStatusCode, type Glossary, type TranslationRecord } from '@zercade-dev/narn-shared';
import { apiRequest, ApiError } from '../../hooks/use-api.js';
import { useTypedText } from '../../hooks/use-typed-text.js';
import { useVaultRetryAction } from '../../hooks/use-vault-retry-action.js';
import { useNoRouteDialog } from '../../hooks/use-no-route-dialog.js';
import { useStringStore } from '../../stores/string-store.js';
import { useRunStore } from '../../stores/run-store.js';
import { useProjectStore, accessFor } from '../../stores/project-store.js';
import { writableSubset } from '@/lib/collab-locks';
import { toast } from '@/lib/toast';
import { cn, errorMessage } from '@/lib/utils';
import { awaitsOrphanReview } from '@/lib/filter-entries';
import { canUseAi } from '@/lib/shared-project';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ContextEditor } from '../comparison/ContextEditor.js';
import { ReadOnlyNote } from '../comparison/ReadOnlyNote.js';
import { ReviewProgressCard } from './ReviewProgressCard.js';
import {
  DiffLegend,
  DiffText,
  GlossaryHintList,
  LqaIssueList,
  ReviewCardShell,
  glossaryHints as computeGlossaryHints,
  useFullGlossaries,
  useReviewShortcuts,
  type ShortcutMap,
} from './review-shared.js';
import { LanguageBadgeLabel } from './LanguageBadgeLabel.js';
import { AllReviewItemsDialog } from './AllReviewItemsDialog.js';
import {
  isUnchangedAndPassing,
  itemKey,
  withKeys,
  withoutKeys,
  type ReviewItem,
} from './review-tab-types.js';
import { originLabel } from '@/lib/translation-origin';
import {
  giveUpTyped,
  isUnsent,
  noteSent,
  recordToEdit,
  saveOnItsWay,
  translationKey,
} from '@/lib/sent-texts';
import { reportUnsaved } from '@/lib/typed-text';
import { formatDateAndTime } from '../../lib/project-display.js';

type ReviewFilter = 'needsReview' | 'fromOrphans' | 'flagged';

interface ReviewTabProps {
  projectId: string;
}

/**
 * The card whose editor is open, what is typed there, and the filter it was opened
 * under. The card stays in that queue until the editor closes, even if a run
 * overwrites its record and it no longer matches: the typed text would go with it.
 */
interface EditedCard {
  key: string;
  filter: ReviewFilter;
  /** What the editor started with, or what it has sent since. */
  record: TranslationRecord;
  draft: string;
  /** It closes once its text is saved, unless the reviewer has typed on. */
  wasSent?: boolean;
}

/**
 * Starts afresh with every project: what is open in the editor or still on its way
 * belongs to one of them, and a copy has the same texts under the same ids.
 */
export function ReviewTab({ projectId }: Readonly<ReviewTabProps>) {
  return <ProjectReview key={projectId} projectId={projectId} />;
}

function ProjectReview({ projectId }: Readonly<ReviewTabProps>) {
  const { t } = useTranslation('review');
  const { t: tBatch } = useTranslation('batch');
  const entries = useStringStore((s) => s.entries);
  // Only the first load of a project counts, and one that failed falls through.
  const isLoading = useStringStore(
    (s) => s.entries.length === 0 && s.loadedProjectId !== projectId && !s.error,
  );
  const fetchEntries = useStringStore((s) => s.fetchEntries);
  const updateEntry = useStringStore((s) => s.updateEntry);
  const fetchEntry = useStringStore((s) => s.fetchEntry);
  const bulkUpdate = useStringStore((s) => s.bulkUpdate);
  const fetchRuns = useRunStore((s) => s.fetchRuns);
  const sourceLanguage = useProjectStore(
    (s) => s.projects.find((p) => p.id === projectId)?.sourceLanguage,
  );
  // Which languages the current access (owner/collaborator + writableLanguages)
  // may WRITE — mirrors the Compare/Strings-editor wiring (collab-locks.ts).
  // Manual review only ever touches the record it's reviewing (approve/edit/
  // retranslate all write), so the per-language queue selector itself is
  // scoped rather than any one action.
  const access = useProjectStore((s) => accessFor(s, projectId));
  const isCollaborator = access.role === 'collaborator';

  const [retranslateRun, setRetranslateRun] = useState<{
    runId: string;
    entryId: string;
    language: string;
  } | null>(null);
  const latestRun = useRunStore((s) => s.runs?.find((r) => r.runId === retranslateRun?.runId));
  const notifiedRetranslateRunId = useRef<string | null>(null);

  // Capture re-translation run completion during render (transition-based).
  // Clearing retranslateRun detaches `latestRun`, so the notification effect
  // below reads the captured notice instead of the store.
  const retranslateRunStatus = latestRun?.status;
  const [prevRetranslateStatus, setPrevRetranslateStatus] =
    useState<typeof retranslateRunStatus>(undefined);
  const [retranslateNotice, setRetranslateNotice] = useState<{
    runId: string;
    entryId: string;
    language: string;
    status: RunStatusCode;
    completed: number;
    failed: number;
    total: number;
  } | null>(null);

  if (prevRetranslateStatus !== retranslateRunStatus) {
    setPrevRetranslateStatus(retranslateRunStatus);

    const isFinished =
      retranslateRunStatus === RunStatusCode.Completed ||
      retranslateRunStatus === RunStatusCode.Failed ||
      retranslateRunStatus === RunStatusCode.Cancelled;

    if (latestRun && retranslateRun && isFinished) {
      setRetranslateNotice({
        runId: retranslateRun.runId,
        entryId: retranslateRun.entryId,
        language: retranslateRun.language,
        status: retranslateRunStatus,
        completed: latestRun.completed,
        failed: latestRun.failed,
        total: latestRun.total,
      });
      setRetranslateRun(null);
    }
  }

  // Once per finished run: refresh the entry so the queue shows the new text,
  // re-flag it for review (the engine clears needsReview on overwrite), and
  // notify the user. The re-flag is retried once on a transient failure (a
  // flaky refetch/update must not silently drop the entry unreviewed out of
  // the queue), and any remaining failure is caught and toasted rather than
  // left as an unhandled promise rejection.
  useEffect(() => {
    if (!retranslateNotice || notifiedRetranslateRunId.current === retranslateNotice.runId) return;
    notifiedRetranslateRunId.current = retranslateNotice.runId;

    const { entryId, language, status, completed, failed, total } = retranslateNotice;
    const reflagForReview = async (): Promise<void> => {
      await fetchEntry(projectId, entryId);
      await bulkUpdate(projectId, [entryId], {
        translations: { [language]: { needsReview: true } },
      });
    };
    void reflagForReview()
      .catch(() => reflagForReview())
      .catch((err) => {
        toast.error(errorMessage(err, t('actionFailed')));
      });

    if (failed > 0) {
      toast.warning(tBatch('runCompletedWithErrors', { completed, failed }));
    } else if (status === RunStatusCode.Completed) {
      toast.success(tBatch('runCompleted', { completed, total }));
    }
  }, [retranslateNotice, projectId, fetchEntry, bulkUpdate, t, tBatch]);

  // Ensure entries are loaded when this tab is opened directly.
  useEffect(() => {
    if (projectId) void fetchEntries(projectId);
  }, [projectId, fetchEntries]);

  // Full glossaries (with terms) for this project, so the reviewer can see the
  // glossary terms that apply to the current entry and their target wording.
  const { glossaries, loading: glossariesLoading } = useFullGlossaries(projectId);

  // Which slice of the queue to show: translations still awaiting review
  // (needsReview === true), the subset of those accepted from the Orphans tab
  // (reviewSource === 'orphan'), or ones the reviewer set aside via Flag
  // (status === 'flagged', needsReview cleared).
  const [filter, setFilter] = useState<ReviewFilter>('needsReview');

  const [editedCard, setEditedCard] = useState<EditedCard | null>(null);
  const editing = editedCard !== null;
  const heldKey = editedCard?.filter === filter ? editedCard.key : null;
  const editedCardRef = useRef(editedCard);
  useEffect(() => {
    editedCardRef.current = editedCard;
  }, [editedCard]);

  // The cards whose approval waits for a save.
  const [waiting, setWaiting] = useState<Set<string>>(new Set());

  // (entry, language) keys approved this session but not yet confirmed by the
  // store refresh. Approving drops the card optimistically (smoother review);
  // a failed request removes the key again so the card reappears.
  const [optimisticApproved, setOptimisticApproved] = useState<Set<string>>(new Set());

  // "View all" overview dialog + its in-flight Approve-all state. The overview
  // lists the items that were pending in the language under review when it was
  // opened; Approve all sends them to the TM in one request.
  const [allItemsOpen, setAllItemsOpen] = useState(false);
  const [openedItems, setOpenedItems] = useState<ReviewItem[]>([]);
  const [approvingAll, setApprovingAll] = useState(false);

  // Per-language review queues for the active filter, built in one pass: each
  // language maps to its ordered list of (entry, record) items awaiting review.
  // Reviewing happens one language at a time, so the queue is sliced by the
  // selected language rather than flattening every language together.
  const queuesByLanguage = useMemo(() => {
    const map = new Map<string, ReviewItem[]>();
    for (const entry of entries) {
      if (entry.needsTranslation === false) continue;
      for (const [language, record] of Object.entries(entry.translations)) {
        if (!record) continue;
        const key = itemKey(entry.id, language);
        // Hide cards approved optimistically until the store catches up.
        if (optimisticApproved.has(key)) continue;
        const match =
          filter === 'needsReview'
            ? record.needsReview === true
            : filter === 'fromOrphans'
              ? awaitsOrphanReview(record)
              : record.status === 'flagged';
        if (!match && key !== heldKey) continue;
        let queue = map.get(language);
        if (!queue) {
          queue = [];
          map.set(language, queue);
        }
        queue.push({ entry, language, record });
      }
    }
    return map;
  }, [entries, filter, heldKey, optimisticApproved]);

  // Languages that have at least one pending item under the active filter,
  // sorted by code, further scoped to the languages this access may WRITE —
  // a no-op filter for owners (writableSubset always allows owners), so this
  // is byte-identical to the prior unfiltered list for them. These
  // populate the language selector; the effectiveLanguage fallback below
  // already handles the queue shrinking out from under a stale selection.
  const availableLanguages = useMemo(
    () =>
      writableSubset(
        access,
        [...queuesByLanguage.keys()].sort((a, b) => a.localeCompare(b)),
      ),
    [queuesByLanguage, access],
  );

  // The language being reviewed. The one on screen stays for as long as it has
  // pending items, so a run that stores texts of another language never moves the
  // reviewer. When it is drained, and after a filter switch, it is the one picked
  // by hand if that is pending, else the first available language to clear next.
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(null);
  const [shownLanguage, setShownLanguage] = useState<string | null>(null);
  const effectiveLanguage =
    [shownLanguage, selectedLanguage].find((l) => l !== null && availableLanguages.includes(l)) ??
    availableLanguages[0] ??
    null;

  // Queue for the language under review (already filtered by the active filter).
  // Memoized so its identity is stable across renders — the check for a changed
  // queue below compares it.
  const items = useMemo(
    () => (effectiveLanguage ? (queuesByLanguage.get(effectiveLanguage) ?? []) : []),
    [effectiveLanguage, queuesByLanguage],
  );

  const [index, setIndex] = useState(0);
  // Restart the queue at the top whenever the language under review changes
  // (user pick, filter switch, or auto-advance after draining a language).
  if (shownLanguage !== effectiveLanguage) {
    setShownLanguage(effectiveLanguage);
    setIndex(0);
  }
  // Keep the shown card in view when the queue changes under it (a run or another
  // tab adds or removes an earlier item): if the card shown before the change
  // is still queued at a different position, follow it. When the card itself
  // left the queue, the index stays and the next item slides in. Language and
  // filter changes keep their own restart-from-the-top behavior.
  // `shownIndex` applies a follow in this same render pass, so the key-change
  // reset below never sees an intermediate card and an open edit survives.
  let shownIndex = index;
  const [prevQueue, setPrevQueue] = useState({ items, language: effectiveLanguage, filter });
  if (prevQueue.items !== items) {
    setPrevQueue({ items, language: effectiveLanguage, filter });
    if (
      prevQueue.language === effectiveLanguage &&
      prevQueue.filter === filter &&
      prevQueue.items.length > 0
    ) {
      const shown = prevQueue.items[Math.min(index, prevQueue.items.length - 1)];
      const shownKey = itemKey(shown.entry.id, shown.language);
      const at = items.findIndex((it) => itemKey(it.entry.id, it.language) === shownKey);
      if (at !== -1 && at !== index) {
        shownIndex = at;
        setIndex(at);
      }
    }
  }
  const safeIndex = Math.min(shownIndex, Math.max(0, items.length - 1));
  const current: ReviewItem | undefined = items[safeIndex];

  // Glossaries assigned to the current entry (the whole glossary applies because
  // at least one of its terms occurs in the source). Names resolved from the
  // loaded full glossaries; stale/disabled assignments not in the set are dropped.
  const assignedGlossaries = useMemo(() => {
    if (!current) return [];
    const assigned = current.entry.assignedGlossaryIds ?? [];
    return assigned
      .map((id) => glossaries.find((g) => g.id === id))
      .filter((g): g is Glossary => Boolean(g))
      .map((g) => ({ id: g.id, name: g.name }));
  }, [current, glossaries]);

  // Glossary terms that actually occur in the current entry's source text,
  // paired with their wording for the current target language. Mirrors the
  // server's word-boundary matching (M20 GlossaryAssigner) so the reviewer
  // sees exactly the terms the engine would have applied.
  const glossaryHints = useMemo(
    () =>
      current
        ? computeGlossaryHints(
            current.entry.sourceText,
            glossaries,
            current.entry.assignedGlossaryIds ?? [],
          )
        : [],
    [current, glossaries],
  );

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Display-only back-translation of the current target text into the source
  // language. Never persisted — shown purely as a reviewer reference.
  const [backTranslating, setBackTranslating] = useState(false);
  const [backTranslation, setBackTranslation] = useState<string | null>(null);

  // Reset editing + back-translation state during render whenever the current
  // item changes (a reference from the previous entry must not leak across). A
  // back-translation also goes when only the text it was made from is replaced;
  // an open editor stays then.
  const currentKey = current ? itemKey(current.entry.id, current.language) : '';
  const textKey = current ? translationKey(projectId, current.entry.id, current.language) : '';
  const hasUnsaved = editedCard !== null && isUnsent(textKey, editedCard.draft, editedCard.record);
  useTypedText(
    hasUnsaved && current
      ? {
          projectId,
          entryId: current.entry.id,
          language: current.language,
          text: editedCard.draft,
        }
      : null,
  );
  // "Check with AI" opens another tab, and the typed text would go with this one.
  const warningCheck = hasUnsaved ? 'unsaved' : 'offer';
  const isWaiting = waiting.has(currentKey);
  // The server approves no empty text.
  const hasText = Boolean(editedCard ? editedCard.draft : current?.record.text);
  const currentText = current?.record.text;
  const [prevCard, setPrevCard] = useState({ key: currentKey, text: currentText });
  if (prevCard.key !== currentKey || prevCard.text !== currentText) {
    setPrevCard({ key: currentKey, text: currentText });
    if (prevCard.key !== currentKey) setEditedCard(null);
    setBackTranslation(null);
    setBackTranslating(false);
  }

  // Tracks the latest card for `handleBackTranslate`'s stale-response guard below
  // (mirrors GlossaryTab's `selectedGlossaryIdRef` pattern) — synced in an effect
  // (not during render) so an async callback can tell whether the card and text it
  // was fired for are still the ones displayed.
  const currentCardRef = useRef({ key: currentKey, text: currentText });
  useEffect(() => {
    currentCardRef.current = { key: currentKey, text: currentText };
  }, [currentKey, currentText]);

  useEffect(() => {
    if (editing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [editing]);

  const goNext = useCallback(() => {
    setIndex((i) => Math.min(i + 1, Math.max(0, items.length - 1)));
  }, [items.length]);

  const goPrev = useCallback(() => {
    setIndex((i) => Math.max(i - 1, 0));
  }, []);

  // Switching the filter restarts the queue from the top of the new slice.
  const selectFilter = useCallback((next: ReviewFilter) => {
    setFilter(next);
    setShownLanguage(null);
    setIndex(0);
  }, []);

  // Switching the language under review (the index reset is handled by the
  // language-change effect during render).
  const selectLanguage = useCallback((next: string) => {
    setSelectedLanguage(next);
    setShownLanguage(null);
  }, []);

  // Ends with the saved record, or with null when that failed.
  const patchRecord = useCallback(
    async (
      item: ReviewItem,
      patch: Partial<TranslationRecord>,
      { isTyped = false, over }: { isTyped?: boolean; over: string },
    ): Promise<TranslationRecord | null> => {
      const merged: TranslationRecord = { ...item.record, ...patch };
      // A patch that replaces the text (a manual edit or its undo) leaves the
      // old record's Freeway tier (and its bucket key) attributed to text
      // that tier never produced — clear both, never carry them onto
      // human-written text.
      if (patch.text !== undefined) {
        delete merged.freewayTier;
        delete merged.freewayBelowTarget;
        delete merged.freewayBucketKey;
      }
      const translations = { [item.language]: merged };
      const save = updateEntry(projectId, item.entry.id, { translations }, { over });
      const key = translationKey(projectId, item.entry.id, item.language);
      noteSent(key, { record: merged, stored: item.record, save, isTyped });
      try {
        await save;
        return merged;
      } catch (err) {
        const { text } = merged;
        const { entry, language } = item;
        if (isTyped) {
          reportUnsaved(err, { projectId, entryId: entry.id, language, text }, t('actionFailed'));
        } else {
          toast.error(errorMessage(err, t('actionFailed')));
        }
        return null;
      }
    },
    [projectId, updateEntry, t],
  );

  // The server skips a text that was replaced after the reviewer had read it.
  const reportSkipped = useCallback(
    (count: number) => {
      if (count > 0) toast.warning(t('approveSkipped', { count }));
    },
    [t],
  );

  // Restores a record's text to the value it held before an edit, going through
  // the same patchRecord path as the save. Used by the Undo toast action.
  const handleUndoEdit = useCallback(
    async (item: ReviewItem, previousText: string, savedText: string) => {
      const ok = await patchRecord(
        item,
        { text: previousText, moduleId: 'manual', timestamp: Date.now() },
        { over: savedText },
      );
      if (ok) toast.success(t('undoneToast'));
    },
    [patchRecord, t],
  );

  // Saving an edit persists only the new text — it does NOT approve the entry.
  // The translation stays in the review queue (status/needsReview unchanged) so
  // the reviewer can keep editing and approve explicitly via the Approve button.
  // Resolves to the saved record, or to null when that failed.
  const handleSaveEdit = useCallback(async (): Promise<TranslationRecord | null> => {
    if (!current || !editedCard) return null;
    const { draft, record } = editedCard;
    // Nothing is left to be saved. The stored text can be a newer one by now.
    if (!isUnsent(textKey, draft, record)) {
      setEditedCard(null);
      return record;
    }
    // Capture the pre-edit text and item up front so Undo can restore exactly
    // this value even after the queue has advanced to another card.
    const previousText = current.record.text;
    const editedItem = current;
    const changed = draft !== previousText;
    const saving = patchRecord(
      current,
      {
        text: draft,
        // Approved since the editor was opened: that was for the old text.
        ...(current.record.status === 'reviewed' && { status: 'translated', needsReview: true }),
        moduleId: 'manual',
        timestamp: Date.now(),
      },
      { isTyped: true, over: record.text },
    );
    // Not only once it is saved: the answers to two saves can come in another order.
    const sent = recordToEdit(textKey, current.record);
    setEditedCard({ ...editedCard, record: sent, wasSent: true });
    const saved = await saving;
    if (saved) {
      // By now, the reviewer may be typing in the next card, or typing on in this one,
      // or have opened it again.
      setEditedCard((open) =>
        open?.key === currentKey && open.wasSent && open.draft === draft ? null : open,
      );
      // Offer a one-click undo only when the edit actually changed the text.
      if (changed) {
        toast.success(t('savedToast'), {
          action: {
            label: t('undo'),
            onClick: () => void handleUndoEdit(editedItem, previousText, draft),
          },
        });
      }
    } else {
      // Draws the card again: only now `isUnsent` knows that the text isn't saved.
      setEditedCard((open) => open && { ...open });
    }
    return saved;
  }, [current, currentKey, textKey, editedCard, patchRecord, handleUndoEdit, t]);

  // Approving records the translation into the (global) translation memory and
  // marks it reviewed — the memory holds only human-approved variants, so this
  // is the manual gate that lets a translation enter the TM.
  const handleApprove = useCallback(async () => {
    if (!current || isWaiting || !hasText) return;
    const { entry, language } = current;
    const key = currentKey;
    // A text the reviewer has just typed is approved once it is saved. Its card
    // stays until then: should the save fail, the text is still in the editor.
    const mustSave = editedCard && isUnsent(textKey, editedCard.draft, editedCard.record);
    const save = mustSave ? handleSaveEdit() : saveOnItsWay(textKey);
    if (save) setWaiting((s) => withKeys(s, [key]));
    const record = await (save ?? editedCard?.record ?? current.record);
    if (save) setWaiting((s) => withoutKeys(s, [key]));
    if (!record) return;
    // Drop the card immediately so the next item slides in without waiting on
    // the round-trip. The marker is cleared either way once we know the result.
    setOptimisticApproved((s) => withKeys(s, [key]));
    try {
      const { approved } = await apiRequest<{ approved: number }>(
        `/projects/${projectId}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({
            pairs: [{ entryId: entry.id, targetLanguage: language, timestamp: record.timestamp }],
          }),
        },
      );
      // The refreshed entry no longer needs review, so it leaves the queue on
      // its own — drop the optimistic marker now that the store agrees. A skipped
      // one comes back with its new text.
      await fetchEntry(projectId, entry.id);
      setOptimisticApproved((s) => withoutKeys(s, [key]));
      reportSkipped(1 - approved);
    } catch (err) {
      // Restore the card: clearing the marker brings it back into the queue.
      setOptimisticApproved((s) => withoutKeys(s, [key]));
      toast.error(errorMessage(err, t('actionFailed')));
    }
  }, [
    current,
    currentKey,
    textKey,
    editedCard,
    hasText,
    isWaiting,
    handleSaveEdit,
    projectId,
    fetchEntry,
    reportSkipped,
    t,
  ]);

  // Approve a batch of review items through the shared /approve flow: cards drop
  // optimistically (like single approve), the affected entries refetch so their
  // 'reviewed' status reaches the store (queue + progress card re-derive from
  // it), the dialog closes, and toasts report how many the server approved and how
  // many it skipped. A failure restores the whole batch. `successToast` lets each
  // caller phrase its own message from the count. Shared by both Approve-all
  // buttons.
  const approveItems = useCallback(
    async (listed: ReviewItem[], successToast: (count: number) => string): Promise<void> => {
      // Here too, a text that was just typed counts once it is saved. A card whose
      // save fails is left out, and one without a text.
      const saved = await Promise.all(
        listed.map(async (it) => {
          const save = saveOnItsWay(translationKey(projectId, it.entry.id, it.language));
          const record = await (save ?? it.record);
          return record?.text ? { ...it, record } : null;
        }),
      );
      const ready = saved.filter((it) => it !== null);
      // So is the one with another text in its editor, which may be half done. The
      // reviewer can have closed the list and typed there during the wait.
      const open = editedCardRef.current;
      const approveList = ready.filter(
        (it) => open?.key !== itemKey(it.entry.id, it.language) || open.draft === it.record.text,
      );
      const unsaved = ready.length - approveList.length;
      if (approveList.length === 0) {
        reportSkipped(unsaved);
        return;
      }
      const keys = approveList.map((it) => itemKey(it.entry.id, it.language));
      const pairs = approveList.map((it) => ({
        entryId: it.entry.id,
        targetLanguage: it.language,
        timestamp: it.record.timestamp,
      }));
      // Unique affected entries — refreshed individually below (the queue is
      // scoped to one language, so each entry appears at most once).
      const entryIds = [...new Set(approveList.map((it) => it.entry.id))];
      const dropKeys = () => setOptimisticApproved((s) => withoutKeys(s, keys));
      setOptimisticApproved((s) => withKeys(s, keys));
      try {
        const { approved } = await apiRequest<{ approved: number }>(
          `/projects/${projectId}/approve`,
          {
            method: 'POST',
            body: JSON.stringify({ pairs }),
          },
        );
        // Surgical fetches avoid re-applying the list filters that a full refetch
        // would, which can drop entries from the progress totals.
        await Promise.all(entryIds.map((id) => fetchEntry(projectId, id)));
        dropKeys();
        setAllItemsOpen(false);
        if (approved > 0) toast.success(successToast(approved));
        reportSkipped(unsaved + pairs.length - approved);
      } catch (err) {
        // Restore every card: clearing the markers brings them back into the queue.
        dropKeys();
        toast.error(errorMessage(err, t('actionFailed')));
      }
    },
    [projectId, fetchEntry, reportSkipped, t],
  );

  // What the overview lists: the items it was opened with, as long as they are
  // pending with the text they had then.
  const listedItems = useMemo(() => {
    const textById = new Map(openedItems.map((it) => [it.entry.id, it.record.text]));
    const queue = queuesByLanguage.get(openedItems[0]?.language ?? '') ?? [];
    return queue.filter((it) => textById.get(it.entry.id) === it.record.text);
  }, [openedItems, queuesByLanguage]);

  // Approve every item the overview lists in a single request. Scope is
  // deliberately that list only — one language, and none of the texts a run has
  // stored since it was opened — so this never silently approves a translation
  // the reviewer hasn't looked at.
  const handleApproveAll = useCallback(async () => {
    if (listedItems.length === 0 || approvingAll) return;
    setApprovingAll(true);
    try {
      await approveItems(listedItems, (count) => t('approveAllSuccess', { count }));
    } finally {
      setApprovingAll(false);
    }
  }, [listedItems, approvingAll, approveItems, t]);

  // Subset of the listed items eligible for one-click approval: the run left the
  // text unchanged AND the AI judge passed it cleanly (no differing suggestion).
  // Memoized so the count and the handler share one identity.
  const unchangedPassingItems = useMemo(
    () => listedItems.filter(isUnchangedAndPassing),
    [listedItems],
  );

  // Approve only the unchanged-&-passing subset. The button is disabled when the
  // subset is empty (the count badge shows 0), so the empty guard here is just
  // defensive — it prevents an empty /approve request if the handler is ever
  // invoked while nothing qualifies.
  const handleApproveUnchangedPassing = useCallback(async () => {
    if (approvingAll || unchangedPassingItems.length === 0) return;
    setApprovingAll(true);
    try {
      await approveItems(unchangedPassingItems, (count) =>
        t('approveUnchangedPassingSuccess', { count }),
      );
    } finally {
      setApprovingAll(false);
    }
  }, [unchangedPassingItems, approvingAll, approveItems, t]);

  // Jump the queue to a specific item (picked from the View-all overview) and
  // close the dialog. The queue can have moved on to other items, or to another
  // language, since the overview was opened.
  const handleOpenDetails = useCallback(
    ({ entry, language }: ReviewItem) => {
      const queue = queuesByLanguage.get(language) ?? [];
      setShownLanguage(language);
      setIndex(queue.findIndex((it) => it.entry.id === entry.id));
      setAllItemsOpen(false);
    },
    [queuesByLanguage],
  );

  const handleFlag = useCallback(async () => {
    if (!current) return;
    // Only the flag: the whole record would bring back a text replaced since.
    try {
      await bulkUpdate(projectId, [current.entry.id], {
        translations: { [current.language]: { status: 'flagged', needsReview: false } },
      });
    } catch (err) {
      toast.error(errorMessage(err, t('actionFailed')));
      return;
    }
    // The reviewer may be typing in the next card by now.
    setEditedCard((open) => (open?.key === currentKey ? null : open));
    toast.info(t('flaggedToast'));
  }, [current, currentKey, projectId, bulkUpdate, t]);

  const startEdit = useCallback(() => {
    if (!current) return;
    // Until the last text is saved, the card shows the one before it. After a save that
    // failed as well, but what was typed is still here.
    const record = recordToEdit(textKey, current.record);
    setEditedCard({ key: currentKey, filter, record, draft: record.text });
  }, [current, currentKey, textKey, filter]);
  const cancelEdit = (): void => {
    giveUpTyped(textKey);
    setEditedCard(null);
  };

  // Queue a re-translation for the current item through the vault-retry flow.
  // The (entry, language) target is captured at click time and carried on the
  // delivered RESULT itself (not a shared mutable ref) — each `run()`
  // invocation closes over its own `entry`/`language` and stamps them onto
  // both delivery paths (the awaited promise and the vault-replay callback),
  // so two retranslates in flight can never cross-attribute a run to the
  // wrong entry. The queued-run side effect (set the run, kick polling, toast)
  // runs exactly once via `onResult` whether the request resolved directly or
  // replayed after a vault unlock; a 423 is swallowed by the hook (the global
  // unlock dialog already shows). Other failures surface a toast via `onError`.
  const { handle: handleNoRoute, dialog: noRouteDialog } = useNoRouteDialog();

  const { invoke: invokeRetranslate } = useVaultRetryAction<{
    runId: string;
    total: number;
    projectId: string;
    entryId: string;
    language: string;
  }>(
    ({ onRetry }) => {
      const { entry, language } = current!;
      const target = { projectId, entryId: entry.id, language };
      return apiRequest<{ runId: string; total: number }>(`/projects/${projectId}/translate`, {
        method: 'POST',
        body: JSON.stringify({
          entryIds: [entry.id],
          targetLanguages: [language],
          reTranslate: true,
        }),
        vaultRetryKey: `${entry.id}:${language}`,
        onVaultLockedRetry: (result) => onRetry({ ...result, ...target }),
      }).then((result) => ({ ...result, ...target }));
    },
    {
      onResult: (result) => {
        // The list of the project that is open by now never holds this run.
        if (result.projectId !== projectId) return;
        setRetranslateRun({
          runId: result.runId,
          entryId: result.entryId,
          language: result.language,
        });
        // The fetch sees the active run and auto-starts run polling, which
        // drives the completion effect above.
        void fetchRuns(projectId);
        toast.info(t('retranslateQueued'));
      },
      onError: (err) => {
        // A refused run (no routing rule for this language) gets the actionable
        // dialog instead of a toast; every other failure is unchanged.
        if (handleNoRoute(err)) return;
        toast.error(errorMessage(err, t('actionFailed')));
      },
    },
  );

  const handleRetranslate = useCallback(() => {
    if (!current) return;
    void invokeRetranslate();
  }, [current, invokeRetranslate]);

  // Translate the current target text back into the source language and show it
  // inline as a reference. The preview endpoint never persists, so this cannot
  // overwrite any stored translation.
  const handleBackTranslate = useCallback(async () => {
    if (!current || !sourceLanguage) return;
    const text = current.record.text;
    if (!text) return;
    // Capture the card this request was fired for so a resolve after the
    // reviewer has switched cards, or after the text was replaced (the
    // render-reset above already cleared `backTranslation`), can't repopulate it
    // under the wrong one, nor end the wait for a newer request.
    const key = currentKey;
    const isShown = () =>
      currentCardRef.current.key === key && currentCardRef.current.text === text;
    setBackTranslating(true);
    setBackTranslation(null);
    try {
      const result = await apiRequest<{ text: string; moduleId: string }>(
        `/projects/${projectId}/translate/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            entryId: current.entry.id,
            text,
            sourceLanguage: current.language,
            targetLanguage: sourceLanguage,
          }),
          // Drives the vault-unlock dialog on a 423; no onVaultLockedRetry, so the
          // request throws instead of hanging — the reviewer re-clicks once unlocked.
          vaultRetryKey: `back:${current.entry.id}:${current.language}`,
        },
      );
      if (isShown()) setBackTranslation(result.text);
    } catch (err) {
      // A 423 just opened the unlock dialog; stay silent (no error toast).
      if (!(err instanceof ApiError && err.status === 423)) {
        const noModule = err instanceof ApiError && err.message === 'no-enabled-module';
        toast.error(noModule ? t('category:noModules') : errorMessage(err, t('actionFailed')));
      }
    } finally {
      if (isShown()) setBackTranslating(false);
    }
  }, [current, currentKey, projectId, sourceLanguage, t]);

  const handleSaveContext = useCallback(
    async (entryId: string, value: string): Promise<void> => {
      try {
        await updateEntry(projectId, entryId, { context: value });
      } catch (err) {
        toast.error(errorMessage(err, t('actionFailed')));
      }
    },
    [projectId, updateEntry, t],
  );

  // Keyboard shortcuts for review throughput: ↑/↓ navigate, a approve, e edit.
  // Disabled while the inline editor is open (so typing doesn't trigger them)
  // OR while the "View all" dialog is open — otherwise a keystroke like `a`
  // would silently act on the hidden card behind the dialog.
  const shortcuts = useMemo<ShortcutMap>(
    () => ({
      ArrowDown: goNext,
      ArrowUp: goPrev,
      a: () => void handleApprove(),
      e: startEdit,
    }),
    [goNext, goPrev, handleApprove, startEdit],
  );
  useReviewShortcuts(shortcuts, !editing && !allItemsOpen);

  const previousVersion = current?.record.previousVersions?.at(-1);

  if (isLoading) {
    return (
      <p
        className="py-16 text-center text-sm text-muted-foreground"
        role="status"
        data-testid="review-loading"
      >
        {t('common:loading')}
      </p>
    );
  }

  return (
    <div
      className="mx-auto flex w-full max-w-4xl xl:max-w-6xl 2xl:max-w-7xl flex-col gap-4"
      data-testid="review-tab"
    >
      {noRouteDialog}
      {isCollaborator && (
        <div className="text-xs text-muted-foreground" data-testid="review-collab-hint">
          {t('collab:locks.reviewLanguagesScoped')}
        </div>
      )}
      {/* Header: title + filter, queue position + navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">{t('title')}</h2>
          {items.length > 0 && (
            <Badge variant="secondary" data-testid="review-position">
              {t('position', { current: safeIndex + 1, total: items.length })}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Language under review — only languages with pending items appear,
              each annotated with how many remain in the active filter. */}
          {availableLanguages.length > 0 && effectiveLanguage && (
            <Select
              value={effectiveLanguage}
              onValueChange={(v) => selectLanguage(v ?? effectiveLanguage)}
            >
              <SelectTrigger
                size="sm"
                className="h-8 max-w-[16rem] text-xs"
                aria-label={t('languageLabel')}
                data-testid="review-language-select"
              >
                <SelectValue>
                  <span className="truncate">
                    <LanguageBadgeLabel code={effectiveLanguage} />
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    · {queuesByLanguage.get(effectiveLanguage)?.length ?? 0}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="min-w-56">
                {availableLanguages.map((code) => (
                  <SelectItem key={code} value={code} className="text-xs">
                    <LanguageBadgeLabel code={code} />
                    <span className="shrink-0 text-muted-foreground">
                      · {queuesByLanguage.get(code)?.length ?? 0}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {/* Filter: needs-review queue, the orphan-sourced subset of it, or
              flagged-aside translations. Styled as a segmented toggle (a
              bordered track with one raised, highlighted segment) so it reads
              as a single switch rather than independent action buttons. */}
          <div
            className="inline-flex items-center gap-0.5 rounded-md border border-input bg-muted/50 p-0.5"
            role="group"
            aria-label={t('filterLabel')}
            data-testid="review-filter"
          >
            <button
              type="button"
              onClick={() => selectFilter('needsReview')}
              aria-pressed={filter === 'needsReview'}
              data-testid="review-filter-needs-review"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === 'needsReview'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Check className="size-4" aria-hidden />
              {t('filterNeedsReview')}
            </button>
            <button
              type="button"
              onClick={() => selectFilter('fromOrphans')}
              aria-pressed={filter === 'fromOrphans'}
              data-testid="review-filter-from-orphans"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === 'fromOrphans'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Unlink className="size-4" aria-hidden />
              {t('filterFromOrphans')}
            </button>
            <button
              type="button"
              onClick={() => selectFilter('flagged')}
              aria-pressed={filter === 'flagged'}
              data-testid="review-filter-flagged"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === 'flagged'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Flag className="size-4" aria-hidden />
              {t('filterFlagged')}
            </button>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={goPrev}
              disabled={safeIndex === 0}
              data-testid="review-prev"
              aria-label={t('prev')}
            >
              <ChevronUp className="size-4" aria-hidden />
              {t('prev')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={goNext}
              disabled={safeIndex >= items.length - 1}
              data-testid="review-next"
              aria-label={t('next')}
            >
              <ChevronDown className="size-4" aria-hidden />
              {t('next')}
            </Button>
          </div>
          {/* Overview of every pending item in the language under review, with a
              one-shot Approve all. */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setOpenedItems(items);
              setAllItemsOpen(true);
            }}
            disabled={items.length === 0}
            data-testid="review-view-all"
          >
            <ListChecks className="size-4" aria-hidden />
            {t('viewAll')}
          </Button>
        </div>
      </div>

      <AllReviewItemsDialog
        open={allItemsOpen}
        onOpenChange={setAllItemsOpen}
        items={listedItems}
        language={openedItems[0]?.language ?? null}
        approvingAll={approvingAll}
        onApproveAll={() => void handleApproveAll()}
        unchangedPassingCount={unchangedPassingItems.length}
        onApproveUnchangedPassing={() => void handleApproveUnchangedPassing()}
        onOpenDetails={handleOpenDetails}
        warningCheck={warningCheck}
      />

      {items.length === 0 && (
        <div
          className="flex flex-col items-center justify-center gap-2 py-16 text-center"
          data-testid="review-empty"
        >
          {filter === 'flagged' ? (
            <Flag className="size-8 text-muted-foreground" aria-hidden />
          ) : (
            <Check className="size-8 text-status-pass" aria-hidden />
          )}
          <p className="text-sm font-medium">
            {filter === 'flagged'
              ? t('emptyFlaggedTitle')
              : filter === 'fromOrphans'
                ? t('emptyFromOrphansTitle')
                : t('emptyTitle')}
          </p>
          <p className="text-xs text-muted-foreground">
            {filter === 'flagged'
              ? t('emptyFlaggedHint')
              : filter === 'fromOrphans'
                ? t('emptyFromOrphansHint')
                : t('emptyHint')}
          </p>
        </div>
      )}

      {current && (
        <ReviewCardShell
          hint={t('keyboardHint')}
          hintKeys={['a', 'e']}
          hintTestId="review-keyboard-hint"
        >
          {/* Language + provenance */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge data-testid="review-language">
              <LanguageBadgeLabel code={current.language} />
            </Badge>
            {current.record.reviewSource === 'orphan' && (
              <Badge variant="outline" data-testid="review-from-orphan">
                {t('fromOrphanBadge')}
              </Badge>
            )}
            <span className="font-mono text-[11px] text-muted-foreground">
              {t('provenance', {
                module: originLabel(current.record.moduleId, t),
                date: formatDateAndTime(current.record.timestamp),
              })}
            </span>
          </div>

          {/* Source text and current translation side by side for comparison */}
          <div className="grid gap-6 md:grid-cols-2">
            <section>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('sourceText')}
              </h3>
              <p
                className="whitespace-pre-wrap break-words text-sm leading-relaxed"
                data-testid="review-source-text"
              >
                {current.entry.sourceText}
              </p>
              {/* Translator context for this entry; only the owner may change it. */}
              {isCollaborator ? (
                <ReadOnlyNote
                  key={current.entry.id}
                  label={t('strings:compare.contextLabel')}
                  text={current.entry.context ?? ''}
                  testId={`review-context-note-${current.entry.id}`}
                />
              ) : (
                <ContextEditor
                  key={current.entry.id}
                  entryId={current.entry.id}
                  initialValue={current.entry.context ?? ''}
                  onSave={handleSaveContext}
                  testIdPrefix="review-context"
                />
              )}
            </section>

            {/* Current translation (or inline editor) */}
            <section>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('currentTranslation')}
              </h3>
              {editing ? (
                <fieldset disabled={isWaiting} className="min-w-0 space-y-2">
                  <textarea
                    ref={textareaRef}
                    rows={4}
                    value={editedCard.draft}
                    onChange={(e) => setEditedCard({ ...editedCard, draft: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelEdit();
                      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        void handleSaveEdit();
                      }
                    }}
                    className="w-full resize-y rounded border border-input bg-background px-2 py-1.5 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-ring"
                    data-testid="review-edit-textarea"
                    aria-label={t('editAria')}
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => void handleSaveEdit()}
                      data-testid="review-edit-save"
                    >
                      {t('save')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={cancelEdit}
                      data-testid="review-edit-cancel"
                    >
                      {t('cancel')}
                    </Button>
                  </div>
                </fieldset>
              ) : (
                <p
                  className="whitespace-pre-wrap break-words text-sm leading-relaxed"
                  data-testid="review-current-text"
                >
                  {current.record.text}
                </p>
              )}
            </section>
          </div>

          {/* Diff vs the most recent previous version. The labeled section and
                its colored diff treatment only earn their space when there is an
                actual prior version to compare against; otherwise this collapses
                to a single quiet line so fresh translations stay compact. */}
          {previousVersion ? (
            <section>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t('diffTitle')}
                </h3>
                <DiffLegend />
              </div>
              <div className="space-y-1">
                <DiffText
                  oldText={previousVersion.text}
                  newText={current.record.text}
                  testId="review-diff"
                />
                <p className="font-mono text-[11px] text-muted-foreground">
                  {t('previousVersionMeta', {
                    module: originLabel(previousVersion.moduleId, t),
                    date: formatDateAndTime(previousVersion.timestamp),
                  })}
                </p>
              </div>
            </section>
          ) : (
            <p className="text-xs text-muted-foreground" data-testid="review-no-previous">
              {t('noPreviousVersion')}
            </p>
          )}

          {/* Back-translation reference (display only, never persisted) */}
          {(backTranslating || backTranslation !== null) && (
            <section data-testid="review-back-translation">
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('backTranslationTitle')}
              </h3>
              {backTranslating ? (
                <p
                  className="text-xs text-muted-foreground"
                  data-testid="review-back-translation-loading"
                >
                  {t('backTranslationLoading')}
                </p>
              ) : (
                <p
                  className="whitespace-pre-wrap break-words rounded border border-dashed border-border bg-muted/40 px-2 py-1.5 text-sm leading-relaxed"
                  data-testid="review-back-translation-text"
                >
                  {backTranslation}
                </p>
              )}
            </section>
          )}

          {/* LQA issues for this language */}
          <LqaIssueList
            entry={current.entry}
            language={current.language}
            headingClassName="text-xs"
            testId="review-lqa-issues"
            check={warningCheck}
          />

          {/* Glossaries for this entry: the assigned glossaries (whole-glossary
                pills) and, separately, the individual terms that match the source.
                While the full glossaries load, show a spinner if the entry has any
                assignments to resolve. */}
          {(() => {
            const hasAssigned = (current.entry.assignedGlossaryIds?.length ?? 0) > 0;
            const showLoading =
              glossariesLoading &&
              hasAssigned &&
              assignedGlossaries.length === 0 &&
              glossaryHints.length === 0;
            if (!showLoading && assignedGlossaries.length === 0 && glossaryHints.length === 0) {
              return null;
            }
            return (
              <section data-testid="review-glossary" className="space-y-3">
                {showLoading && (
                  <div
                    className="flex items-center gap-2 text-xs text-muted-foreground"
                    data-testid="review-glossary-loading"
                  >
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    {t('glossaryLoading')}
                  </div>
                )}
                {/* Active glossaries assigned to the entry — violet pills */}
                {assignedGlossaries.length > 0 && (
                  <div>
                    <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {t('glossaryActiveTitle')}
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {assignedGlossaries.map((g) => (
                        <span
                          key={g.id}
                          className="rounded-full bg-type-dialogue/15 px-2 py-0.5 text-[11px] font-medium text-type-dialogue"
                          data-testid="review-glossary-active"
                        >
                          {g.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Matching terms — plain "source → target" rows, not pills */}
                {glossaryHints.length > 0 && (
                  <div>
                    <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {t('glossaryTermsTitle')}
                    </h3>
                    <GlossaryHintList
                      hints={glossaryHints}
                      targetLanguage={current.language}
                      itemTestId="review-glossary-term"
                    />
                  </div>
                )}
              </section>
            );
          })()}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button
              size="sm"
              onClick={() => void handleApprove()}
              disabled={isWaiting || !hasText}
              data-testid="review-approve"
            >
              {isWaiting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Check className="size-4" aria-hidden />
              )}
              {t('approve')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={startEdit}
              disabled={editing}
              data-testid="review-edit"
            >
              <Pencil className="size-4" aria-hidden />
              {t('edit')}
            </Button>
            {filter !== 'flagged' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleFlag()}
                data-testid="review-flag"
              >
                <Flag className="size-4" aria-hidden />
                {t('flag')}
              </Button>
            )}
            {canUseAi && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleRetranslate()}
                disabled={retranslateRun !== null}
                data-testid="review-retranslate"
              >
                <RefreshCw className={cn('size-4', retranslateRun && 'animate-spin')} aria-hidden />
                {t('retranslate')}
              </Button>
            )}
            {/* The AI answers in the source language here, and a collaborator may
                only have it write their own languages. */}
            {!isCollaborator && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleBackTranslate()}
                disabled={backTranslating || !sourceLanguage || !current.record.text}
                data-testid="review-back-translate"
              >
                <ArrowLeftRight
                  className={cn('size-4', backTranslating && 'animate-pulse')}
                  aria-hidden
                />
                {t('backTranslate')}
              </Button>
            )}
          </div>
        </ReviewCardShell>
      )}

      <ReviewProgressCard />
    </div>
  );
}
