/**
 * Orphan review: pairs each orphan a CSV re-import left behind with the live
 * entry it most likely became, and proposes what each of its translations
 * should become there. Nothing here writes; an accept applies a proposal.
 *
 * Pairing runs in two passes, so an exact match is never lost to an earlier
 * orphan's fuzzy one. The first pass gives an orphan the live client entry
 * with its key, else a live entry whose source differs from its own only in
 * the numbers. The second ranks the remaining orphans' candidates by trigram
 * similarity, for the first SIMILARITY_CAP of them in queue order; the rest,
 * and every orphan whose query finds no trigram support, are reported as not
 * evaluated, never as unmatched. A live entry is the target of at most one
 * orphan: when two orphans want the same entry, the better pair takes it and
 * the other moves on to its next candidate.
 */
import type {
  LanguageProposal,
  OrphanAiDraft,
  OrphanChangeClass,
  OrphanEntry,
  OrphanMatchReason,
  OrphanPairProposal,
  OrphanReviewCounts,
  OrphanReviewGroup,
  OrphanReviewPair,
  OrphanReviewResponse,
  OrphanReviewTarget,
  Project,
  ProposalAlternative,
  ProposalReason,
  ProposalVerdict,
  StringEntry,
} from '@zercade-dev/narn-shared';
import {
  PSEUDO_LANGUAGE_CODE,
  classifyChange,
  entryCollection,
  findLocalizedNumberTokens,
  normalizeCosmetic,
  numberSpellings,
  parseNumber,
  proposePatch,
  RunStatusCode,
  slotNumbers,
} from '@zercade-dev/narn-shared';
import { LQAGate } from '../modules/M10-lqa-gate.js';
import { getProjectStore, getRunStore, getStringStore } from '../storage/registry.js';
import { currentDraft, draftView, takesAiPass } from './orphan-drafts.js';
import type { ScoredCandidate, StringStore } from '../storage/types.js';
import { ValidationError } from '../types/errors.js';

/** Lowest trigram similarity at which a live entry is taken for what an orphan became. */
export const SIMILARITY_THRESHOLD = 0.5;
/** Orphans per review whose candidates are ranked by similarity; later ones stay not paired. */
export const SIMILARITY_CAP = 500;
/**
 * Candidates listed per orphan in a similarity round. The database scores
 * every live entry whatever the limit, so a longer list costs little and
 * spares rounds.
 */
export const SIMILARITY_CANDIDATES = 20;
/** Similarity queries in flight at once. */
const SIMILARITY_QUERY_BATCH = 4;
/**
 * Pairs whose proposals are worked out between yields to the event loop:
 * proposals are synchronous work, and a large review must not hold up the
 * server's other requests while it runs.
 */
const PAIRS_PER_YIELD = 25;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export interface OrphanReviewOptions {
  /**
   * Pairs and counts only: `pairs` comes back empty, and since no proposal is
   * worked out, `patchable` and `aiPass` stay 0.
   */
  summaryOnly?: boolean;
  /** Whether an AI pass can run; without one, a language that needs it is proposed for review. */
  aiAvailable: boolean;
  /**
   * The status this process's draft engine holds for a run, undefined for a
   * run it does not know. The engine keeps runs in memory, so a run a restart
   * cut off is unknown to it while the run store still says it is running.
   * Without it, the run store alone says whether a run has ended.
   */
  draftRunStatus?: DraftRunStatus;
}

/** The status the draft engine holds for a run, undefined for a run it does not know. */
export type DraftRunStatus = (runId: string) => RunStatusCode | undefined;

type ChangeInfo = ReturnType<typeof classifyChange>;

interface Pairing {
  matchReason: OrphanMatchReason;
  target?: StringEntry;
  similarity?: number;
}

/** Each orphan's pairing so far, and the live entries already taken. */
class Pairings {
  private readonly byOrphan = new Map<string, Pairing>();
  private readonly taken = new Set<string>();

  get(orphanId: string): Pairing | undefined {
    return this.byOrphan.get(orphanId);
  }

  isDecided(orphanId: string): boolean {
    return this.byOrphan.has(orphanId);
  }

  isTaken(entryId: string): boolean {
    return this.taken.has(entryId);
  }

  takenIds(): string[] {
    return [...this.taken];
  }

  pair(
    orphan: StringEntry,
    target: StringEntry,
    matchReason: OrphanMatchReason,
    similarity?: number,
  ): void {
    this.byOrphan.set(orphan.id, {
      matchReason,
      target,
      ...(similarity === undefined ? {} : { similarity }),
    });
    this.taken.add(target.id);
  }

  leave(orphan: StringEntry, matchReason: 'none' | 'not-evaluated'): void {
    this.byOrphan.set(orphan.id, { matchReason });
  }
}

const NOT_EVALUATED: Pairing = { matchReason: 'not-evaluated' };

const COUNT_OF_GROUP = {
  'numbers-only': 'numbersOnly',
  'text-changed': 'textChanged',
  'no-match': 'noMatch',
  'not-paired': 'notPaired',
} as const satisfies Record<OrphanReviewGroup, keyof OrphanReviewCounts>;

const SILENT_LOGGER = {
  info: (): undefined => undefined,
  warn: (): undefined => undefined,
  debug: (): undefined => undefined,
};
let proposalGateInstance: LQAGate | undefined;

/**
 * The LQA gate a proposal is checked with: the project's own checks, without
 * the pass or fail log line a stored verdict gets. A proposal is not a stored
 * translation, and a review checks every patched language on every load, so
 * logging each would bury the log's real entries.
 */
function proposalGate(): LQAGate {
  proposalGateInstance ??= new LQAGate({ logger: SILENT_LOGGER });
  return proposalGateInstance;
}

function addTo<V>(map: Map<string, V[]>, key: string, value: V): void {
  const values = map.get(key);
  if (values) values.push(value);
  else map.set(key, [value]);
}

/** Ascending order that also holds for infinite values, which sort last. */
function ascending(a: number, b: number): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function byText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** A new entry first: an import added it, so it is the likelier successor. */
function newFirst(a: StringEntry, b: StringEntry): number {
  return Number(b.flaggedNew === true) - Number(a.flaggedNew === true);
}

/** Rows apart in CSV order; infinite when either entry has no row. */
function rowDistance(a: StringEntry, b: StringEntry): number {
  if (a.sortIndex == null || b.sortIndex == null) return Infinity;
  return Math.abs(a.sortIndex - b.sortIndex);
}

/** The summed change of corresponding numbers; infinite when one cannot be read. */
function numericDistance(from: string[], to: string[], language: string): number {
  let sum = 0;
  from.forEach((token, i) => {
    sum += Math.abs(parseNumber(token, language) - parseNumber(to[i] ?? '', language));
  });
  return Number.isNaN(sum) ? Infinity : sum;
}

/** The text of the entry's own record for a language; empty when it has none. */
function ownText(entry: StringEntry, language: string): string {
  if (!Object.hasOwn(entry.translations, language)) return '';
  return entry.translations[language]?.text ?? '';
}

function countTranslations(entry: StringEntry): number {
  return Object.values(entry.translations).filter((record) => record?.text).length;
}

/** Most translations first, the most work to redo, then by source text. */
function inQueueOrder(orphans: OrphanEntry[]): OrphanEntry[] {
  return orphans.sort(
    (a, b) =>
      b.translationCount - a.translationCount ||
      byText(a.sourceText, b.sourceText) ||
      byText(a.id, b.id),
  );
}

/**
 * A re-imported client row keeps its key, so the live client entry with the
 * orphan's key is what it became.
 */
function pairBySameKey(orphans: OrphanEntry[], live: StringEntry[], pairings: Pairings): void {
  const byKey = new Map<string, StringEntry[]>();
  for (const entry of live) {
    if (entryCollection(entry) === 'client' && entry.textKey) addTo(byKey, entry.textKey, entry);
  }
  for (const orphan of orphans) {
    if (pairings.isDecided(orphan.id)) continue;
    if (entryCollection(orphan) !== 'client' || !orphan.textKey) continue;
    // A key on several live rows: the new one first, then the nearest row.
    const [target] = (byKey.get(orphan.textKey) ?? [])
      .filter((entry) => !pairings.isTaken(entry.id))
      .sort((a, b) => newFirst(a, b) || ascending(rowDistance(orphan, a), rowDistance(orphan, b)));
    if (target) pairings.pair(orphan, target, 'same-key');
  }
}

/** Collection, number count and the cosmetically normalized text with every number as a slot. */
function slotKey(entry: StringEntry, slots: { slotted: string; numbers: string[] }): string {
  return JSON.stringify([
    entryCollection(entry),
    slots.numbers.length,
    normalizeCosmetic(slots.slotted),
  ]);
}

interface NumbersPair {
  orphan: OrphanEntry;
  queue: number;
  entry: StringEntry;
  order: number;
  distance: number;
  rowGap: number;
}

/**
 * Pairs orphans with live entries whose source differs only in its numbers:
 * the same text once every number is a slot, with as many numbers. The test is
 * exact rather than a similarity score, since short strings such as
 * "Cooldown: 12s" and "Cooldown: 10s" share few trigrams. When such pairs
 * compete for an entry, a new entry wins, then the smallest change in the
 * numbers, then the nearest CSV row, then queue order. The pair is reported as
 * `similar` with no score.
 */
function pairByNumbers(
  orphans: OrphanEntry[],
  live: StringEntry[],
  sourceLanguage: string,
  pairings: Pairings,
): void {
  const bySlots = new Map<
    string,
    Array<{ entry: StringEntry; order: number; numbers: string[] }>
  >();
  live.forEach((entry, order) => {
    const slots = slotNumbers(entry.sourceText);
    addTo(bySlots, slotKey(entry, slots), { entry, order, numbers: slots.numbers });
  });
  const pairs: NumbersPair[] = [];
  orphans.forEach((orphan, queue) => {
    if (pairings.isDecided(orphan.id)) return;
    const slots = slotNumbers(orphan.sourceText);
    for (const candidate of bySlots.get(slotKey(orphan, slots)) ?? []) {
      if (pairings.isTaken(candidate.entry.id)) continue;
      pairs.push({
        orphan,
        queue,
        entry: candidate.entry,
        order: candidate.order,
        distance: numericDistance(slots.numbers, candidate.numbers, sourceLanguage),
        rowGap: rowDistance(orphan, candidate.entry),
      });
    }
  });
  pairs.sort(
    (a, b) =>
      newFirst(a.entry, b.entry) ||
      ascending(a.distance, b.distance) ||
      ascending(a.rowGap, b.rowGap) ||
      a.queue - b.queue ||
      a.order - b.order,
  );
  for (const { orphan, entry } of pairs) {
    if (!pairings.isDecided(orphan.id) && !pairings.isTaken(entry.id)) {
      pairings.pair(orphan, entry, 'similar');
    }
  }
}

interface SimilarityInput {
  projectId: string;
  store: StringStore;
  orphans: OrphanEntry[];
  live: StringEntry[];
}

interface SimilarPair {
  orphan: OrphanEntry;
  queue: number;
  entry: StringEntry;
  similarity: number;
  rowGap: number;
  /** Place in the orphan's own ranked list. */
  position: number;
}

/**
 * The most similar pair first; equal scores go to a new entry, then the
 * nearest row, then queue order.
 */
function bySimilarity(a: SimilarPair, b: SimilarPair): number {
  return (
    b.similarity - a.similarity ||
    newFirst(a.entry, b.entry) ||
    ascending(a.rowGap, b.rowGap) ||
    a.queue - b.queue ||
    a.position - b.position
  );
}

/**
 * Each asking orphan's best live candidates by trigram similarity, leaving out
 * every entry already taken; the query itself skips stamped orphans. An
 * orphan whose query finds no trigram support gets no list, and neither does
 * any orphan after it, since every query then fails alike.
 */
async function rankCandidates(
  input: SimilarityInput,
  asking: OrphanEntry[],
  takenIds: string[],
): Promise<Map<string, ScoredCandidate[]>> {
  const lists = new Map<string, ScoredCandidate[]>();
  for (let start = 0; start < asking.length; start += SIMILARITY_QUERY_BATCH) {
    const batch = asking.slice(start, start + SIMILARITY_QUERY_BATCH);
    const results = await Promise.all(
      batch.map((orphan) =>
        input.store.topSimilarLive(
          input.projectId,
          orphan.sourceText,
          takenIds,
          entryCollection(orphan),
          SIMILARITY_CANDIDATES,
        ),
      ),
    );
    batch.forEach((orphan, i) => {
      const rows = results[i];
      if (rows) lists.set(orphan.id, rows);
    });
    if (results.some((rows) => rows === null)) break;
  }
  return lists;
}

/**
 * Pairs the remaining orphans by trigram similarity, for the first
 * SIMILARITY_CAP of them in queue order, in rounds. Each round lists every
 * asking orphan's best free candidates and takes the most similar pairs first.
 * An orphan whose full list went entirely to better pairs in that round asks
 * again in the next one, since more candidates may qualify past its list; a
 * shorter list, or one that reached below the threshold, held every candidate
 * that does. Each further round therefore follows one that paired at least a
 * full list's worth of orphans, so the rounds end.
 */
async function pairBySimilarity(input: SimilarityInput, pairings: Pairings): Promise<void> {
  const remaining = input.orphans.filter((orphan) => !pairings.isDecided(orphan.id));
  const evaluated = remaining.slice(0, SIMILARITY_CAP);
  for (const orphan of remaining.slice(SIMILARITY_CAP)) pairings.leave(orphan, 'not-evaluated');

  const queueOf = new Map(evaluated.map((orphan, queue) => [orphan.id, queue]));
  const liveById = new Map(input.live.map((entry) => [entry.id, entry]));
  /** The listed candidates that qualify, as pairs to contest. */
  const qualifying = (orphan: OrphanEntry, rows: ScoredCandidate[]): SimilarPair[] =>
    rows.flatMap((row, position) => {
      const entry = liveById.get(row.id);
      if (!entry || row.similarity < SIMILARITY_THRESHOLD) return [];
      const queue = queueOf.get(orphan.id) ?? 0;
      const rowGap = rowDistance(orphan, entry);
      return [{ orphan, queue, entry, similarity: row.similarity, rowGap, position }];
    });

  let asking = evaluated;
  while (asking.length > 0) {
    const lists = await rankCandidates(input, asking, pairings.takenIds());
    const contenders = asking.flatMap((orphan) => qualifying(orphan, lists.get(orphan.id) ?? []));
    const takenNow = new Set<string>();
    for (const { orphan, entry, similarity } of contenders.sort(bySimilarity)) {
      if (pairings.isDecided(orphan.id) || pairings.isTaken(entry.id)) continue;
      pairings.pair(orphan, entry, 'similar', similarity);
      takenNow.add(entry.id);
    }
    const lostFullList = (rows: ScoredCandidate[]): boolean =>
      rows.length === SIMILARITY_CANDIDATES &&
      rows.every((row) => row.similarity >= SIMILARITY_THRESHOLD && takenNow.has(row.id));
    const again: OrphanEntry[] = [];
    for (const orphan of asking) {
      if (pairings.isDecided(orphan.id)) continue;
      const rows = lists.get(orphan.id);
      if (rows === undefined) pairings.leave(orphan, 'not-evaluated');
      else if (lostFullList(rows)) again.push(orphan);
      else pairings.leave(orphan, 'none');
    }
    asking = again;
  }
}

async function pairOrphans(input: SimilarityInput & { sourceLanguage: string }): Promise<Pairings> {
  const pairings = new Pairings();
  pairBySameKey(input.orphans, input.live, pairings);
  pairByNumbers(input.orphans, input.live, input.sourceLanguage, pairings);
  await pairBySimilarity(input, pairings);
  return pairings;
}

interface ProposalContext {
  projectId: string;
  project: Project;
  aiAvailable: boolean;
  /**
   * Runs that made drafts and are no longer running, with how they ended
   * (undefined: gone, as after a restart): a draft still generating there
   * never will.
   */
  endedRuns: ReadonlyMap<string, RunStatusCode | undefined>;
}

/** Whether a run's status is one of a run that has not ended. */
export function isActiveRunStatus(status: RunStatusCode | undefined): boolean {
  return status !== undefined && ACTIVE_RUN_STATUSES.has(status);
}

const ACTIVE_RUN_STATUSES = new Set<RunStatusCode>([
  RunStatusCode.Pending,
  RunStatusCode.Queued,
  RunStatusCode.Running,
  RunStatusCode.Paused,
]);

/**
 * The draft runs among these orphans' generating drafts that have ended or
 * are gone, as after a restart. With the draft engine's statuses, a run the
 * engine does not know has ended: a restart cut it off, and the run store,
 * which still says it is running, is never asked. Otherwise a run whose
 * status cannot be read counts as still running.
 */
async function endedDraftRuns(
  projectId: string,
  orphans: StringEntry[],
  draftRunStatus?: DraftRunStatus,
): Promise<Map<string, RunStatusCode | undefined>> {
  const runIds = new Set<string>();
  for (const orphan of orphans) {
    for (const draft of Object.values(orphan.orphanAiDrafts ?? {})) {
      if (draft.state === 'generating') runIds.add(draft.runId);
    }
  }
  const ended = new Map<string, RunStatusCode | undefined>();
  if (draftRunStatus) {
    for (const runId of runIds) {
      const status = draftRunStatus(runId);
      if (!isActiveRunStatus(status)) ended.set(runId, status);
    }
    return ended;
  }
  const runStore = getRunStore();
  for (const runId of runIds) {
    try {
      const run = await runStore.getRun(projectId, runId);
      if (!run || !ACTIVE_RUN_STATUSES.has(run.status)) ended.set(runId, run?.status);
    } catch {
      // Unknown: shown as still generating until a later load can tell.
    }
  }
  return ended;
}

/**
 * The language's AI draft as the review shows it. One whose run ended
 * unfinished failed, unless the person stopped that run: then there is no
 * draft, and the row shows its proposal again.
 */
function draftFor(
  orphan: StringEntry,
  target: StringEntry,
  language: string,
  ctx: ProposalContext,
): OrphanAiDraft | undefined {
  const draft = currentDraft(orphan, target, language);
  if (!draft) return undefined;
  if (draft.state === 'generating' && ctx.endedRuns.has(draft.runId)) {
    if (ctx.endedRuns.get(draft.runId) === RunStatusCode.Cancelled) return undefined;
    return { ...draftView(draft), state: 'failed' };
  }
  return draftView(draft);
}

type ChangeOutcome =
  | { verdict: 'carried' }
  | { verdict: 'patched'; text: string }
  | { verdict: 'ai'; reason: ProposalReason; draft?: string };

/** What the source change alone makes of one language's text. */
function changeOutcome(
  change: ChangeInfo,
  oldSourceNumbers: string[],
  text: string,
  sourceLanguage: string,
  language: string,
): ChangeOutcome {
  switch (change.changeClass) {
    case 'cosmetic':
      return { verdict: 'carried' };
    case 'numbers-only':
      return proposePatch({
        oldSourceNumbers,
        numberChanges: change.numberChanges,
        oldTranslation: text,
        sourceLanguage,
        targetLanguage: language,
      });
    case 'text':
      return { verdict: 'ai', reason: 'text-changed' };
  }
}

/** Every language either entry has text for, in the project's language order, then by code. */
function languagesWithText(orphan: StringEntry, target: StringEntry, project: Project): string[] {
  const languages = new Set<string>();
  for (const entry of [orphan, target]) {
    for (const [language, record] of Object.entries(entry.translations)) {
      if (record?.text) languages.add(language);
    }
  }
  const position = (language: string): number => {
    const index = project.activeLanguages.indexOf(language);
    return index === -1 ? Infinity : index;
  };
  return [...languages].sort((a, b) => ascending(position(a), position(b)) || byText(a, b));
}

/**
 * Whether a target text of its own still carries an old changed number of a
 * numbers-only change, as a spreadsheet written before the change does. Such
 * a text is an outdated copy, so the orphan's text is worked on instead. A
 * target text holding none of the old numbers was already updated or is
 * written differently, and is kept as it is.
 */
function targetIsStale(
  change: ChangeInfo,
  targetText: string,
  ctx: ProposalContext,
  language: string,
): boolean {
  if (change.changeClass !== 'numbers-only') return false;
  const sourceLanguage = ctx.project.sourceLanguage;
  const tokens = new Set(findLocalizedNumberTokens(targetText, language).map((t) => t.value));
  return change.numberChanges.some(({ from }) =>
    numberSpellings(from, sourceLanguage, language).some((spelling) => tokens.has(spelling)),
  );
}

/** A language's outcome once the LQA gate and the AI pass's availability have had their say. */
interface Resolved {
  verdict: ProposalAlternative['verdict'];
  text: string;
  reason?: ProposalReason;
}

/**
 * Settles what the source change makes of a text into what accepting does:
 * a carried text as it is, a patch that passes the LQA gate, or else the AI
 * pass. An AI pass that cannot run, because no AI module is available or the
 * target is not translated or is excluded from AI, leaves the text flagged
 * for review instead: the patch's draft when only a plural form is in doubt,
 * else `fallback`, the text as it stands. Such a row keeps the reason the AI
 * pass was wanted, unless the target takes none at all.
 */
async function resolveOutcome(
  outcome: ChangeOutcome,
  fallback: string,
  language: string,
  pair: { orphan: StringEntry; target: StringEntry },
  ctx: ProposalContext,
): Promise<Resolved> {
  if (outcome.verdict === 'carried') return { verdict: 'carried', text: fallback };
  let reason: ProposalReason;
  let draft: string | undefined;
  if (outcome.verdict === 'patched') {
    const lqa = await proposalGate().check(pair.target, outcome.text, language, {
      projectId: ctx.projectId,
      project: ctx.project,
    });
    if (lqa.passed) return { verdict: 'patched', text: outcome.text };
    reason = 'lqa';
  } else {
    reason = outcome.reason;
    draft = outcome.draft;
  }
  const flagged = draft ?? fallback;
  if (!takesAiPass(pair.orphan, pair.target)) {
    return { verdict: 'needs-review', text: flagged, reason: 'not-translatable' };
  }
  if (!ctx.aiAvailable) return { verdict: 'needs-review', text: flagged, reason };
  return { verdict: 'ai', text: '', reason };
}

/**
 * One language's proposal:
 * - with no orphan text there is nothing to move, so the target's text is kept;
 * - a target text of its own wins (`kept`), or is `already-updated` when it is
 *   what the patch would write. A target text equal to the orphan's is the old
 *   translation the CSV wrote back, so it counts as no text of its own. In a
 *   numbers-only change, a target text that still carries an old number is an
 *   outdated copy, so the orphan's text is proposed as if the target had none
 *   and the stale text goes to history on accept. A kept
 *   row also carries what choosing the orphan's text instead would make of it;
 * - the pseudo-test language is carried over as it is, never patched;
 * - a cosmetic change carries the text over, a numbers-only change patches the
 *   numbers when that is certain and the result passes the LQA gate, and
 *   anything else goes to the AI pass, or is flagged for review when none can
 *   run.
 */
async function proposeLanguage(
  language: string,
  pair: { orphan: StringEntry; target: StringEntry; change: ChangeInfo; oldNumbers: string[] },
  ctx: ProposalContext,
): Promise<LanguageProposal> {
  const { orphan, target, change } = pair;
  const orphanText = ownText(orphan, language);
  const targetText = ownText(target, language);
  const row = ({
    verdict,
    text,
    reason,
  }: {
    verdict: ProposalVerdict;
    text: string;
    reason?: ProposalReason;
  }): LanguageProposal => ({
    language,
    orphanText,
    targetText,
    proposedText: text,
    verdict,
    ...(reason === undefined ? {} : { reason }),
  });
  const kept = (alternative: Resolved): LanguageProposal => ({
    ...row({ verdict: 'kept', text: targetText }),
    alternative,
  });

  if (!orphanText) return row({ verdict: 'kept', text: targetText });
  const targetHasOwnText = targetText !== '' && targetText !== orphanText;
  if (language === PSEUDO_LANGUAGE_CODE) {
    return targetHasOwnText
      ? kept({ verdict: 'carried', text: orphanText })
      : row({ verdict: 'carried', text: orphanText });
  }
  const outcome = changeOutcome(
    change,
    pair.oldNumbers,
    orphanText,
    ctx.project.sourceLanguage,
    language,
  );
  // A stale target text is an outdated copy: the orphan's text, often edited
  // in the app since, is what gets patched, drafted or sent to the AI pass.
  if (!targetHasOwnText || targetIsStale(change, targetText, ctx, language)) {
    return row(await resolveOutcome(outcome, orphanText, language, pair, ctx));
  }
  if (outcome.verdict === 'patched' && outcome.text === targetText) {
    return row({ verdict: 'already-updated', text: targetText });
  }
  return kept(await resolveOutcome(outcome, orphanText, language, pair, ctx));
}

async function proposeTranslations(
  orphan: StringEntry,
  target: StringEntry,
  change: ChangeInfo,
  ctx: ProposalContext,
): Promise<LanguageProposal[]> {
  // The patch matches changes by their place in the old source's number list.
  const pair = { orphan, target, change, oldNumbers: slotNumbers(orphan.sourceText).numbers };
  const proposals: LanguageProposal[] = [];
  for (const language of languagesWithText(orphan, target, ctx.project)) {
    const proposal = await proposeLanguage(language, pair, ctx);
    // Any row may carry a draft: the person can ask for one whatever the verdict.
    const aiDraft = draftFor(orphan, target, language, ctx);
    proposals.push(aiDraft ? { ...proposal, aiDraft } : proposal);
  }
  return proposals;
}

function reviewTarget(
  orphan: StringEntry,
  target: StringEntry,
  similarity?: number,
): OrphanReviewTarget {
  return {
    id: target.id,
    sourceText: target.sourceText,
    ...(target.textKey == null ? {} : { textKey: target.textKey }),
    ...(similarity === undefined ? {} : { similarity }),
    ...(takesAiPass(orphan, target) ? {} : { noAiPass: true as const }),
  };
}

function groupOf(changeClass: OrphanChangeClass): OrphanReviewGroup {
  return changeClass === 'text' ? 'text-changed' : 'numbers-only';
}

/**
 * The review of every orphan, in queue order, each with its pairing, change
 * class and per-language proposals. An orphan is an entry stamped
 * `orphanedAt`: every import stamps the rows it orphans, in either mode, and
 * every other entry is live and can be a target.
 */
export async function buildOrphanReview(
  projectId: string,
  opts: OrphanReviewOptions,
): Promise<OrphanReviewResponse> {
  const store = getStringStore();
  const project = await getProjectStore().loadProject(projectId);
  const entries = await store.load(projectId);
  const isOrphan = (entry: StringEntry): boolean => entry.orphanedAt != null;
  // The drafts reach the client on each proposal, not on the orphan.
  const orphans = inQueueOrder(
    entries.filter(isOrphan).map(({ orphanAiDrafts: _drafts, ...entry }) => ({
      ...entry,
      translationCount: countTranslations(entry),
    })),
  );
  const draftsById = new Map(
    entries.filter(isOrphan).map((entry) => [entry.id, entry.orphanAiDrafts]),
  );
  const live = entries.filter((entry) => !isOrphan(entry));
  const pairings = await pairOrphans({
    projectId,
    store,
    orphans,
    live,
    sourceLanguage: project.sourceLanguage,
  });

  const counts: OrphanReviewCounts = {
    total: orphans.length,
    numbersOnly: 0,
    textChanged: 0,
    noMatch: 0,
    notPaired: 0,
    patchable: 0,
    aiPass: 0,
  };
  const ctx: ProposalContext = {
    projectId,
    project,
    aiAvailable: opts.aiAvailable,
    endedRuns: opts.summaryOnly
      ? new Map()
      : await endedDraftRuns(projectId, entries.filter(isOrphan), opts.draftRunStatus),
  };
  const pairs: OrphanReviewPair[] = [];
  let proposed = 0;
  for (const orphan of orphans) {
    const { matchReason, target, similarity } = pairings.get(orphan.id) ?? NOT_EVALUATED;
    if (!target) {
      const group = matchReason === 'none' ? 'no-match' : 'not-paired';
      counts[COUNT_OF_GROUP[group]] += 1;
      if (!opts.summaryOnly) pairs.push({ orphan, group, matchReason, proposals: [] });
      continue;
    }
    const change = classifyChange(orphan.sourceText, target.sourceText);
    const group = groupOf(change.changeClass);
    counts[COUNT_OF_GROUP[group]] += 1;
    if (opts.summaryOnly) continue;
    const drafts = draftsById.get(orphan.id);
    const proposals = await proposeTranslations(
      drafts ? { ...orphan, orphanAiDrafts: drafts } : orphan,
      target,
      change,
      ctx,
    );
    proposed += 1;
    if (proposed % PAIRS_PER_YIELD === 0) await yieldToEventLoop();
    counts.patchable += proposals.filter((p) => p.verdict === 'patched').length;
    counts.aiPass += proposals.filter((p) => p.verdict === 'ai').length;
    pairs.push({
      orphan,
      group,
      matchReason,
      target: reviewTarget(orphan, target, similarity),
      changeClass: change.changeClass,
      numberChanges: change.numberChanges,
      proposals,
    });
  }
  return { counts, pairs, aiAvailable: opts.aiAvailable };
}

/**
 * The proposal for an orphan and a target the person picked: the change class,
 * the number changes and every language's proposal, as a review gives them
 * for that pair. Refuses a target that is the orphan itself, belongs to the
 * other collection or is an orphan too; a missing entry is not found.
 */
export async function proposalsForPair(
  projectId: string,
  orphanId: string,
  targetId: string,
  opts: { aiAvailable: boolean; draftRunStatus?: DraftRunStatus },
): Promise<OrphanPairProposal> {
  if (orphanId === targetId) {
    throw new ValidationError('orphanId and targetId must differ');
  }
  const store = getStringStore();
  const orphan = await store.getById(projectId, orphanId);
  const target = await store.getById(projectId, targetId);
  if (entryCollection(orphan) !== entryCollection(target)) {
    throw new ValidationError('orphan and target must belong to the same collection');
  }
  if (target.orphanedAt != null) {
    throw new ValidationError('the target is itself an orphan');
  }
  const project = await getProjectStore().loadProject(projectId);
  const change = classifyChange(orphan.sourceText, target.sourceText);
  const proposals = await proposeTranslations(orphan, target, change, {
    projectId,
    project,
    aiAvailable: opts.aiAvailable,
    endedRuns: await endedDraftRuns(projectId, [orphan], opts.draftRunStatus),
  });
  return {
    target: reviewTarget(orphan, target),
    changeClass: change.changeClass,
    numberChanges: change.numberChanges,
    proposals,
  };
}

/**
 * What the review proposes for each language of an orphan on a target, as
 * when no AI pass can run: a language that would go to AI is proposed for
 * review with the text accepting it writes, the plural draft when there is
 * one. An accept checks the texts it is sent against these.
 */
export async function proposalsWithoutAi(
  projectId: string,
  orphan: StringEntry,
  target: StringEntry,
): Promise<LanguageProposal[]> {
  const project = await getProjectStore().loadProject(projectId);
  const change = classifyChange(orphan.sourceText, target.sourceText);
  return proposeTranslations(orphan, target, change, {
    projectId,
    project,
    aiAvailable: false,
    endedRuns: new Map(),
  });
}
