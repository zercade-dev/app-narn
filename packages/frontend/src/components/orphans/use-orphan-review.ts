import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PSEUDO_LANGUAGE_CODE,
  RunStatusCode,
  type LanguageProposal,
  type OrphanAcceptDecision,
  type OrphanAcceptRequest,
  type OrphanAcceptResult,
  type OrphanAiDraft,
  type OrphanAiOptions,
  type OrphanBulkAcceptRequest,
  type OrphanBulkAcceptResult,
  type OrphanChangeClass,
  type OrphanDraftsRequest,
  type OrphanDraftsResult,
  type OrphanPairProposal,
  type OrphanReviewCounts,
  type OrphanReviewGroup,
  type OrphanReviewPair,
  type OrphanReviewResponse,
  type OrphanReviewTarget,
  type ProposalVerdict,
  type RunStatus,
} from '@zercade-dev/narn-shared';
import { ApiError, apiRequest } from '../../hooks/use-api.js';
import { reviewLanguageField } from '../../lib/ai-review-language.js';
import { ORPHANS_CHANGED_EVENT } from '../../lib/orphan-events.js';
import { toast } from '../../lib/toast.js';
import { ORPHANS_TOUR_ID } from '../../lib/tour/orphans-tour.js';
import { isRunActive } from '../../lib/run-kind.js';
import { errorMessage } from '../../lib/utils.js';
import { useGuideStore } from '../../stores/guide-store.js';
import { useRunStore } from '../../stores/run-store.js';

/** The decision for each language of one pair, as an accept sends it. */
export type OrphanDecisionDraft = Record<string, OrphanAcceptDecision>;

export interface OrphanReviewState {
  /** The review as loaded, minus what was accepted or deleted since; null until it loads. */
  review: OrphanReviewResponse | null;
  /** True while the review loads: on mount, after a project switch and during `reload`. */
  loading: boolean;
  /**
   * Loads the review again. Skips, progress and picked targets stay; drafts
   * stay unless their pair now has another target.
   */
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
  /** Records a typed text; undefined drops the edit, so the row shows its proposal again. */
  setEdit(orphanId: string, lang: string, text: string | undefined): void;
  /** Kept languages switched to the orphan's own text, by orphan. */
  useOrphanFor: Record<string, Set<string>>;
  toggleUseOrphan(orphanId: string, lang: string): void;
  /** Languages whose AI draft the person set aside for the row's proposal, by orphan. */
  discardedDrafts: Record<string, Set<string>>;
  /** Sets the row's AI draft aside for this visit, so the row shows and accepts its proposal. */
  discardDraft(orphanId: string, lang: string): void;
  /** Every kept language takes the orphan's text, for this visit. */
  orphanWinsDefault: boolean;
  setOrphanWinsDefault(on: boolean): void;
  /** The decisions an accept of this pair sends. */
  decisionsFor(pair: OrphanReviewPair): OrphanDecisionDraft;
  /** The languages Generate with AI drafts for this pair (see {@link draftableLanguages}). */
  draftLanguagesFor(pair: OrphanReviewPair, opts?: { missingOnly?: boolean }): string[];
  /** Accepts the pair; nothing is sent while one of its texts is empty, which the server refuses. */
  accept(orphanId: string): Promise<void>;
  /**
   * Starts AI drafts for every row of the pair that needs AI and is not
   * edited, or for exactly these languages when the person picked them,
   * whatever their proposal. A picked row drops its edit and any draft set
   * aside, a picked kept row switches to the orphan's translation, and a
   * picked row with a ready draft is drafted again.
   */
  generate(orphanId: string, languages?: string[]): Promise<void>;
  /**
   * Starts AI drafts for these orphans, or every orphan in the queue, each
   * for its rows that need AI and have no draft yet.
   */
  generateMany(ids?: string[]): Promise<void>;
  /**
   * Stops the runs drafting this orphan's rows; the rows go back to their
   * proposals. A run drafts up to 40 orphans, so others in it stop too.
   */
  stopDrafts(orphanId: string): Promise<void>;
  /** How many orphans the runs drafting this orphan's rows are drafting, itself included. */
  draftRunOrphanCount(orphanId: string): number;
  /**
   * Accepts the whole Numbers only group, skipped orphans included. A pair
   * with an emptied text, or a second pair onto a target already sent, stays
   * in the queue and counts as not accepted.
   */
  acceptAllNumbersOnly(): Promise<void>;
  deleteOrphan(orphanId: string): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
  /** Deletes the No match group; never the orphans not paired yet. */
  deleteAllUnmatched(): Promise<void>;
  /** Pairs the orphan with another entry and replaces its proposals; a reload keeps the pick. */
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

/** Items per drafts request, the most the server takes at once. */
const DRAFTS_CHUNK = 500;

/** How long the same draft-failure message is not said again. */
const SAME_FAILURE_MS = 30_000;

/** No AI options: the server picks the module, model and effort. */
const NO_AI_OPTIONS: OrphanAiOptions = {};

/** Pairs per accept-bulk request. */
const BULK_ACCEPT_CHUNK = 50;

/**
 * How long one accept-bulk request may run. The server keeps accepting while
 * the request is open, so giving up sooner would report pairs as not accepted
 * that the server then accepts.
 */
const BULK_ACCEPT_TIMEOUT_MS = 120_000;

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
 * The outcome a row stands for: its own proposal, or, for a kept row the
 * person switched to the orphan's translation, the proposal's alternative.
 */
function chosenOutcome(
  proposal: LanguageProposal,
  orphanWins: boolean,
): { verdict: ProposalVerdict; text: string } {
  const { alternative } = proposal;
  if (proposal.verdict === 'kept' && orphanWins && alternative !== undefined) {
    return { verdict: alternative.verdict, text: alternative.text };
  }
  return { verdict: proposal.verdict, text: proposal.proposedText };
}

/**
 * The AI draft the row shows, whatever its verdict: none once the person
 * discarded it, and none on a kept row left on the target's own text, since
 * a draft updates the orphan's translation.
 */
export function chosenDraft(
  proposal: LanguageProposal,
  orphanWins: boolean,
  discarded = false,
): OrphanAiDraft | undefined {
  if (discarded) return undefined;
  if (proposal.verdict === 'kept' && !orphanWins) return undefined;
  return proposal.aiDraft;
}

/** The draft's text, when the draft is ready. */
function readyText(draft: OrphanAiDraft | undefined): string | undefined {
  return draft?.state === 'ready' ? draft.text : undefined;
}

/**
 * The text a language shows before the person edits it, which is also what
 * an editor opens with: its ready AI draft, whatever the verdict; else the
 * proposal's text, or for a row that needs AI the orphan's own text, which
 * accepting carries over for review.
 */
export function defaultTextFor(
  proposal: LanguageProposal,
  orphanWins: boolean,
  discarded = false,
): string {
  const drafted = readyText(chosenDraft(proposal, orphanWins, discarded));
  if (drafted !== undefined) return drafted;
  const { verdict, text } = chosenOutcome(proposal, orphanWins);
  return verdict === 'ai' ? proposal.orphanText : text;
}

/**
 * One language's decision without an edit. Every emptiness test is `!== ''`
 * without a trim: the server refuses an accept that leaves any non-empty
 * orphan text without a decision, so a decision never depends on what a
 * trim would drop.
 */
function proposedDecision(
  proposal: LanguageProposal,
  orphanWins: boolean,
  discarded: boolean,
): OrphanAcceptDecision {
  // A ready draft is accepted as what it is, on any row; the stored draft
  // makes its AI tag legitimate, whatever the row's verdict.
  const draft = chosenDraft(proposal, orphanWins, discarded);
  const draftText = readyText(draft);
  if (draft !== undefined && draftText !== undefined && draft.moduleId !== undefined) {
    return {
      kind: 'text',
      text: draftText,
      edited: false,
      provenance: {
        moduleId: draft.moduleId,
        ...(draft.model === undefined ? {} : { model: draft.model }),
        ...(draft.freewayTier === undefined ? {} : { freewayTier: draft.freewayTier }),
      },
    };
  }
  const { verdict, text } = chosenOutcome(proposal, orphanWins);
  switch (verdict) {
    case 'patched':
    case 'carried':
      return { kind: 'text', text, edited: false };
    case 'needs-review':
      // The text is written flagged for review: an AI pass replaces it when
      // one can run, and the flag stays when none can. A text other than the
      // orphan's is a draft with the numbers already swapped.
      return text === proposal.orphanText ? { kind: 'ai' } : { kind: 'ai', draft: text };
    case 'ai':
      // Without a ready draft the orphan's text is carried over flagged for review.
      return { kind: 'ai' };
    case 'kept':
    case 'already-updated':
      // The target keeps its own text, which may already hold what the patch would write.
      return { kind: 'keep-target' };
  }
}

/**
 * One language's decision. Whatever the verdict, a text the person typed
 * that differs from what the row showed is written as their own edit; one
 * that ends up equal to it is not an edit.
 */
function decisionFor(
  proposal: LanguageProposal,
  edit: string | undefined,
  orphanWins: boolean,
  discarded: boolean,
): OrphanAcceptDecision {
  if (edit !== undefined && edit !== defaultTextFor(proposal, orphanWins, discarded)) {
    return { kind: 'text', text: edit, edited: true };
  }
  return proposedDecision(proposal, orphanWins, discarded);
}

interface DecisionDrafts {
  edits: Record<string, string> | undefined;
  useOrphan: Set<string> | undefined;
  orphanWinsDefault: boolean;
  /** Languages whose AI draft the person set aside for the row's proposal. */
  discarded?: Set<string>;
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
    const edit: string | undefined = drafts.edits?.[language];
    const orphanWins = drafts.orphanWinsDefault || (drafts.useOrphan?.has(language) ?? false);
    const discarded = drafts.discarded?.has(language) ?? false;
    decisions[language] = decisionFor(proposal, edit, orphanWins, discarded);
  }
  return decisions;
}

/**
 * The languages of a pair that Generate with AI drafts, or ticks for drafting
 * when the person picks rows: rows whose outcome is the AI one, with no edit
 * of the person's, no draft being made and no draft they discarded. The
 * pseudo-localization language never goes to a model. With `missingOnly`,
 * also none with a ready draft.
 */
export function draftableLanguages(
  pair: OrphanReviewPair,
  drafts: DecisionDrafts,
  opts?: { missingOnly?: boolean },
): string[] {
  if (!pair.target) return [];
  const languages: string[] = [];
  for (const proposal of pair.proposals) {
    const { language } = proposal;
    if (language === PSEUDO_LANGUAGE_CODE || proposal.orphanText === '') continue;
    const orphanWins = drafts.orphanWinsDefault || (drafts.useOrphan?.has(language) ?? false);
    if (chosenOutcome(proposal, orphanWins).verdict !== 'ai') continue;
    if (drafts.edits?.[language] !== undefined) continue;
    if (drafts.discarded?.has(language) === true) continue;
    const state = proposal.aiDraft?.state;
    if (state === 'generating') continue;
    if (opts?.missingOnly === true && state === 'ready') continue;
    languages.push(language);
  }
  return languages;
}

/**
 * Whether the person can pick a row to draft with AI: any row with an old
 * translation, other than the pseudo-localization language, which never goes
 * to a model. `drafting` means its draft is being made, so it cannot be
 * picked now; `no-ai` means the target takes no AI pass (ignored, or not
 * marked for translation), so no row of the pair can be drafted.
 */
export function pickState(
  proposal: LanguageProposal,
  target: OrphanReviewTarget | undefined,
): 'pickable' | 'drafting' | 'no-ai' | undefined {
  if (proposal.language === PSEUDO_LANGUAGE_CODE || proposal.orphanText === '') return undefined;
  if (target?.noAiPass === true) return 'no-ai';
  return proposal.aiDraft?.state === 'generating' ? 'drafting' : 'pickable';
}

/** The AI options, leaving out empty ones so the server picks its defaults. */
function aiOptionFields(aiOptions: OrphanAiOptions): Pick<OrphanDraftsRequest, 'aiOptions'> {
  const options: OrphanAiOptions = {};
  if (aiOptions.moduleId) options.moduleId = aiOptions.moduleId;
  if (aiOptions.model) options.model = aiOptions.model;
  if (aiOptions.reasoningEffort) options.reasoningEffort = aiOptions.reasoningEffort;
  return Object.keys(options).length > 0 ? { aiOptions: options } : {};
}

/**
 * The AI fields of an accept: the options, for the AI review it may start,
 * and whether the accepted drafts go to manual review.
 */
function aiFields(
  aiOptions: OrphanAiOptions,
  aiReviewPatched: boolean,
  draftsToReview: boolean,
): Pick<
  OrphanAcceptRequest,
  'aiOptions' | 'aiReviewPatched' | 'responseLanguage' | 'draftsToReview'
> {
  return {
    ...aiOptionFields(aiOptions),
    ...(aiReviewPatched ? { aiReviewPatched: true, ...reviewLanguageField() } : {}),
    ...(draftsToReview ? { draftsToReview: true } : {}),
  };
}

/** The pair with its drafts marked as being made by these runs. */
function markGenerating(
  pair: OrphanReviewPair,
  languages: ReadonlySet<string>,
  runId: string,
): OrphanReviewPair {
  return {
    ...pair,
    proposals: pair.proposals.map((proposal) =>
      languages.has(proposal.language)
        ? { ...proposal, aiDraft: { state: 'generating', runId } }
        : proposal,
    ),
  };
}

/** The runs making the drafts of these pairs, with the orphans each one drafts. */
function generatingRuns(pairs: OrphanReviewPair[]): Map<string, string[]> {
  const runs = new Map<string, string[]>();
  for (const pair of pairs) {
    for (const proposal of pair.proposals) {
      const draft = proposal.aiDraft;
      if (draft?.state !== 'generating') continue;
      const ids = runs.get(draft.runId) ?? [];
      if (!ids.includes(pair.orphan.id)) ids.push(pair.orphan.id);
      runs.set(draft.runId, ids);
    }
  }
  return runs;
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

function proposalUrl(pid: string, orphanId: string, targetId: string): string {
  return `/projects/${pid}/orphans/${orphanId}/proposal?targetId=${encodeURIComponent(targetId)}`;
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

/** The record without these keys; the same record when it has none of them. */
function omitKeys<V>(record: Record<string, V>, keys: Iterable<string>): Record<string, V> {
  let next: Record<string, V> | null = null;
  for (const key of keys) {
    if (!Object.hasOwn(record, key)) continue;
    next ??= { ...record };
    delete next[key];
  }
  return next ?? record;
}

/** A load with the person's picked targets put back. */
interface Repicked {
  review: OrphanReviewResponse;
  /** Orphans whose pick no longer holds: the orphan is gone, or its target could not be loaded. */
  lost: string[];
  /** A picked target is gone, or changed, since it was picked. */
  stale: boolean;
  /** Why another picked target could not be loaded, if one could not. */
  error?: unknown;
}

/**
 * The loaded review with each picked target put back. The server pairs every
 * orphan afresh on each load, so the proposal for a picked target is fetched
 * again for every orphan the load paired with another entry.
 */
async function reapplyPicks(
  pid: string,
  loaded: OrphanReviewResponse,
  picked: Record<string, string>,
): Promise<Repicked> {
  const pairs = new Map(loaded.pairs.map((pair) => [pair.orphan.id, pair]));
  const lost: string[] = [];
  const due: Array<[orphanId: string, targetId: string]> = [];
  for (const [orphanId, targetId] of Object.entries(picked)) {
    const pair = pairs.get(orphanId);
    if (!pair) lost.push(orphanId);
    else if (pair.target?.id !== targetId) due.push([orphanId, targetId]);
  }
  const outcomes = await Promise.all(
    due.map(([orphanId, targetId]) =>
      apiRequest<OrphanPairProposal>(proposalUrl(pid, orphanId, targetId)).then(
        (proposal) => ({ orphanId, proposal, err: undefined }),
        (err: unknown) => ({ orphanId, proposal: undefined, err }),
      ),
    ),
  );
  let stale = false;
  let error: unknown;
  const proposals = new Map<string, OrphanPairProposal>();
  for (const { orphanId, proposal, err } of outcomes) {
    if (proposal) {
      proposals.set(orphanId, proposal);
      continue;
    }
    lost.push(orphanId);
    if (isStaleReview(err)) stale = true;
    else error ??= err;
  }
  const review =
    proposals.size === 0
      ? loaded
      : withPairs(
          loaded,
          loaded.pairs.map((pair) => {
            const proposal = proposals.get(pair.orphan.id);
            return proposal ? retarget(pair, proposal) : pair;
          }),
        );
  return { review, lost, stale, ...(error === undefined ? {} : { error }) };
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
  discardedDrafts: Record<string, Set<string>>;
  orphanWinsDefault: boolean;
  /** The person's AI options, with the default module when they picked none. */
  aiOptions: OrphanAiOptions;
  aiReviewPatched: boolean;
  draftsToReview: boolean;
  /** Targets the person picked, by orphan. */
  picked: Record<string, string>;
  /** The target each orphan's drafts were made for. */
  draftTargets: Record<string, string>;
}

/**
 * State and actions of the orphan review workspace: the review of every
 * orphan with its pairing and proposals, the selection and the search over
 * the queue, the person's drafts and picked targets, and accept, delete and
 * re-pairing. Accepts and deletes take the pair out at once and put it back
 * when they fail; a 404 or 409 means the review is out of date, so it is
 * loaded again instead. Nothing happens for a project the view has left, or
 * once the hook has unmounted.
 */
export function useOrphanReview(
  projectId: string,
  opts: {
    aiReviewPatched: boolean;
    /** Whether accepted AI drafts go to the manual review queue. */
    draftsToReview: boolean;
    /** Module, model and reasoning effort for every AI draft made here; empty leaves them to the server. */
    aiOptions?: OrphanAiOptions;
  },
): OrphanReviewState {
  const { aiReviewPatched, draftsToReview } = opts;
  const aiOptions = opts.aiOptions ?? NO_AI_OPTIONS;
  const { t } = useTranslation('orphans');

  const [review, setReview] = useState<OrphanReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [orphanTextFor, setOrphanTextFor] = useState<Record<string, Set<string>>>({});
  const [discardedDrafts, setDiscardedDrafts] = useState<Record<string, Set<string>>>({});
  const [draftTargets, setDraftTargets] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [orphanWinsDefault, setOrphanWinsDefault] = useState(false);
  const [query, setQuery] = useState('');
  const [handled, setHandled] = useState(0);

  // Another project starts a fresh review: nothing of the last one's review,
  // drafts, picks or progress carries over. Reset during render, so no pair
  // of the last project is ever shown or acted on for this one.
  const [reviewedProject, setReviewedProject] = useState(projectId);
  if (reviewedProject !== projectId) {
    setReviewedProject(projectId);
    setReview(null);
    setLoading(true);
    setChosenId(null);
    setSkipped(new Set());
    setEdits({});
    setOrphanTextFor({});
    setDiscardedDrafts({});
    setDraftTargets({});
    setPicked({});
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
      discardedDrafts,
      orphanWinsDefault,
      aiOptions,
      aiReviewPatched,
      draftsToReview,
      picked,
      draftTargets,
    };
  });
  // Read through a ref, so a UI-language switch does not recreate the
  // callbacks (and the effect would otherwise load the review again).
  const tRef = useRef(t);
  useLayoutEffect(() => {
    tRef.current = t;
  });
  // A reply that lands after the hook unmounted changes nothing and starts nothing.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Bumped by every load, so only the latest load's reply is applied.
  const loadSeq = useRef(0);
  // Bumped whenever a load's reply replaces the review: a failed action then
  // leaves the fresher list alone instead of putting its pairs back into it.
  const reviewVersion = useRef(0);
  // Set while this hook announces its own change, which it must not reload for.
  const announcing = useRef(false);

  const isCurrent = useCallback(
    (pid: string) => mounted.current && live.current?.projectId === pid,
    [],
  );

  const forgetDrafts = useCallback((ids: string[]) => {
    setEdits((prev) => omitKeys(prev, ids));
    setOrphanTextFor((prev) => omitKeys(prev, ids));
    setDiscardedDrafts((prev) => omitKeys(prev, ids));
    setDraftTargets((prev) => omitKeys(prev, ids));
  }, []);

  /** Everything kept for orphans that are gone: drafts, picked targets and skips. */
  const forgetOrphans = useCallback(
    (ids: string[]) => {
      forgetDrafts(ids);
      setPicked((prev) => omitKeys(prev, ids));
      setSkipped((prev) => {
        if (!ids.some((id) => prev.has(id))) return prev;
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    },
    [forgetDrafts],
  );

  const fetchReview = useCallback(
    async (pid: string): Promise<void> => {
      loadSeq.current += 1;
      const seq = loadSeq.current;
      // A newer load, another project or an unmount makes this reply stale.
      const fresh = () => seq === loadSeq.current && isCurrent(pid);
      try {
        const loaded = await apiRequest<OrphanReviewResponse>(`/projects/${pid}/orphans/review`);
        if (!fresh()) return;
        const repicked = await reapplyPicks(pid, loaded, live.current?.picked ?? {});
        if (!fresh()) return;
        reviewVersion.current += 1;
        setReview(repicked.review);
        if (repicked.lost.length > 0) setPicked((prev) => omitKeys(prev, repicked.lost));
        // Drafts follow the target they were made for: a pair now paired with
        // another entry drops them.
        const targets = new Map(repicked.review.pairs.map((pair) => [pair.orphan.id, pair.target]));
        const outdated = Object.entries(live.current?.draftTargets ?? {})
          .filter(([orphanId, targetId]) => {
            const target = targets.get(orphanId);
            return targets.has(orphanId) && target?.id !== targetId;
          })
          .map(([orphanId]) => orphanId);
        if (outdated.length > 0) forgetDrafts(outdated);
        if (repicked.stale) toast.warning(tRef.current('toast.reviewStale'));
        if (repicked.error !== undefined) {
          toast.error(errorMessage(repicked.error, tRef.current('toast.changeTargetError')));
        }
      } catch (err) {
        if (!fresh()) return;
        toast.error(errorMessage(err, tRef.current('toast.loadError')));
      } finally {
        if (fresh()) setLoading(false);
      }
    },
    [forgetDrafts, isCurrent],
  );

  useEffect(() => {
    // The loading flag is raised by the initial state or the reset above;
    // fetchReview sets state only once the request settles.
    void fetchReview(projectId);
  }, [projectId, fetchReview]);

  const reload = useCallback(async () => {
    const pid = live.current?.projectId;
    if (pid === undefined || !isCurrent(pid)) return;
    setLoading(true);
    await fetchReview(pid);
  }, [fetchReview, isCurrent]);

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

  /**
   * Takes `pairs` out of the queue at once, moving the selection on when it
   * is among them, and runs `send`. Resolves with its result, or with
   * undefined when it failed or the view has moved on: a 404 or 409 reloads
   * the review, which changed since it loaded; anything else puts the pairs
   * back, unless a load replaced the list meanwhile, and reports
   * `failureText`, except a vault unlock the person dismissed.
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
        // The project's orphans changed, whatever this view does next.
        announce(pid);
        if (!isCurrent(pid)) return undefined;
        // A load during the request may have brought them back.
        removePairs(gone);
        return { value };
      } catch (err) {
        if (!isCurrent(pid)) return undefined;
        if (isStaleReview(err)) {
          toast.warning(tRef.current('toast.reviewStale'));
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
    [announce, isCurrent, reload, removePairs, restorePairs],
  );

  const decisionsFor = useCallback(
    (pair: OrphanReviewPair): OrphanDecisionDraft =>
      buildDecisions(pair, {
        edits: edits[pair.orphan.id],
        useOrphan: orphanTextFor[pair.orphan.id],
        orphanWinsDefault,
        discarded: discardedDrafts[pair.orphan.id],
      }),
    [edits, orphanTextFor, orphanWinsDefault, discardedDrafts],
  );

  const draftLanguagesFor = useCallback(
    (pair: OrphanReviewPair, draftOpts?: { missingOnly?: boolean }): string[] =>
      draftableLanguages(
        pair,
        {
          edits: edits[pair.orphan.id],
          useOrphan: orphanTextFor[pair.orphan.id],
          orphanWinsDefault,
          discarded: discardedDrafts[pair.orphan.id],
        },
        draftOpts,
      ),
    [edits, orphanTextFor, orphanWinsDefault, discardedDrafts],
  );

  const accept = useCallback(
    async (orphanId: string) => {
      const now = live.current;
      if (!now || orphanId === now.heldId) return;
      const pair = now.review?.pairs.find((p) => p.orphan.id === orphanId);
      if (!pair?.target) return;
      const decisions = buildDecisions(pair, {
        edits: now.edits[orphanId],
        useOrphan: now.useOrphanFor[orphanId],
        orphanWinsDefault: now.orphanWinsDefault,
        discarded: now.discardedDrafts[orphanId],
      });
      // The server refuses an empty text; the emptied cell stays for the person to fill.
      if (hasEmptyText(decisions)) return;
      const body: OrphanAcceptRequest = {
        targetId: pair.target.id,
        decisions,
        ...aiFields(now.aiOptions, now.aiReviewPatched, now.draftsToReview),
      };
      const outcome = await takeOutWhile(
        [pair],
        (pid) =>
          apiRequest<OrphanAcceptResult>(`/projects/${pid}/orphans/${orphanId}/accept`, {
            method: 'POST',
            body: JSON.stringify(body),
            onVaultLockedRetry: awaitUnlockedRetry,
          }),
        tRef.current('toast.acceptError'),
      );
      if (!outcome) return;
      const result = outcome.value;
      const tr = tRef.current;
      forgetOrphans([orphanId]);
      setHandled((n) => n + 1);
      toast.success(tr('toast.relinked'));
      if (result.judgeRunId) toast.success(tr('toast.aiReviewStarted'));
    },
    [forgetOrphans, takeOutWhile],
  );

  const acceptAllNumbersOnly = useCallback(async () => {
    const now = live.current;
    if (!now?.review) return;
    const pid = now.projectId;
    const group = queueOrder(now.review.pairs).filter(
      (pair) => pair.group === 'numbers-only' && pair.orphan.id !== now.heldId,
    );
    const sent: OrphanReviewPair[] = [];
    const leftOut: OrphanReviewPair[] = [];
    const items: OrphanBulkAcceptRequest['items'] = [];
    // Targets already in this accept, across every request it makes.
    const claimed = new Set<string>();
    for (const pair of group) {
      if (!pair.target) continue;
      const decisions = buildDecisions(pair, {
        edits: now.edits[pair.orphan.id],
        useOrphan: now.useOrphanFor[pair.orphan.id],
        orphanWinsDefault: now.orphanWinsDefault,
        discarded: now.discardedDrafts[pair.orphan.id],
      });
      // The server refuses an emptied text, and a second pair onto one target
      // would overwrite the first: both stay in the queue for the person.
      if (hasEmptyText(decisions) || claimed.has(pair.target.id)) {
        leftOut.push(pair);
        continue;
      }
      claimed.add(pair.target.id);
      sent.push(pair);
      items.push({ orphanId: pair.orphan.id, targetId: pair.target.id, decisions });
    }
    if (items.length === 0 && leftOut.length === 0) return;

    const version = reviewVersion.current;
    const accepted = new Set<string>();
    let judgeStarted = false;
    let lockDismissed = false;
    if (items.length > 0) {
      const gone = new Set(items.map((item) => item.orphanId));
      const from = now.selectedId;
      if (from !== null && gone.has(from)) {
        setChosenId(nextRemaining(now.visible, from, gone, now.skipped));
      }
      removePairs(gone);
      for (let start = 0; start < items.length; start += BULK_ACCEPT_CHUNK) {
        const request: OrphanBulkAcceptRequest = {
          items: items.slice(start, start + BULK_ACCEPT_CHUNK),
          ...aiFields(now.aiOptions, now.aiReviewPatched, now.draftsToReview),
        };
        try {
          const result = await apiRequest<OrphanBulkAcceptResult>(
            `/projects/${pid}/orphans/accept-bulk`,
            {
              method: 'POST',
              body: JSON.stringify(request),
              timeout: BULK_ACCEPT_TIMEOUT_MS,
              onVaultLockedRetry: awaitUnlockedRetry,
            },
          );
          for (const id of result.accepted) accepted.add(id);
          if (result.judgeRunId) judgeStarted = true;
        } catch (err) {
          // The rest is not sent: the reload below shows what is still there.
          lockDismissed = isVaultLocked(err);
          break;
        }
      }
    }

    const acceptedIds = items.map((item) => item.orphanId).filter((id) => accepted.has(id));
    // The project's orphans changed, whatever this view does next.
    if (acceptedIds.length > 0) announce(pid);
    if (!isCurrent(pid)) return;
    const tr = tRef.current;
    if (acceptedIds.length > 0) {
      // A load during the requests may have brought them back.
      removePairs(new Set(acceptedIds));
      forgetOrphans(acceptedIds);
      setHandled((n) => n + acceptedIds.length);
      toast.success(tr('toast.bulkAccepted', { count: acceptedIds.length }));
      if (judgeStarted) toast.success(tr('toast.aiReviewStarted'));
    }
    const unaccepted = sent.filter((pair) => !accepted.has(pair.orphan.id));
    const notAccepted = unaccepted.length + leftOut.length;
    if (notAccepted === 0) return;
    // Back in the queue at once; the reload then shows each one as it now stands.
    if (reviewVersion.current === version) restorePairs(unaccepted);
    await reload();
    if (lockDismissed && acceptedIds.length === 0 && leftOut.length === 0) return;
    toast.warning(tr('toast.bulkAcceptFailed', { count: notAccepted }));
  }, [announce, forgetOrphans, isCurrent, reload, removePairs, restorePairs]);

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
        tRef.current('toast.deleteError'),
      );
      if (!outcome) return;
      forgetOrphans([orphanId]);
      setHandled((n) => n + 1);
      toast.success(tRef.current('toast.deleted'));
    },
    [forgetOrphans, takeOutWhile],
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
        tRef.current('toast.deleteError'),
      );
      if (!outcome) return;
      const { deleted } = outcome.value;
      forgetOrphans(deleted);
      setHandled((n) => n + deleted.length);
      toast.success(tRef.current('toast.bulkDeleted', { count: deleted.length }));
      // An orphan already gone, or one the server could not delete: the list
      // is reloaded so it shows which are still there.
      if (deleted.length < pairs.length) await reload();
    },
    [forgetOrphans, reload, takeOutWhile],
  );

  const deleteAllUnmatched = useCallback(async () => {
    const pairs = live.current?.review?.pairs ?? [];
    await deleteMany(pairs.filter((pair) => pair.group === 'no-match').map((p) => p.orphan.id));
  }, [deleteMany]);

  const changeTarget = useCallback(
    async (orphanId: string, targetId: string) => {
      const now = live.current;
      // The tour's held orphan keeps the target it was shown with.
      if (!now || orphanId === now.heldId) return;
      const pid = now.projectId;
      try {
        const proposal = await apiRequest<OrphanPairProposal>(proposalUrl(pid, orphanId, targetId));
        if (!isCurrent(pid) || orphanId === live.current?.heldId) return;
        const before = live.current?.review?.pairs.find((p) => p.orphan.id === orphanId)?.target;
        updatePairs((pairs) =>
          pairs.map((pair) => (pair.orphan.id === orphanId ? retarget(pair, proposal) : pair)),
        );
        // Kept across reloads, which pair every orphan afresh.
        setPicked((prev) =>
          prev[orphanId] === targetId ? prev : { ...prev, [orphanId]: targetId },
        );
        // The drafts were made against the last target's proposals.
        if (before?.id !== targetId) forgetDrafts([orphanId]);
      } catch (err) {
        if (!isCurrent(pid)) return;
        if (isStaleReview(err)) {
          toast.warning(tRef.current('toast.reviewStale'));
          await reload();
          return;
        }
        toast.error(errorMessage(err, tRef.current('toast.changeTargetError')));
      }
    },
    [forgetDrafts, isCurrent, reload, updatePairs],
  );

  /**
   * Puts fresh proposals on the pairs of these orphans, as long as each is
   * still paired with the target they were loaded for. A pair already gone
   * is left alone; a failed load changes nothing.
   */
  const refreshPairs = useCallback(
    async (pid: string, orphanIds: string[]) => {
      const pairs = (live.current?.review?.pairs ?? []).filter(
        (pair) => orphanIds.includes(pair.orphan.id) && pair.target !== undefined,
      );
      const loaded = await Promise.all(
        pairs.map((pair) =>
          apiRequest<OrphanPairProposal>(proposalUrl(pid, pair.orphan.id, pair.target!.id)).then(
            (proposal) => ({ pair, proposal }),
            () => undefined,
          ),
        ),
      );
      if (!isCurrent(pid)) return;
      const fresh = new Map<string, OrphanPairProposal>();
      for (const item of loaded) {
        if (item) fresh.set(`${item.pair.orphan.id}\0${item.pair.target!.id}`, item.proposal);
      }
      if (fresh.size === 0) return;
      updatePairs((current) =>
        current.map((pair) => {
          const proposal = fresh.get(`${pair.orphan.id}\0${pair.target?.id ?? ''}`);
          return proposal ? { ...pair, proposals: proposal.proposals } : pair;
        }),
      );
    },
    [isCurrent, updatePairs],
  );

  /** Records the target a draft is made for, so a reload that re-pairs the orphan drops it. */
  const noteDraftTarget = useCallback((orphanId: string) => {
    const targetId = live.current?.review?.pairs.find((p) => p.orphan.id === orphanId)?.target?.id;
    if (targetId === undefined) return;
    setDraftTargets((prev) =>
      prev[orphanId] === targetId ? prev : { ...prev, [orphanId]: targetId },
    );
  }, []);

  /**
   * Asks the server for AI drafts of these items and marks their rows as
   * generating. The runs show in the Activity tab, and the rows fill in when
   * each run ends. A 404 or 409 reloads the review, which changed since it
   * loaded.
   */
  const requestDrafts = useCallback(
    async (items: OrphanDraftsRequest['items']): Promise<OrphanDraftsResult | undefined> => {
      const now = live.current;
      if (!now || items.length === 0) return undefined;
      const pid = now.projectId;
      const tr = tRef.current;
      const request: OrphanDraftsRequest = { items, ...aiOptionFields(now.aiOptions) };
      let result: OrphanDraftsResult;
      try {
        result = await apiRequest<OrphanDraftsResult>(`/projects/${pid}/orphans/drafts`, {
          method: 'POST',
          body: JSON.stringify(request),
          onVaultLockedRetry: awaitUnlockedRetry,
        });
      } catch (err) {
        if (!isCurrent(pid)) return undefined;
        if (isStaleReview(err)) {
          toast.warning(tr('toast.reviewStale'));
          await reload();
          return undefined;
        }
        if (!isVaultLocked(err)) toast.error(errorMessage(err, tr('toast.draftsError')));
        return undefined;
      }
      if (!isCurrent(pid)) return undefined;
      // Only the languages the server queued are being drafted; it skips one
      // already being drafted, or one with a ready draft it was not asked to redo.
      const runOf = new Map(result.started.map((start) => [start.orphanId, start]));
      if (runOf.size > 0) {
        updatePairs((pairs) =>
          pairs.map((pair) => {
            const start = runOf.get(pair.orphan.id);
            return start ? markGenerating(pair, new Set(start.languages), start.runId) : pair;
          }),
        );
        toast.success(tr('toast.draftsStarted', { count: runOf.size }));
      }
      // Each orphan that could not start keeps its rows as they were.
      if (result.failed.length > 0) {
        toast.warning(tr(runOf.size > 0 ? 'toast.draftsSomeNotStarted' : 'toast.draftsNotStarted'));
      }
      return result;
    },
    [isCurrent, reload, updatePairs],
  );

  const generate = useCallback(
    async (orphanId: string, picked?: string[]) => {
      const now = live.current;
      if (!now || orphanId === now.heldId) return;
      const pair = now.review?.pairs.find((p) => p.orphan.id === orphanId);
      if (!pair?.target) return;
      if (picked !== undefined) {
        const byLanguage = new Map(pair.proposals.map((p) => [p.language, p]));
        const languages = picked.filter((lang) => {
          const proposal = byLanguage.get(lang);
          return proposal !== undefined && pickState(proposal, pair.target) === 'pickable';
        });
        if (languages.length === 0) return;
        const targetId = pair.target.id;
        const result = await requestDrafts([
          { orphanId, targetId, languages, regenerate: true, picked: true },
        ]);
        // Only a row the server started drafting is changed: its edit and any
        // draft set aside go, and a kept row switches to the orphan's
        // translation, which the draft updates. A row that did not start
        // keeps everything the person had.
        const started = new Set(
          result?.started.find((start) => start.orphanId === orphanId)?.languages ?? [],
        );
        const after = live.current;
        const stillPaired =
          after?.review?.pairs.find((p) => p.orphan.id === orphanId)?.target?.id === targetId;
        if (started.size === 0 || !after || !stillPaired) return;
        noteDraftTarget(orphanId);
        const startedLanguages = [...started];
        setEdits((prev) =>
          prev[orphanId] === undefined
            ? prev
            : { ...prev, [orphanId]: omitKeys(prev[orphanId], startedLanguages) },
        );
        setDiscardedDrafts((prev) => {
          const langs = prev[orphanId];
          if (!langs || !startedLanguages.some((lang) => langs.has(lang))) return prev;
          return { ...prev, [orphanId]: new Set([...langs].filter((l) => !started.has(l))) };
        });
        const switched = after.orphanWinsDefault
          ? []
          : startedLanguages.filter((lang) => byLanguage.get(lang)?.verdict === 'kept');
        if (switched.length > 0) {
          setOrphanTextFor((prev) => ({
            ...prev,
            [orphanId]: new Set([...(prev[orphanId] ?? []), ...switched]),
          }));
        }
        return;
      }
      const languages = draftableLanguages(pair, {
        edits: now.edits[orphanId],
        useOrphan: now.useOrphanFor[orphanId],
        orphanWinsDefault: now.orphanWinsDefault,
        discarded: now.discardedDrafts[orphanId],
      });
      if (languages.length === 0) return;
      // The pair's own button makes its ready drafts again too.
      await requestDrafts([{ orphanId, targetId: pair.target.id, languages, regenerate: true }]);
    },
    [noteDraftTarget, requestDrafts],
  );

  const generateMany = useCallback(
    async (ids?: string[]) => {
      const now = live.current;
      if (!now?.review) return;
      const wanted = ids ? new Set(ids) : undefined;
      // A target takes one orphan's drafts per request.
      const claimed = new Set<string>();
      const items: OrphanDraftsRequest['items'] = [];
      for (const pair of queueOrder(now.review.pairs)) {
        if (!pair.target || pair.orphan.id === now.heldId) continue;
        if (wanted && !wanted.has(pair.orphan.id)) continue;
        if (claimed.has(pair.target.id)) continue;
        const languages = draftableLanguages(
          pair,
          {
            edits: now.edits[pair.orphan.id],
            useOrphan: now.useOrphanFor[pair.orphan.id],
            orphanWinsDefault: now.orphanWinsDefault,
            discarded: now.discardedDrafts[pair.orphan.id],
          },
          { missingOnly: true },
        );
        if (languages.length === 0) continue;
        claimed.add(pair.target.id);
        items.push({ orphanId: pair.orphan.id, targetId: pair.target.id, languages });
      }
      // The server takes at most 500 items per request.
      for (let start = 0; start < items.length; start += DRAFTS_CHUNK) {
        await requestDrafts(items.slice(start, start + DRAFTS_CHUNK));
      }
    },
    [requestDrafts],
  );

  // Draft runs are watched through the shared run list, as other runs are:
  // while a row is generating the list is polled, and once a run ends the
  // pairs it drafted load their proposals again.
  // The last failure message, so runs that fail alike one after another say it once.
  const lastFailure = useRef<{ message: string; at: number } | null>(null);
  /**
   * Says why these ended draft runs left drafts unmade: one message for them
   * all. Their errors are read from the run list: a run's end can arrive as a
   * live update, which carries no errors.
   */
  const reportDraftFailures = useCallback(
    async (pid: string, runIds: string[]) => {
      let runs: RunStatus[];
      try {
        runs = await apiRequest<RunStatus[]>(`/projects/${pid}/runs`);
      } catch {
        runs = useRunStore.getState().runs;
      }
      if (!isCurrent(pid)) return;
      const ended = runs.filter((run) => runIds.includes(run.runId));
      const reason = ended.flatMap((run) => run.errors ?? []).find((e) => e.message)?.message;
      // A run that made none of its drafts points at the module; one that made
      // some had trouble with some texts.
      const none = ended.length > 0 && ended.every((run) => run.completed === 0);
      const tr = tRef.current;
      let message: string;
      if (none) {
        message =
          reason === undefined
            ? tr('toast.draftsFailed')
            : tr('toast.draftsFailedReason', { reason });
      } else {
        message =
          reason === undefined
            ? tr('toast.draftsPartlyFailed')
            : tr('toast.draftsPartlyFailedReason', { reason });
      }
      const now = Date.now();
      const last = lastFailure.current;
      if (last !== null && last.message === message && now - last.at < SAME_FAILURE_MS) return;
      lastFailure.current = { message, at: now };
      toast.error(message);
    },
    [isCurrent],
  );

  const startPolling = useRunStore((s) => s.startPolling);
  const cancelRun = useRunStore((s) => s.cancelRun);
  const draftRuns = useMemo(() => generatingRuns(review?.pairs ?? []), [review]);
  const settledRuns = useRef(new Set<string>());
  useEffect(() => {
    if (draftRuns.size === 0) return;
    startPolling(projectId);
    const check = (runs: RunStatus[]) => {
      const failed: string[] = [];
      for (const [runId, orphanIds] of draftRuns) {
        if (settledRuns.current.has(runId)) continue;
        const run = runs.find((r) => r.runId === runId);
        if (!run || isRunActive(run)) continue;
        settledRuns.current.add(runId);
        // A run that ended without some of its drafts says why, instead of the
        // rows quietly going back to their proposals. A stopped run needs no
        // word, and a failed one the run list already reports.
        if (
          run.failed > 0 &&
          run.status !== RunStatusCode.Cancelled &&
          run.status !== RunStatusCode.Failed
        ) {
          failed.push(runId);
        }
        void refreshPairs(projectId, orphanIds);
      }
      if (failed.length > 0) void reportDraftFailures(projectId, failed);
    };
    const unsubscribe = useRunStore.subscribe((s) => check(s.runs));
    // A run that ended before this subscription is caught on the next tick.
    void Promise.resolve().then(() => check(useRunStore.getState().runs));
    return unsubscribe;
  }, [draftRuns, projectId, refreshPairs, reportDraftFailures, startPolling]);

  const stopDrafts = useCallback(
    async (orphanId: string) => {
      const now = live.current;
      if (!now) return;
      const pid = now.projectId;
      const pair = now.review?.pairs.find((p) => p.orphan.id === orphanId);
      const runIds = new Set<string>();
      for (const proposal of pair?.proposals ?? []) {
        if (proposal.aiDraft?.state === 'generating') runIds.add(proposal.aiDraft.runId);
      }
      try {
        // The run watcher above loads the rows again once each run has stopped.
        await Promise.all([...runIds].map((runId) => cancelRun(pid, runId)));
      } catch (err) {
        if (isCurrent(pid)) toast.error(errorMessage(err, tRef.current('toast.stopDraftsError')));
      }
    },
    [cancelRun, isCurrent],
  );

  const draftRunOrphanCount = useCallback(
    (orphanId: string) => {
      const runIds = new Set<string>();
      for (const [runId, orphanIds] of draftRuns) {
        if (orphanIds.includes(orphanId)) runIds.add(runId);
      }
      const orphans = new Set<string>();
      for (const runId of runIds) for (const id of draftRuns.get(runId) ?? []) orphans.add(id);
      return orphans.size;
    },
    [draftRuns],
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

  const setEdit = useCallback(
    (orphanId: string, lang: string, text: string | undefined) => {
      noteDraftTarget(orphanId);
      setEdits((prev) => {
        if (text !== undefined) {
          return { ...prev, [orphanId]: { ...prev[orphanId], [lang]: text } };
        }
        if (prev[orphanId]?.[lang] === undefined) return prev;
        return { ...prev, [orphanId]: omitKeys(prev[orphanId], [lang]) };
      });
    },
    [noteDraftTarget],
  );

  const toggleUseOrphan = useCallback(
    (orphanId: string, lang: string) => {
      noteDraftTarget(orphanId);
      setOrphanTextFor((prev) => {
        const langs = new Set(prev[orphanId]);
        if (langs.has(lang)) langs.delete(lang);
        else langs.add(lang);
        return { ...prev, [orphanId]: langs };
      });
    },
    [noteDraftTarget],
  );

  const discardDraft = useCallback(
    (orphanId: string, lang: string) => {
      noteDraftTarget(orphanId);
      setDiscardedDrafts((prev) =>
        prev[orphanId]?.has(lang) === true
          ? prev
          : { ...prev, [orphanId]: new Set(prev[orphanId]).add(lang) },
      );
    },
    [noteDraftTarget],
  );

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
    discardedDrafts,
    discardDraft,
    orphanWinsDefault,
    setOrphanWinsDefault,
    stopDrafts,
    draftRunOrphanCount,
    decisionsFor,
    draftLanguagesFor,
    accept,
    generate,
    generateMany,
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
