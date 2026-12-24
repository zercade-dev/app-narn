import type { GlossaryTerm, StringEntry } from '@zercade-dev/narn-shared';
import { maskText, restoreFinal } from '../modules/M17-translation-masker.js';
import { matchGlossaryTerm, runTrivialMatchers } from '../modules/trivial-matchers.js';
import { maskOptions, namesIn } from './check-text.js';

/** At least everything that masking takes out. */
const ANY_MARKUP = /<[^<>]*>|\{[^{}]*\}|\\.|%[\w$.]+/g;

export interface FreeAnswer {
  text: string;
  /** What found the answer, stored as the origin of the text. */
  moduleId: string;
}

/**
 * The translation of a text that needs no translator: numbers, links, pure
 * markup, protected names and texts that are exactly one glossary term. The
 * built-in engine answers these the same way.
 */
export function freeAnswer(
  entry: StringEntry,
  language: string,
  sourceLanguage: string,
  terms: readonly GlossaryTerm[],
): FreeAnswer | undefined {
  const { sourceText } = entry;
  const hit =
    runTrivialMatchers(sourceText, sourceLanguage, language) ??
    matchGlossaryTerm(sourceText, terms, language);
  if (hit) return { moduleId: hit[0], text: hit[1] };

  const found = namesIn(sourceText, terms);
  // Nearly every text ends here. Masking them all would take seconds in a big project.
  let rest = sourceText.replace(ANY_MARKUP, ' ');
  for (const name of found.flatMap(({ spellings }) => spellings)) rest = rest.replaceAll(name, ' ');
  if (/\p{L}/u.test(rest)) return undefined;

  const names = found.map(({ term }) => term);
  const { masked, plan, trivial } = maskText(sourceText, names, maskOptions(entry));
  if (!trivial) return undefined;
  const byId = new Map(names.map((term) => [term.id, term]));
  return {
    moduleId: 'glossary-constant',
    text: restoreFinal(sourceText, masked, plan, byId, language),
  };
}

/** The open languages of strings whose text needs no translator, by string id. */
export type FreeGaps = ReadonlyMap<string, readonly string[]>;

const MAX_WAITING = 500;
/** By key and project. Lost on a restart, then the next `get_work` finds them again. */
const waiting = new Map<string, FreeGaps>();
const waitingKey = (keyId: string, projectId: string) => `${keyId}:${projectId}`;

/**
 * Keeps the gaps found while an agent asks for work, for its next save to fill.
 * Several agents may share a key, so earlier ones stay. Filling a gap twice
 * does no harm.
 */
export function keepForNextSave(keyId: string, projectId: string, gaps: FreeGaps): void {
  if (gaps.size === 0) return;
  const key = waitingKey(keyId, projectId);
  const all = new Map(waiting.get(key));
  for (const [id, languages] of gaps) {
    all.set(id, [...new Set([...(all.get(id) ?? []), ...languages])]);
  }
  waiting.delete(key);
  waiting.set(key, all);
  if (waiting.size > MAX_WAITING) waiting.delete(waiting.keys().next().value!);
}

/** The gaps kept for this key and project. They are handed out once. */
export function takeKept(keyId: string, projectId: string): FreeGaps {
  const key = waitingKey(keyId, projectId);
  const gaps = waiting.get(key);
  waiting.delete(key);
  return gaps ?? new Map();
}
