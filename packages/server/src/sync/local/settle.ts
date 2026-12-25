import type {
  LQAResult,
  RefusalReason,
  StringEntry,
  TextAuthor,
  TranslationRecord,
} from '@zercade-dev/narn-shared';
import type { CopyText, SetAside } from '../../storage/types.js';
import { isSameText, valueOf, type SentText } from '../protocol.js';

/** What {@link settle} has to know about one text of a copy. */
export interface TextState {
  /** What is noted about it, if the copy differs from the web version. */
  noted: CopyText | undefined;
  mine: TranslationRecord | undefined;
  theirs: TranslationRecord | undefined;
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
const hasSameWords = (a: TranslationRecord | undefined, b: TranslationRecord | undefined) =>
  !!a?.text && a.text === b?.text;

/**
 * Decides which version of a text a copy has from now on, and what stays noted about it.
 * Never throws a text of this side away: it has reached the web version, it is still going
 * to be sent, or it is set aside.
 */
export function settle(state: TextState): Settled {
  const { noted } = state;
  if (!noted) return { keep: 'theirs' };
  if (!noted.setAside) return settleUnsent(state, noted);
  const setAside = settleSetAside(state, noted.setAside);
  if (!noted.isUnsent) {
    return { keep: 'theirs', ...(setAside && { note: { ...noted, setAside } }) };
  }
  // The text of the web version got another status or flag here meanwhile.
  const { keep, note } = settleUnsent(state, noted);
  if (!setAside) return { keep, ...(note && { note }) };
  // If that can't be sent, the text that was set aside before is still the one that matters.
  if (note?.isUnsent) return { keep, note: { ...note, setAside } };
  const rest = { ...noted, base: null, isUnsent: false, sent: [], setAside };
  return { keep: note ? 'theirs' : keep, note: rest };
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

function settleUnsent(state: TextState, before: CopyText): Settled {
  const { mine, theirs, check, sent, refusal, author } = state;
  // What was sent has an answer now.
  const noted: CopyText = { ...before, setAside: null, sent: sent ? [] : before.sent };
  if (isSameText(mine, theirs)) return { keep: 'mine' };
  // An answer got lost, but the text had arrived. So it was replaced here, not there.
  if (before.sent.includes(valueOf(theirs)) && !(sent && isSameText(mine, sent) && !refusal)) {
    return { keep: 'mine', note: { ...noted, base: theirs ?? null, sent: [] } };
  }
  if (sent && !refusal) {
    // Somebody changed it there after it had arrived.
    if (isSameText(mine, sent)) return { keep: 'theirs' };
    // It was changed here after it had been sent.
    if (isSameText(theirs, sent)) {
      return { keep: 'mine', note: { ...noted, base: theirs ?? null } };
    }
  }
  const canStillGo = refusal === undefined || refusal === 'changed';
  if (canStillGo && isSameText(theirs, noted.base)) return { keep: 'mine', note: noted };
  const reason = refusal ?? 'changed';
  if (reason === 'changed' && hasSameWords(mine, theirs)) {
    // Nothing to choose between. The web version counts, but an approval still goes there.
    if (mine!.status !== 'reviewed') return { keep: 'theirs' };
    return { keep: 'mine', note: { ...noted, base: theirs! } };
  }
  const setAside = { ...putAside(mine, check), reason, ...(author && { author }) };
  return { keep: 'theirs', note: { ...noted, base: null, isUnsent: false, sent: [], setAside } };
}

/** What stays noted about a text once the web version has deleted its string. */
export function settleGone(noted: CopyText, entry: StringEntry): CopyText | undefined {
  const { language, base } = noted;
  const mine = entry.translations[language];
  if (!noted.setAside && isSameText(mine, base)) return undefined;
  const { record, check } = noted.setAside ?? putAside(mine, entry.lqaResults[language]);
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
