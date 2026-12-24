import type {
  LQAResult,
  RefusalReason,
  StringEntry,
  TextAuthor,
  TranslationRecord,
} from '@zercade-dev/narn-shared';
import { isByPerson } from '../../mcp/string-columns.js';
import type { CopyText, SetAside } from '../../storage/types.js';
import { isSameText, isValueOfWords, valueBefore, valueOf, type SentText } from '../protocol.js';

/** What {@link settle} has to know about one text of a copy. */
export interface TextState {
  /** What is noted about it, if the copy differs from the web version. */
  noted: CopyText | undefined;
  mine: TranslationRecord | undefined;
  theirs: CopyText['base'] | undefined;
  /** What the checks found in `mine`. */
  check?: LQAResult;
  /** What was sent with this exchange, and why it wasn't taken. */
  sent?: SentText;
  refusal?: RefusalReason;
  /** The string as it came with the answer, and who changed this text in it, if that is known. */
  entry?: StringEntry;
  author?: TextAuthor;
}

/** Whether both have the same words, whatever else is known about them. */
export const hasSameWords = (
  a: { text: string } | null | undefined,
  b: { text: string } | null | undefined,
): boolean => !!a?.text && a.text === b?.text;

/**
 * Decides which version of a text a copy has from now on, and what stays noted about it.
 * Never throws a text of this side away: it has reached the web version, it is still going
 * to be sent, or it is set aside. Only one can be set aside, see {@link moreImportant}.
 */
export function settle(state: TextState): Settled {
  const { noted } = state;
  if (!noted) return { keep: 'theirs' };
  if (!noted.setAside) return settleUnsent(state, noted);
  const setAside = settleSetAside(state, noted.setAside);
  if (!noted.isUnsent) {
    return { keep: 'theirs', ...(setAside && { note: { ...noted, setAside } }) };
  }
  // The text of the web version was changed or marked here meanwhile.
  const { keep, note } = settleUnsent(state, noted);
  if (!setAside) return { keep, ...(note && { note }) };
  if (note?.isUnsent) return { keep, note: { ...note, setAside } };
  const waiting = note?.setAside ? moreImportant(setAside, note.setAside, noted) : setAside;
  const rest = { ...noted, base: null, isUnsent: false, sent: [] };
  return { keep, note: { ...rest, setAside: waiting } };
}

/**
 * Which one waits for a decision when the web version took neither the text that was set aside
 * before nor the one that is here now. The older one, because typing would have settled it. So
 * the later one is from a run, or it is back because a run was undone. Only if a person has
 * approved it and the older one is just the work of a machine, it is the other way round.
 */
function moreImportant<T extends Pick<SetAside, 'record'>>(
  older: T,
  later: T,
  { base }: CopyText,
): T {
  const { status, approvedIn } = later.record;
  const isApproved = status === 'reviewed' && approvedIn === undefined;
  const isNew = isApproved && !hasSameWords(later.record, base);
  return isNew && !isByPerson(older.record) ? later : older;
}

interface Settled {
  keep: 'mine' | 'theirs';
  note?: CopyText;
}

/** What stays set aside, if there still is something to choose. */
function settleSetAside(
  { theirs, entry, author }: TextState,
  { author: knownAuthor, ...rest }: SetAside,
): SetAside | undefined {
  // Its string can come back, for example with the next import.
  const isBack = rest.reason === 'gone' && entry && entry.orphanedAt == null;
  const setAside: SetAside = isBack ? { ...rest, reason: 'changed' } : rest;
  const { record, reason } = setAside;
  const isOpen = reason !== 'changed' || record.status === 'reviewed';
  if (isSameText(record, theirs) || (!isOpen && hasSameWords(record, theirs))) return undefined;
  // The web version may have a text by now of which nobody knows who wrote it.
  const by = entry ? author : knownAuthor;
  return { ...setAside, ...(by && { author: by }) };
}

/**
 * The text of the web version, as the one that the text here is based on from now on. If it
 * came from a run here, that is noted, too. Whoever hadn't seen its words still hasn't, if
 * they have only got another status.
 */
function nextBase({ mine, theirs }: TextState, { base }: CopyText): CopyText['base'] {
  if (!theirs) return null;
  if (hasSameWords(mine, theirs)) return { ...theirs, ...(mine!.runId && { runId: mine!.runId }) };
  const isUnseen = base?.status === 'unseen' && hasSameWords(base, theirs);
  return isUnseen ? { ...theirs, status: 'unseen' } : theirs;
}

/** Whether the words of the web version were sent from here without an answer. */
const haveWordsArrived = ({ theirs, author }: TextState, { sent }: CopyText): boolean =>
  !!theirs && author?.yourWords === true && sent.some((one) => isValueOfWords(one, theirs.text));

/** Whether it has a text just as it was sent, and nobody else has approved or marked it since. */
function hasArrived(state: TextState, noted: CopyText): boolean {
  const { theirs, author } = state;
  if (!theirs?.text) return noted.sent.includes('');
  const value = valueOf(theirs);
  const isAsSent = (one: string) => one === value || valueBefore(one) === value;
  // A mark can be on the words of somebody else, which were there before.
  const isFromHere = hasSameWords(theirs, noted.base) || haveWordsArrived(state, noted);
  return author?.you === true && isFromHere && noted.sent.some(isAsSent);
}

/**
 * Whether somebody has only marked the text from `before`, which says nothing about another
 * one that takes its place. One that they have approved or typed again is another matter.
 */
const isOnlyMarked = (text: TextState['theirs'], before: CopyText['base']): boolean =>
  hasSameWords(text, before) &&
  text!.status !== 'reviewed' &&
  (text!.moduleId !== 'manual' || before!.moduleId === 'manual');

/** Whether that is all that happened in the web version to the text which ours replaces. */
function isOnlyMarkedThere(state: TextState, noted: CopyText): boolean {
  const { mine, theirs } = state;
  if (hasSameWords(mine, theirs)) return false;
  if (haveWordsArrived(state, noted)) return theirs!.status !== 'reviewed';
  return noted.base?.status !== 'unseen' && isOnlyMarked(theirs, noted.base);
}

function settleUnsent(state: TextState, before: CopyText): Settled {
  const { mine, theirs, check, sent, refusal, author } = state;
  // What was sent has an answer now.
  const noted: CopyText = { ...before, setAside: null, sent: sent ? [] : before.sent };
  if (isSameText(mine, theirs)) return { keep: 'mine' };
  const goOn = { ...noted, base: nextBase(state, noted) };
  if (sent && !refusal) {
    // Somebody changed it there after it had arrived.
    if (isSameText(mine, sent)) return { keep: 'theirs' };
    // It was changed here after it had been sent.
    if (isSameText(theirs, sent)) return { keep: 'mine', note: goOn };
  }
  const reason = refusal ?? 'changed';
  if (reason === 'changed') {
    if (isSameText(theirs, noted.base)) return { keep: 'mine', note: noted };
    if (hasArrived(state, before) || isOnlyMarkedThere(state, before)) {
      return { keep: 'mine', note: { ...goOn, sent: [] } };
    }
  }
  // It was changed back here before it got there, or only marked. So nothing of it can get lost.
  const isStillTheirs =
    isSameText(mine, noted.base) || (reason === 'changed' && isOnlyMarked(mine, noted.base));
  if (isStillTheirs && !haveWordsArrived(state, before)) return { keep: 'theirs' };
  if (reason === 'changed' && hasSameWords(mine, theirs)) {
    // Nothing to choose between. The web version counts, but an approval still goes there.
    return mine!.status === 'reviewed' ? { keep: 'mine', note: goOn } : { keep: 'theirs' };
  }
  const setAside = { ...putAside(mine, check), reason, ...(author && { author }) };
  return { keep: 'theirs', note: { ...noted, base: null, isUnsent: false, sent: [], setAside } };
}

/** What stays noted about a text once the web version has deleted its string. */
export function settleGone(noted: CopyText, entry: StringEntry): CopyText | undefined {
  const { language, base, isUnsent } = noted;
  const mine = entry.translations[language];
  const isStillTheirs = isSameText(mine, base) || isOnlyMarked(mine, base);
  if (!noted.setAside && isStillTheirs) return undefined;
  const ours: Pick<SetAside, 'record' | 'check'> = putAside(mine, entry.lqaResults[language]);
  const older = noted.setAside ?? ours;
  const { record, check } = isUnsent ? moreImportant(older, ours, noted) : older;
  if (!record.text) return undefined;
  const setAside = { record, ...(check && { check }), reason: 'gone' as const };
  const rest = { ...noted, base: null, isUnsent: false, sent: [] };
  return { ...rest, setAside: { ...setAside, source: entry.sourceText } };
}

function putAside(mine: TranslationRecord | undefined, check: LQAResult | undefined) {
  const empty: TranslationRecord = {
    text: '',
    status: 'pending',
    moduleId: 'manual',
    timestamp: Date.now(),
  };
  const { previousVersions: _, ...record } = mine ?? empty;
  return { record, ...(check && { check }) };
}
