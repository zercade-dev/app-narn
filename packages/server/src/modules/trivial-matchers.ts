import type { GlossaryTerm, StringEntry } from '@zercade-dev/narn-shared';

export interface TrivialMatcher {
  id: string;
  /** Returns translated text if this matcher handles the source, or null to pass through. */
  match(sourceText: string, sourceLang: string, targetLang: string): string | null;
}

/** Matches empty or whitespace-only strings → returns ''. */
export const emptyMatcher: TrivialMatcher = {
  id: 'trivial-empty',
  match(src) {
    return src.trim() === '' ? '' : null;
  },
};

/**
 * Matches pure numeric/punctuation-only strings (digits, spaces, decimal point,
 * comma, percent, plus, minus) → returns source unchanged.
 * Conservative: single-digit strings, "42", "3.14", "100%", "+5", "-12".
 * Requires at least one digit, so lone-punctuation strings ("...", "--", ":")
 * are NOT treated as untranslatable and still reach a translation module.
 */
export const pureNumericMatcher: TrivialMatcher = {
  id: 'trivial-numeric',
  match(src) {
    const trimmed = src.trim();
    return /\d/.test(trimmed) && /^[\d\s.,:%+-]+$/.test(trimmed) ? src : null;
  },
};

/**
 * Matches absolute HTTP/HTTPS URLs → returns source unchanged.
 * Only matches bare URLs (no surrounding text).
 */
export const urlMatcher: TrivialMatcher = {
  id: 'trivial-url',
  match(src) {
    return /^https?:\/\/\S+$/i.test(src.trim()) ? src : null;
  },
};

/** Matches bare hex color literals (#rgb/#rgba/#rrggbb/#rrggbbaa) → returns source unchanged. */
export const hexColorMatcher: TrivialMatcher = {
  id: 'trivial-hex-color',
  match(src) {
    return /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(src.trim()) ? src : null;
  },
};

/**
 * Matches strings that are ONLY markup: a single left-to-right scan tracks
 * separate nesting depths for <tags> and {placeholders} (a stray closer never
 * takes a depth below zero) and rejects the moment a Unicode letter appears
 * while both depths are zero — pure color wrappers, separators, and
 * placeholder plumbing that a model can only echo back or corrupt. A run that
 * ends with either depth still open is unbalanced and also passes through.
 * Decided without ever materializing a stripped copy of the string.
 */
export const markupOnlyMatcher: TrivialMatcher = {
  id: 'trivial-markup-only',
  match(src) {
    const trimmed = src.trim();
    if (trimmed === '' || !/[<{]/.test(trimmed)) return null;
    let angleDepth = 0;
    let braceDepth = 0;
    for (const ch of trimmed) {
      if (ch === '<') angleDepth++;
      else if (ch === '>') angleDepth = Math.max(0, angleDepth - 1);
      else if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
      else if (angleDepth === 0 && braceDepth === 0 && /\p{L}/u.test(ch)) return null;
    }
    return angleDepth === 0 && braceDepth === 0 ? src : null;
  },
};

/** The default built-in matchers applied before module dispatch. */
export const builtInMatchers: TrivialMatcher[] = [
  emptyMatcher,
  pureNumericMatcher,
  urlMatcher,
  hexColorMatcher,
  markupOnlyMatcher,
];

/**
 * Runs the built-in matchers against sourceText.
 * Returns [matcherId, translatedText] when matched, or null when no match.
 */
export function runTrivialMatchers(
  sourceText: string,
  sourceLang: string,
  targetLang: string,
  matchers: TrivialMatcher[] = builtInMatchers,
): [string, string] | null {
  for (const matcher of matchers) {
    const result = matcher.match(sourceText, sourceLang, targetLang);
    if (result !== null) return [matcher.id, result];
  }
  return null;
}

/** The terms of a list by their source in lower case. A run asks the same list for every text. */
const termIndexes = new WeakMap<readonly GlossaryTerm[], Map<string, GlossaryTerm[]>>();

function termsSpelled(text: string, terms: readonly GlossaryTerm[]): GlossaryTerm[] {
  let index = termIndexes.get(terms);
  if (!index) {
    index = new Map();
    for (const term of terms) {
      const key = term.source.trim().toLowerCase();
      const alike = index.get(key);
      if (alike) alike.push(term);
      else index.set(key, [term]);
    }
    termIndexes.set(terms, index);
  }
  return index.get(text.toLowerCase()) ?? [];
}

/**
 * A source that is exactly one glossary term gets the glossary's translation.
 * A constant term counts only in its exact spelling; others ignore case.
 * `terms` must not change afterwards.
 */
export function matchGlossaryTerm(
  sourceText: string,
  terms: readonly GlossaryTerm[],
  targetLang: string,
): [string, string] | null {
  const trimmed = sourceText.trim();
  const term = termsSpelled(trimmed, terms).find((t) => !t.constant || t.source.trim() === trimmed);
  const translation = term?.translations[targetLang];
  return translation ? ['trivial-glossary-exact', translation] : null;
}

/**
 * Whether a run should (re-)translate this (entry, language) pair. A pair
 * with produced text is done; a pair whose source is EMPTY and whose record
 * was produced by the trivial-empty matcher is also done — without this,
 * every empty-source row re-enters every run's totals forever (its text is
 * '' — falsy — so a truthiness check re-selects it each time), inflating
 * "missing" counts with rows that cost nothing and change nothing.
 */
export function needsTranslation(
  entry: StringEntry,
  targetLanguage: string,
  reTranslate: boolean,
): boolean {
  if (reTranslate) return true;
  const record = entry.translations[targetLanguage];
  if (!record) return true;
  if (record.text) return false;
  return !(entry.sourceText.trim() === '' && record.moduleId === emptyMatcher.id);
}
