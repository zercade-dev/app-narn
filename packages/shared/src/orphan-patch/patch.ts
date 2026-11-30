import type { NumberChange, PatchFailureReason } from '../types/orphan.js';
import { findLocalizedNumberTokens, type NumberToken } from './numbers.js';
import {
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

export type PatchOutcome =
  { verdict: 'patched'; text: string } | { verdict: 'ai'; reason: PatchFailureReason };

/** Every occurrence of one old source value, and the single new value they all become. */
interface ValueGroup {
  from: string;
  to: string;
  occurrences: number;
  matches: NumberToken[];
}

const ai = (reason: PatchFailureReason): PatchOutcome => ({ verdict: 'ai', reason });

/**
 * Swaps the changed numbers of a numbers-only source change into one language's
 * existing translation, or says why that language needs the AI pass instead.
 * A patch is proposed only when every changed number can be placed with
 * certainty: any doubt about which number is which sends the language to AI.
 */
export function proposePatch(input: PatchInput): PatchOutcome {
  const { oldSourceNumbers, numberChanges, oldTranslation, sourceLanguage, targetLanguage } = input;

  const changeAt = new Map<number, string>();
  for (const { index, from, to } of numberChanges) {
    // A change that does not name an old source number cannot be placed.
    if (oldSourceNumbers[index] !== from || changeAt.has(index)) return ai('ambiguous');
    changeAt.set(index, to);
  }

  // All occurrences of a value must become one new value; an unchanged occurrence stays itself.
  const groups = new Map<string, ValueGroup>();
  for (const [index, from] of oldSourceNumbers.entries()) {
    const to = changeAt.get(index) ?? from;
    const group = groups.get(from);
    if (group === undefined) groups.set(from, { from, to, occurrences: 1, matches: [] });
    else if (group.to !== to) return ai('ambiguous');
    else group.occurrences++;
  }
  const changed = [...groups.values()].filter((g) => g.to !== g.from);
  const unchanged = [...groups.values()].filter((g) => g.to === g.from);

  for (const g of changed) {
    const before = pluralCategory(g.from, sourceLanguage, targetLanguage);
    if (before !== pluralCategory(g.to, sourceLanguage, targetLanguage)) {
      return ai('plural-crossing');
    }
  }

  const styleCache = new Map<string, SpellingStyle[]>();
  const stylesOf = (g: ValueGroup): SpellingStyle[] => {
    let styles = styleCache.get(g.from);
    if (styles === undefined) {
      styles = spellingStyles(g.from, sourceLanguage, targetLanguage);
      styleCache.set(g.from, styles);
    }
    return styles;
  };
  const isSpellingOf = (token: NumberToken, g: ValueGroup): boolean =>
    stylesOf(g).some((s) => s.spelling === token.value);

  // Whole tokens only, so 25 is never found inside 125, nor 1 inside 1.000.
  for (const token of findLocalizedNumberTokens(oldTranslation)) {
    const claimants = changed.filter((g) => isSpellingOf(token, g));
    const [owner] = claimants;
    if (owner === undefined) continue;
    // A token that could be the occurrence of another source value cannot be placed.
    if (claimants.length > 1 || unchanged.some((g) => isSpellingOf(token, g))) {
      return ai('ambiguous');
    }
    owner.matches.push(token);
  }
  if (changed.some((g) => g.matches.length === 0)) return ai('spelling-not-found');
  if (changed.some((g) => g.matches.length !== g.occurrences)) return ai('count-mismatch');

  // Each match is written in the style that produced its spelling; styles that would write it differently are a doubt.
  const edits: Array<{ token: NumberToken; text: string }> = [];
  for (const g of changed) {
    for (const token of g.matches) {
      const text = rewriteSpelling(stylesOf(g), token.value, g.to, sourceLanguage);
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
  return { verdict: 'patched', text };
}
