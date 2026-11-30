import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PSEUDO_LANGUAGE_CODE,
  type LanguageProposal,
  type OrphanAcceptDecision,
  type OrphanAcceptRequest,
  type OrphanAcceptResult,
  type OrphanAiOptions,
  type OrphanBulkAcceptRequest,
  type OrphanBulkAcceptResult,
  type OrphanChangeClass,
  type OrphanPairProposal,
  type OrphanReviewCounts,
  type OrphanReviewGroup,
  type OrphanReviewPair,
  type OrphanReviewResponse,
} from '@zercade-dev/narn-shared';
import { ApiError, apiRequest } from '../../hooks/use-api.js';
import { ORPHANS_CHANGED_EVENT } from '../../lib/orphan-events.js';
import { toast } from '../../lib/toast.js';
import { ORPHANS_TOUR_ID } from '../../lib/tour/orphans-tour.js';
import { errorMessage } from '../../lib/utils.js';
import { useGuideStore } from '../../stores/guide-store.js';

/** The decision for each language of one pair, as an accept sends it. */
export type OrphanDecisionDraft = Record<string, OrphanAcceptDecision>;

export interface OrphanReviewState {
  /** The review as loaded, minus what was accepted or deleted since; null until it loads. */
  review: OrphanReviewResponse | null;
  /** True while the review loads: on mount, after a project switch and during `reload`. */
  loading: boolean;
  /** Loads the review again. Drafts, skips and progress stay. */
  reload(): Promise<void>;
  /**
   * The active pair. While the Orphans tour holds its practice orphan, that
   * orphan; otherwise the row last chosen, or the first row not skipped when
   * the chosen one is gone or hidden by the search.
   */
  selectedId: string | null;
  select(orphanId: string): void;
  /** Moves the selection one row down the queue as the search shows it. */
  selectNext(): void;
  /** Moves the selection one row up the queue as the search shows it. */
  selectPrev(): void;
  /** Orphans put off in this visit. Nothing about them is saved. */
  skipped: Set<string>;
  skip(orphanId: string): void;
  /** Texts the person typed over a proposal, by orphan and then language. */
  edits: Record<string, Record<string, string>>;
  setEdit(orphanId: string, lang: string, text: string): void;
  /** Kept languages switched to the orphan's own text, by orphan. */
  useOrphanFor: Record<string, Set<string>>;
  toggleUseOrphan(orphanId: string, lang: string): void;
  /** Every kept language takes the orphan's text, for this visit. */
  orphanWinsDefault: boolean;
  setOrphanWinsDefault(on: boolean): void;
  /** Module, model and reasoning effort for every AI pass started here. */
  aiOptions: OrphanAiOptions;
  setAiOptions(o: OrphanAiOptions): void;
  /** The decisions an accept of this pair sends; with `retranslateAll`, those of a re-translate-all accept. */
  decisionsFor(pair: OrphanReviewPair, opts?: { retranslateAll?: boolean }): OrphanDecisionDraft;
  accept(orphanId: string, opts?: { retranslateAll?: boolean }): Promise<void>;
  /** Accepts the whole Numbers only group, skipped orphans included. */
  acceptAllNumbersOnly(): Promise<void>;
  deleteOrphan(orphanId: string): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
  /** Deletes the No match group; never the orphans not paired yet. */
  deleteAllUnmatched(): Promise<void>;
  /** Pairs the orphan with another entry and replaces its proposals. */
  changeTarget(orphanId: string, targetId: string): Promise<void>;
  /** Orphans accepted or deleted in this visit. */
  handled: number;
  /** The queue's search: source text or key, ignoring case. */
  query: string;
  setQuery(query: string): void;
  /** The Orphans tour's practice orphan, when it is in this review. */
  practiceId: string | null;
  /** The practice orphan while the tour holds it: nothing here may accept or delete it. */
  heldId: string | null;
}

export const GROUP_ORDER: readonly OrphanReviewGroup[] = [
  'numbers-only',
  'text-changed',
  'no-match',
  'not-paired',
];

/** Pairs per accept-bulk request. */
const BULK_ACCEPT_CHUNK = 200;

const COUNT_OF_GROUP: Record<
  OrphanReviewGroup,
  'numbersOnly' | 'textChanged' | 'noMatch' | 'notPaired'
> = {
  'numbers-only': 'numbersOnly',
  'text-changed': 'textChanged',
  'no-match': 'noMatch',
  'not-paired': 'notPaired',
};

function byText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Group order, then the most translations (the most work to redo), then source text. */
export function queueOrder(pairs: OrphanReviewPair[]): OrphanReviewPair[] {
  const rank = (pair: OrphanReviewPair) => GROUP_ORDER.indexOf(pair.group);
  return [...pairs].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      b.orphan.translationCount - a.orphan.translationCount ||
      byText(a.orphan.sourceText, b.orphan.sourceText) ||
      byText(a.orphan.id, b.orphan.id),
  );
}

/** Whether the queue's search shows this pair: its orphan's source text or key, ignoring case. */
export function matchesOrphanQuery(pair: OrphanReviewPair, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return (
    pair.orphan.sourceText.toLowerCase().includes(q) ||
    (pair.orphan.textKey?.toLowerCase().includes(q) ?? false)
  );
}

function countsOf(pairs: OrphanReviewPair[]): OrphanReviewCounts {
  const counts: OrphanReviewCounts = {
    total: pairs.length,
    numbersOnly: 0,
    textChanged: 0,
    noMatch: 0,
    notPaired: 0,
    patchable: 0,
    aiPass: 0,
  };
  for (const pair of pairs) {
    counts[COUNT_OF_GROUP[pair.group]] += 1;
    for (const proposal of pair.proposals) {
      if (proposal.verdict === 'patched') counts.patchable += 1;
      else if (proposal.verdict === 'ai') counts.aiPass += 1;
    }
  }
  return counts;
}

/** The review with these pairs, its counts recomputed to match them. */
function withPairs(review: OrphanReviewResponse, pairs: OrphanReviewPair[]): OrphanReviewResponse {
  return { ...review, pairs, counts: countsOf(pairs) };
}

/**
 * One language's decision. Every emptiness test is `!== ''` without a trim:
 * the server refuses an accept that leaves any non-empty orphan text without
 * a decision, so a decision never depends on what a trim would drop.
 */
function decisionFor(
  proposal: LanguageProposal,
  edit: string | undefined,
  orphanWins: boolean,
): OrphanAcceptDecision {
  switch (proposal.verdict) {
    case 'patched':
    case 'carried':
      return {
        kind: 'text',
        text: edit ?? proposal.proposedText,
        edited: edit !== undefined && edit !== proposal.proposedText,
      };
    case 'needs-review':
      // Unedited, the orphan's text is written flagged for review: an AI pass
      // replaces it when one can run, and the flag stays when none can.
      return edit !== undefined && edit !== proposal.proposedText
        ? { kind: 'text', text: edit, edited: true }
        : { kind: 'ai' };
    case 'ai':
      return { kind: 'ai' };
    case 'kept':
    case 'already-updated':
      return orphanWins && proposal.orphanText !== ''
        ? { kind: 'text', text: proposal.orphanText }
        : { kind: 'keep-target' };
  }
}

interface DecisionDrafts {
  edits: Record<string, string> | undefined;
  useOrphan: Set<string> | undefined;
  orphanWinsDefault: boolean;
  retranslateAll: boolean;
}

/**
 * Whether an accept with these decisions would write an empty text to some
 * language, which the server refuses: the person emptied an edited cell.
 */
export function hasEmptyText(decisions: OrphanDecisionDraft): boolean {
  return Object.values(decisions).some((d) => d.kind === 'text' && d.text === '');
}

function buildDecisions(pair: OrphanReviewPair, drafts: DecisionDrafts): OrphanDecisionDraft {
  const decisions: OrphanDecisionDraft = {};
  for (const proposal of pair.proposals) {
    const { language } = proposal;
    // The pseudo-localization language is carried as it is, never sent to a model.
    if (drafts.retranslateAll && proposal.orphanText !== '' && language !== PSEUDO_LANGUAGE_CODE) {
      decisions[language] = { kind: 'ai' };
      continue;
    }
    const edit: string | undefined = drafts.edits?.[language];
    const orphanWins = drafts.orphanWinsDefault || (drafts.useOrphan?.has(language) ?? false);
    decisions[language] = decisionFor(proposal, edit, orphanWins);
  }
  return decisions;
}

/** The AI fields of an accept, leaving out empty ones so the server picks its defaults. */
function aiFields(
  aiOptions: OrphanAiOptions,
  aiReviewPatched: boolean,
): Pick<OrphanAcceptRequest, 'aiOptions' | 'aiReviewPatched'> {
  const options: OrphanAiOptions = {};
  if (aiOptions.moduleId) options.moduleId = aiOptions.moduleId;
  if (aiOptions.model) options.model = aiOptions.model;
  if (aiOptions.reasoningEffort) options.reasoningEffort = aiOptions.reasoningEffort;
  return {
    ...(Object.keys(options).length > 0 ? { aiOptions: options } : {}),
    ...(aiReviewPatched ? { aiReviewPatched: true } : {}),
  };
}

function groupOfChange(
  changeClass: OrphanChangeClass | undefined,
  fallback: OrphanReviewGroup,
): OrphanReviewGroup {
  if (changeClass === undefined) return fallback;
  return changeClass === 'text' ? 'text-changed' : 'numbers-only';
}

/** The pair re-pointed at the target a proposal was computed for. */
function retarget(pair: OrphanReviewPair, proposal: OrphanPairProposal): OrphanReviewPair {
  const key = pair.orphan.textKey;
  const sameKey = key !== undefined && key !== '' && proposal.target?.textKey === key;
  return {
    ...pair,
    group: groupOfChange(proposal.changeClass, pair.group),
    matchReason: sameKey ? 'same-key' : 'similar',
    target: proposal.target,
    changeClass: proposal.changeClass,
    numberChanges: proposal.numberChanges,
    proposals: proposal.proposals,
  };
}

/**
 * The row to move to once `fromId` is dealt with: the next one after it in
 * the order shown that is still there and not skipped, wrapping round to the
 * top; when every row left is skipped, simply the next one; null when none
 * is left.
 */
function nextRemaining(
  rows: OrphanReviewPair[],
  fromId: string,
  gone: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
): string | null {
  const ids = rows.map((pair) => pair.orphan.id);
  const at = ids.indexOf(fromId);
  const after = at === -1 ? ids : [...ids.slice(at + 1), ...ids.slice(0, at)];
  const left = after.filter((id) => !gone.has(id));
  return left.find((id) => !skipped.has(id)) ?? left[0] ?? null;
}

/** The orphan or its target changed since the review loaded. */
function isStaleReview(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || err.status === 409);
}

/** The person dismissed the vault unlock the request waited for. */
function isVaultLocked(err: unknown): boolean {
  return err instanceof ApiError && err.status === 423;
}

/**
 * Passing a vault-retry callback makes `apiRequest` wait out a locked vault:
 * the unlock dialog replays the request and the awaited promise settles with
 * the replay, or rejects with the 423 when the person dismisses the dialog.
 * The result arrives through the promise, so the callback itself does nothing.
 */
function awaitUnlockedRetry(): void {}

function omitKeys<V>(record: Record<string, V>, keys: Iterable<string>): Record<string, V> {
  const next = { ...record };
  for (const key of keys) delete next[key];
  return next;
}

/** What the operations read: the values of the latest committed render. */
interface Live {
  projectId: string;
  review: OrphanReviewResponse | null;
  visible: OrphanReviewPair[];
  selectedId: string | null;
  heldId: string | null;
  skipped: Set<string>;
  edits: Record<string, Record<string, string>>;
  useOrphanFor: Record<string, Set<string>>;
  orphanWinsDefault: boolean;
  aiOptions: OrphanAiOptions;
  aiReviewPatched: boolean;
}

/**
 * State and actions of the orphan review workspace: the review of every
 * orphan with its pairing and proposals, the selection and the search over
 * the queue, the person's drafts, and accept, delete and re-pairing. Accepts
 * and deletes take the pair out at once and put it back when they fail; a
 * 404 or 409 means the review is out of date, so it is loaded again instead.
 */
export function useOrphanReview(
  projectId: string,
  opts: { aiReviewPatched: boolean },
): OrphanReviewState {
  const { aiReviewPatched } = opts;
  const { t } = useTranslation('orphans');

  const [review, setReview] = useState<OrphanReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [orphanTextFor, setOrphanTextFor] = useState<Record<string, Set<string>>>({});
  const [orphanWinsDefault, setOrphanWinsDefault] = useState(false);
  const [aiOptions, setAiOptions] = useState<OrphanAiOptions>({});
  const [query, setQuery] = useState('');
  const [handled, setHandled] = useState(0);

  // Another project starts a fresh review: nothing of the last one's review,
  // drafts or progress carries over. Reset during render, so no pair of the
  // last project is ever shown or acted on for this one.
  const [reviewedProject, setReviewedProject] = useState(projectId);
  if (reviewedProject !== projectId) {
    setReviewedProject(projectId);
    setReview(null);
    setLoading(true);
    setChosenId(null);
    setSkipped(new Set());
    setEdits({});
    setOrphanTextFor({});
    setQuery('');
    setHandled(0);
  }

  const orphanSim = useGuideStore((s) => s.orphanSim);
  const tourActive = useGuideStore((s) => s.activeTourId === ORPHANS_TOUR_ID);
  const practiceId =
    orphanSim?.projectId === projectId &&
    review?.pairs.some((pair) => pair.orphan.id === orphanSim.entryId)
      ? orphanSim.entryId
      : null;
  const heldId = tourActive ? practiceId : null;

  const ordered = useMemo(() => (review ? queueOrder(review.pairs) : []), [review]);
  const visible = useMemo(
    () => ordered.filter((pair) => matchesOrphanQuery(pair, query)),
    [ordered, query],
  );
  const selectedId = useMemo(() => {
    // The tour's steps point at the practice orphan's actions, so it stays the active pair.
    if (heldId !== null) return heldId;
    if (chosenId !== null && visible.some((pair) => pair.orphan.id === chosenId)) return chosenId;
    const first = visible.find((pair) => !skipped.has(pair.orphan.id)) ?? visible[0];
    return first?.orphan.id ?? null;
  }, [heldId, chosenId, visible, skipped]);

  const live = useRef<Live | null>(null);
  useLayoutEffect(() => {
    live.current = {
      projectId,
      review,
      visible,
      selectedId,
      heldId,
      skipped,
      edits,
      useOrphanFor: orphanTextFor,
      orphanWinsDefault,
      aiOptions,
      aiReviewPatched,
    };
  });
  // Bumped by every load, so only the latest load's reply is applied.
  const loadSeq = useRef(0);
  // Bumped whenever a load's reply replaces the review: a failed action then
  // leaves the fresher list alone instead of putting its pairs back into it.
  const reviewVersion = useRef(0);
  // Set while this hook announces its own change, which it must not reload for.
  const announcing = useRef(false);

  const isCurrent = useCallback((pid: string) => live.current?.projectId === pid, []);

  const fetchReview = useCallback(
    async (pid: string): Promise<void> => {
      loadSeq.current += 1;
      const seq = loadSeq.current;
      try {
        const next = await apiRequest<OrphanReviewResponse>(`/projects/${pid}/orphans/review`);
        if (seq !== loadSeq.current) return;
        reviewVersion.current += 1;
        setReview(next);
      } catch (err) {
        if (seq !== loadSeq.current) return;
        toast.error(errorMessage(err, t('toast.loadError')));
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    // fetchReview sets state only once the request settles, never synchronously
    // here; the loading flag is raised by the initial state or the reset above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchReview(projectId);
  }, [projectId, fetchReview]);

  const reload = useCallback(async () => {
    const pid = live.current?.projectId;
    if (pid === undefined) return;
    setLoading(true);
    await fetchReview(pid);
  }, [fetchReview]);

  const announce = useCallback((pid: string) => {
    announcing.current = true;
    try {
      globalThis.dispatchEvent(new CustomEvent(ORPHANS_CHANGED_EVENT, { detail: pid }));
    } finally {
      announcing.current = false;
    }
  }, []);

  // The orphans changed elsewhere: the tour created or put back its practice
  // orphan, or an import ran.
  useEffect(() => {
    const onChanged = (e: Event) => {
      if (announcing.current || (e as CustomEvent<string>).detail !== projectId) return;
      void reload();
    };
    globalThis.addEventListener(ORPHANS_CHANGED_EVENT, onChanged);
    return () => globalThis.removeEventListener(ORPHANS_CHANGED_EVENT, onChanged);
  }, [projectId, reload]);

  const updatePairs = useCallback(
    (edit: (pairs: OrphanReviewPair[]) => OrphanReviewPair[]) =>
      setReview((current) => current && withPairs(current, edit(current.pairs))),
    [],
  );

  const removePairs = useCallback(
    (gone: ReadonlySet<string>) =>
      updatePairs((pairs) => pairs.filter((pair) => !gone.has(pair.orphan.id))),
    [updatePairs],
  );

  const restorePairs = useCallback(
    (back: OrphanReviewPair[]) =>
      updatePairs((pairs) => {
        const present = new Set(pairs.map((pair) => pair.orphan.id));
        return [...pairs, ...back.filter((pair) => !present.has(pair.orphan.id))];
      }),
    [updatePairs],
  );

  const forgetDrafts = useCallback((ids: string[], { keepSkip = false } = {}) => {
    setEdits((prev) => omitKeys(prev, ids));
    setOrphanTextFor((prev) => omitKeys(prev, ids));
    if (keepSkip) return;
    setSkipped((prev) => {
      if (!ids.some((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  /**
   * Takes `pairs` out of the queue at once, moving the selection on when it
   * is among them, and runs `send`. Resolves with its result, or with
   * undefined when it failed: a 404 or 409 reloads the review, which changed
   * since it loaded; anything else puts the pairs back, unless a load
   * replaced the list meanwhile, and reports `failureText`, except a vault
   * unlock the person dismissed.
   */
  const takeOutWhile = useCallback(
    async <R>(
      pairs: OrphanReviewPair[],
      send: (pid: string) => Promise<R>,
      failureText: string,
    ): Promise<{ value: R } | undefined> => {
      const now = live.current;
      if (!now) return undefined;
      const pid = now.projectId;
      const gone = new Set(pairs.map((pair) => pair.orphan.id));
      const from = now.selectedId;
      const movedTo =
        from !== null && gone.has(from)
          ? nextRemaining(now.visible, from, gone, now.skipped)
          : undefined;
      if (movedTo !== undefined) setChosenId(movedTo);
      const version = reviewVersion.current;
      removePairs(gone);
      try {
        const value = await send(pid);
        if (!isCurrent(pid)) return undefined;
        // A load during the request may have brought them back.
        removePairs(gone);
        return { value };
      } catch (err) {
        if (!isCurrent(pid)) return undefined;
        if (isStaleReview(err)) {
          toast.warning(t('toast.reviewStale'));
          await reload();
          return undefined;
        }
        if (reviewVersion.current === version) restorePairs(pairs);
        if (from !== null && movedTo !== undefined) {
          setChosenId((current) => (current === movedTo ? from : current));
        }
        if (!isVaultLocked(err)) toast.error(errorMessage(err, failureText));
        return undefined;
      }
    },
    [isCurrent, reload, removePairs, restorePairs, t],
  );

  const decisionsFor = useCallback(
    (pair: OrphanReviewPair, decideOpts?: { retranslateAll?: boolean }): OrphanDecisionDraft =>
      buildDecisions(pair, {
        edits: edits[pair.orphan.id],
        useOrphan: orphanTextFor[pair.orphan.id],
        orphanWinsDefault,
        retranslateAll: decideOpts?.retranslateAll === true,
      }),
    [edits, orphanTextFor, orphanWinsDefault],
  );

  const accept = useCallback(
    async (orphanId: string, acceptOpts?: { retranslateAll?: boolean }) => {
      const now = live.current;
      if (!now || orphanId === now.heldId) return;
      const pair = now.review?.pairs.find((p) => p.orphan.id === orphanId);
      if (!pair?.target) return;
      const body: OrphanAcceptRequest = {
        targetId: pair.target.id,
        decisions: buildDecisions(pair, {
          edits: now.edits[orphanId],
          useOrphan: now.useOrphanFor[orphanId],
          orphanWinsDefault: now.orphanWinsDefault,
          retranslateAll: acceptOpts?.retranslateAll === true,
        }),
        ...aiFields(now.aiOptions, now.aiReviewPatched),
      };
      const outcome = await takeOutWhile(
        [pair],
        (pid) =>
          apiRequest<OrphanAcceptResult>(`/projects/${pid}/orphans/${orphanId}/accept`, {
            method: 'POST',
            body: JSON.stringify(body),
            onVaultLockedRetry: awaitUnlockedRetry,
          }),
        t('toast.acceptError'),
      );
      if (!outcome) return;
      const result = outcome.value;
      forgetDrafts([orphanId]);
      setHandled((n) => n + 1);
      announce(now.projectId);
      toast.success(t('toast.relinked'));
      if (result.aiLanguages.length > 0) {
        if (result.retranslateRunId) toast.success(t('toast.aiRetranslateStarted'));
        else if (result.retranslateSkipped) toast.warning(t('toast.aiRetranslateSkipped'));
        else if (result.retranslateError) toast.warning(t('toast.aiRetranslateUnavailable'));
      }
      if (result.judgeRunId) toast.success(t('toast.aiReviewStarted'));
    },
    [announce, forgetDrafts, t, takeOutWhile],
  );

  const acceptAllNumbersOnly = useCallback(async () => {
    const now = live.current;
    if (!now?.review) return;
    const pid = now.projectId;
    const pairs = queueOrder(now.review.pairs).filter(
      (pair) => pair.group === 'numbers-only' && pair.orphan.id !== now.heldId,
    );
    const sent: OrphanReviewPair[] = [];
    const items: OrphanBulkAcceptRequest['items'] = [];
    for (const pair of pairs) {
      if (!pair.target) continue;
      sent.push(pair);
      items.push({
        orphanId: pair.orphan.id,
        targetId: pair.target.id,
        decisions: buildDecisions(pair, {
          edits: now.edits[pair.orphan.id],
          useOrphan: now.useOrphanFor[pair.orphan.id],
          orphanWinsDefault: now.orphanWinsDefault,
          retranslateAll: false,
        }),
      });
    }
    if (items.length === 0) return;
    const gone = new Set(items.map((item) => item.orphanId));
    const from = now.selectedId;
    if (from !== null && gone.has(from)) {
      setChosenId(nextRemaining(now.visible, from, gone, now.skipped));
    }
    const version = reviewVersion.current;
    removePairs(gone);

    const accepted = new Set<string>();
    const runIds: string[] = [];
    let retranslateError: string | undefined;
    let judgeStarted = false;
    let lockDismissed = false;
    for (let start = 0; start < items.length; start += BULK_ACCEPT_CHUNK) {
      const request: OrphanBulkAcceptRequest = {
        items: items.slice(start, start + BULK_ACCEPT_CHUNK),
        ...aiFields(now.aiOptions, now.aiReviewPatched),
      };
      try {
        const result = await apiRequest<OrphanBulkAcceptResult>(
          `/projects/${pid}/orphans/accept-bulk`,
          {
            method: 'POST',
            body: JSON.stringify(request),
            onVaultLockedRetry: awaitUnlockedRetry,
          },
        );
        for (const id of result.accepted) accepted.add(id);
        runIds.push(...result.retranslateRunIds);
        retranslateError ??= result.retranslateError;
        if (result.judgeRunId) judgeStarted = true;
      } catch (err) {
        // The rest is not sent: the reload below shows what is still there.
        lockDismissed = isVaultLocked(err);
        break;
      }
    }
    if (!isCurrent(pid)) return;

    const acceptedIds = items.map((item) => item.orphanId).filter((id) => accepted.has(id));
    if (acceptedIds.length > 0) {
      // A load during the requests may have brought them back.
      removePairs(new Set(acceptedIds));
      forgetDrafts(acceptedIds);
      setHandled((n) => n + acceptedIds.length);
      announce(pid);
      toast.success(t('toast.bulkAccepted', { count: acceptedIds.length }));
      if (runIds.length > 0) toast.success(t('toast.aiRetranslateStarted'));
      if (retranslateError) toast.warning(t('toast.aiRetranslateNotStarted'));
      if (judgeStarted) toast.success(t('toast.aiReviewStarted'));
    }
    const notAccepted = sent.filter((pair) => !accepted.has(pair.orphan.id));
    if (notAccepted.length === 0) return;
    // Back in the queue at once; the reload then shows each one as it now stands.
    if (reviewVersion.current === version) restorePairs(notAccepted);
    await reload();
    if (lockDismissed && acceptedIds.length === 0) return;
    toast.warning(t('toast.bulkAcceptFailed', { count: notAccepted.length }));
  }, [announce, forgetDrafts, isCurrent, reload, removePairs, restorePairs, t]);

  const deleteOrphan = useCallback(
    async (orphanId: string) => {
      const now = live.current;
      if (!now || orphanId === now.heldId) return;
      const pair = now.review?.pairs.find((p) => p.orphan.id === orphanId);
      if (!pair) return;
      const outcome = await takeOutWhile(
        [pair],
        (pid) =>
          apiRequest<void>(`/projects/${pid}/orphans/${orphanId}`, {
            method: 'DELETE',
            onVaultLockedRetry: awaitUnlockedRetry,
          }),
        t('toast.deleteError'),
      );
      if (!outcome) return;
      forgetDrafts([orphanId]);
      setHandled((n) => n + 1);
      announce(now.projectId);
      toast.success(t('toast.deleted'));
    },
    [announce, forgetDrafts, t, takeOutWhile],
  );

  const deleteMany = useCallback(
    async (ids: string[]) => {
      const now = live.current;
      if (!now?.review) return;
      const wanted = new Set(ids);
      const pairs = queueOrder(now.review.pairs).filter(
        (pair) => wanted.has(pair.orphan.id) && pair.orphan.id !== now.heldId,
      );
      if (pairs.length === 0) return;
      const outcome = await takeOutWhile(
        pairs,
        (pid) =>
          apiRequest<{ deleted: string[] }>(`/projects/${pid}/orphans/bulk-delete`, {
            method: 'POST',
            body: JSON.stringify({ ids: pairs.map((pair) => pair.orphan.id) }),
            onVaultLockedRetry: awaitUnlockedRetry,
          }),
        t('toast.deleteError'),
      );
      if (!outcome) return;
      const { deleted } = outcome.value;
      forgetDrafts(deleted);
      setHandled((n) => n + deleted.length);
      announce(now.projectId);
      toast.success(t('toast.bulkDeleted', { count: deleted.length }));
      // An orphan already gone, or one the server could not delete: the list
      // is reloaded so it shows which are still there.
      if (deleted.length < pairs.length) await reload();
    },
    [announce, forgetDrafts, reload, t, takeOutWhile],
  );

  const deleteAllUnmatched = useCallback(async () => {
    const pairs = live.current?.review?.pairs ?? [];
    await deleteMany(pairs.filter((pair) => pair.group === 'no-match').map((p) => p.orphan.id));
  }, [deleteMany]);

  const changeTarget = useCallback(
    async (orphanId: string, targetId: string) => {
      const pid = live.current?.projectId;
      if (pid === undefined) return;
      try {
        const proposal = await apiRequest<OrphanPairProposal>(
          `/projects/${pid}/orphans/${orphanId}/proposal?targetId=${encodeURIComponent(targetId)}`,
        );
        if (!isCurrent(pid)) return;
        updatePairs((pairs) =>
          pairs.map((pair) => (pair.orphan.id === orphanId ? retarget(pair, proposal) : pair)),
        );
        // The drafts were made against the last target's proposals.
        forgetDrafts([orphanId], { keepSkip: true });
      } catch (err) {
        if (!isCurrent(pid)) return;
        if (isStaleReview(err)) {
          toast.warning(t('toast.reviewStale'));
          await reload();
          return;
        }
        toast.error(errorMessage(err, t('toast.changeTargetError')));
      }
    },
    [forgetDrafts, isCurrent, reload, t, updatePairs],
  );

  const selectStep = useCallback((step: 1 | -1) => {
    const now = live.current;
    if (!now || now.visible.length === 0) return;
    const ids = now.visible.map((pair) => pair.orphan.id);
    const at = now.selectedId === null ? -1 : ids.indexOf(now.selectedId);
    const next = at === -1 ? 0 : Math.min(Math.max(at + step, 0), ids.length - 1);
    setChosenId(ids[next]);
  }, []);
  const selectNext = useCallback(() => selectStep(1), [selectStep]);
  const selectPrev = useCallback(() => selectStep(-1), [selectStep]);

  const skip = useCallback((orphanId: string) => {
    const now = live.current;
    if (!now || orphanId === now.heldId) return;
    setSkipped((prev) => new Set(prev).add(orphanId));
    if (orphanId === now.selectedId) {
      setChosenId(nextRemaining(now.visible, orphanId, new Set(), now.skipped));
    }
  }, []);

  const setEdit = useCallback((orphanId: string, lang: string, text: string) => {
    setEdits((prev) => ({ ...prev, [orphanId]: { ...prev[orphanId], [lang]: text } }));
  }, []);

  const toggleUseOrphan = useCallback((orphanId: string, lang: string) => {
    setOrphanTextFor((prev) => {
      const langs = new Set(prev[orphanId]);
      if (langs.has(lang)) langs.delete(lang);
      else langs.add(lang);
      return { ...prev, [orphanId]: langs };
    });
  }, []);

  return {
    review,
    loading,
    reload,
    selectedId,
    select: setChosenId,
    selectNext,
    selectPrev,
    skipped,
    skip,
    edits,
    setEdit,
    useOrphanFor: orphanTextFor,
    toggleUseOrphan,
    orphanWinsDefault,
    setOrphanWinsDefault,
    aiOptions,
    setAiOptions,
    decisionsFor,
    accept,
    acceptAllNumbersOnly,
    deleteOrphan,
    deleteMany,
    deleteAllUnmatched,
    changeTarget,
    handled,
    query,
    setQuery,
    practiceId,
    heldId,
  };
}
