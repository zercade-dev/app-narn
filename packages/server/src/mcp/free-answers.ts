import { entryCollection, type GlossaryTerm, type StringEntry } from '@zercade-dev/narn-shared';
import { maskText, restoreFinal } from '../modules/M17-translation-masker.js';
import { matchGlossaryTerm, runTrivialMatchers } from '../modules/trivial-matchers.js';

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

  const names = terms.filter((term) => term.constant);
  const { masked, plan, trivial } = maskText(sourceText, names, {
    runtimePlaceholders: entryCollection(entry) === 'client',
  });
  if (!trivial) return undefined;
  const byId = new Map(names.map((term) => [term.id, term]));
  return {
    moduleId: 'glossary-constant',
    text: restoreFinal(sourceText, masked, plan, byId, language),
  };
}
