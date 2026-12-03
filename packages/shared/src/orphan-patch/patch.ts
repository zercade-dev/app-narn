import type { NumberChange, PatchFailureReason } from '../types/orphan.js';
import {
  canonicalDecimal,
  findLocalizedNumberTokens,
  toPlainDecimal,
  type NumberToken,
} from './numbers.js';
import {
  exactDecimal,
  pluralCategory,
  rewriteSpelling,
  spellingStyles,
  type SpellingStyle,
} from './spellings.js';

export interface PatchInput {
  oldSourceNumbers: string[];
  numberChanges: NumberChange[];
  oldTranslation: string;
  sourceLanguage: string;
  targetLanguage: string;
}

/**
 * A patch, or why the language needs the AI pass instead. A plural crossing
 * whose numbers were all placed with certainty carries the swapped text as a
 * `draft`: the numbers are right, the words around them may not agree.
 */
export type PatchOutcome =
  | { verdict: 'patched'; text: string }
  | { verdict: 'ai'; reason: PatchFailureReason; draft?: string };

/** Every occurrence of one changed number in the old source, and the single new text they all become. */
interface ChangedNumber {
  /** The number's old texts as the source wrote them; "2" and "2.0" are one number. */
  froms: string[];
  to: string;
  occurrences: number;
  matches: NumberToken[];
}

const ai = (reason: PatchFailureReason): PatchOutcome => ({ verdict: 'ai', reason });

/** Occurrences are one number when their values are equal; a token with no value equals only its own text. */
function valueKey(token: string, language: string): string {
  const decimal = toPlainDecimal(token, language);
  return decimal === undefined ? `text:${token}` : `value:${canonicalDecimal(decimal)}`;
}

/**
 * Swaps the changed numbers of a numbers-only source change into one language's
 * existing translation, or says why that language needs the AI pass instead.
 * A patch is proposed only when every changed number can be placed with
 * certainty: any doubt about which number is which sends the language to AI.
 * A number that only moves to another plural form is still placed, and the
 * result comes back as the AI verdict's draft.
 */
export function proposePatch(input: PatchInput): PatchOutcome {
  const { oldSourceNumbers, numberChanges, oldTranslation, sourceLanguage, targetLanguage } = input;

  const changeAt = new Map<number, string>();
  for (const { index, from, to } of numberChanges) {
    // A change that does not name an old source number cannot be placed.
    if (oldSourceNumbers[index] !== from || changeAt.has(index)) return ai('ambiguous');
    changeAt.set(index, to);
  }

  // Occurrences are grouped by value, so a translation's "2" may be the source's "2" or its "2.0".
  // If one occurrence of a number changes, every occurrence must change to the same new text.
  const byValue = new Map<string, Array<{ from: string; to: string }>>();
  for (const [index, from] of oldSourceNumbers.entries()) {
    const key = valueKey(from, sourceLanguage);
    const occurrences = byValue.get(key) ?? [];
    occurrences.push({ from, to: changeAt.get(index) ?? from });
    byValue.set(key, occurrences);
  }
  const changed: ChangedNumber[] = [];
  const unchanged: string[][] = [];
  for (const occurrences of byValue.values()) {
    const froms = [...new Set(occurrences.map((o) => o.from))];
    const moved = occurrences.filter((o) => o.to !== o.from);
    if (moved.length === 0) {
      unchanged.push(froms);
      continue;
    }
    const [first] = moved;
    if (first === undefined || moved.length !== occurrences.length) return ai('ambiguous');
    if (moved.some((o) => o.to !== first.to)) return ai('ambiguous');
    changed.push({ froms, to: first.to, occurrences: occurrences.length, matches: [] });
  }

  let crossesPlural = false;
  for (const g of changed) {
    for (const from of g.froms) {
      // A number with no exact value has no known plural form and is never rewritten.
      if (
        exactDecimal(from, sourceLanguage) === undefined ||
        exactDecimal(g.to, sourceLanguage) === undefined
      ) {
        return ai('unknown-number');
      }
      if (
        pluralCategory(from, sourceLanguage, targetLanguage) !==
        pluralCategory(g.to, sourceLanguage, targetLanguage)
      ) {
        crossesPlural = true;
      }
    }
  }

  const styleCache = new Map<string, SpellingStyle[]>();
  const stylesOf = (from: string): SpellingStyle[] => {
    let styles = styleCache.get(from);
    if (styles === undefined) {
      styles = spellingStyles(from, sourceLanguage, targetLanguage);
      styleCache.set(from, styles);
    }
    return styles;
  };
  const spellsAny = (froms: string[], token: NumberToken): boolean =>
    froms.some((from) => stylesOf(from).some((s) => s.spelling === token.value));

  // Whole tokens only, so 25 is never found inside 125, nor 1 inside 1.000.
  for (const token of findLocalizedNumberTokens(oldTranslation, targetLanguage)) {
    const claimants = changed.filter((g) => spellsAny(g.froms, token));
    const [owner] = claimants;
    if (owner === undefined) continue;
    // A token that could be the occurrence of another source number cannot be placed.
    if (claimants.length > 1 || unchanged.some((froms) => spellsAny(froms, token))) {
      return ai('ambiguous');
    }
    owner.matches.push(token);
  }
  if (changed.some((g) => g.matches.length === 0)) return ai('spelling-not-found');
  if (changed.some((g) => g.matches.length !== g.occurrences)) return ai('count-mismatch');

  // Each match is written in the style that produced its spelling; any doubt about that is ambiguity.
  const edits: Array<{ token: NumberToken; text: string }> = [];
  for (const g of changed) {
    const styles = g.froms.flatMap(stylesOf);
    for (const token of g.matches) {
      const text = rewriteSpelling(styles, token.value, g.to, sourceLanguage, targetLanguage);
      if (text === undefined) return ai('ambiguous');
      edits.push({ token, text });
    }
  }
  // Every match was found on the original text; editing right to left keeps earlier offsets valid.
  edits.sort((a, b) => b.token.start - a.token.start);
  let text = oldTranslation;
  for (const edit of edits) {
    text = text.slice(0, edit.token.start) + edit.text + text.slice(edit.token.end);
  }
  if (crossesPlural) return { verdict: 'ai', reason: 'plural-crossing', draft: text };
  return { verdict: 'patched', text };
}
