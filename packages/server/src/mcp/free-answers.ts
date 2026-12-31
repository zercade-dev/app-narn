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

/** How many texts one save fills in. More would keep the agent waiting. */
export const MAX_FILLED = 2_000;
/** All lists together take 30 MB at most. */
const MAX_LISTS = 100;

/** By agent and project. Whatever is lost or left out here is found again by the next `get_work`. */
const waiting = new Map<string, FreeGaps>();
const waitingKey = (agentId: string, projectId: string) => `${agentId}:${projectId}`;

/**
 * Keeps gaps found while an agent asks for work, as many as its next save fills.
 * Subagents count as the same agent, so earlier ones stay. Filling a gap twice
 * does no harm.
 */
export function keepForNextSave(agentId: string, projectId: string, gaps: FreeGaps): void {
  const key = waitingKey(agentId, projectId);
  const all = new Map(waiting.get(key));
  let count = [...all.values()].reduce((sum, languages) => sum + languages.length, 0);
  for (const [id, languages] of gaps) {
    if (count >= MAX_FILLED) break;
    const before = all.get(id) ?? [];
    const together = [...new Set([...before, ...languages])];
    all.set(id, together);
    count += together.length - before.length;
  }
  if (count === 0) return;
  waiting.delete(key);
  waiting.set(key, all);
  if (waiting.size > MAX_LISTS) waiting.delete(waiting.keys().next().value!);
}

/** The gaps kept for this agent and project. They are handed out once. */
export function takeKept(agentId: string, projectId: string): FreeGaps {
  const key = waitingKey(agentId, projectId);
  const gaps = waiting.get(key);
  waiting.delete(key);
  return gaps ?? new Map();
}
