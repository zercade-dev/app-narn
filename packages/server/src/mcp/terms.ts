import {
  projectTargetLanguages,
  termMatchesText,
  type GlossaryTerm,
  type Project,
  type StringEntry,
} from '@zercade-dev/narn-shared';
import { glossaryEntryKey } from '../modules/M9/engine-helpers.js';
import { createGlossaryTermsCache } from '../storage/pg-glossary-store.js';
import { getGlossaryStore } from '../storage/registry.js';

export interface TermLookup {
  /** Every term that applies to the entry. */
  all(entry: StringEntry, language: string): Promise<GlossaryTerm[]>;
  /** Only those from the project's own glossaries, without the official ones. */
  own(entry: StringEntry, language: string): Promise<GlossaryTerm[]>;
  /** The ids of all terms in the project's own glossaries. */
  ownIds(): Promise<ReadonlySet<string>>;
}

/**
 * Glossary terms for the entries of one call, read once per language and set of
 * glossaries. Make a new lookup for every call, or it misses later edits.
 */
export function termLookup(project: Project): TermLookup {
  const store = getGlossaryStore();
  const cache = createGlossaryTermsCache();
  const targets = projectTargetLanguages(project);
  const known = new Map<string, Promise<GlossaryTerm[]>>();
  let ownGlossaries: Promise<Set<string>> | undefined;
  const findOwnGlossaries = () =>
    (ownGlossaries ??= store
      .listGlossaries(project.id)
      .then((all) => new Set(all.filter((one) => !one.readOnly).map((one) => one.id))));

  const once = (key: string, find: () => Promise<GlossaryTerm[]>) => {
    let terms = known.get(key);
    if (!terms) {
      terms = find();
      known.set(key, terms);
    }
    return terms;
  };
  const idsOf = (entry: StringEntry) =>
    entry.assignedGlossaryIds ?? project.forcedGlossaryIds ?? [];

  return {
    all: (entry, language) =>
      once(`all\0${glossaryEntryKey(language, entry)}`, () =>
        store.getTermsForLanguage(project.id, language, idsOf(entry), targets, cache),
      ),
    own: (entry, language) =>
      once(`own\0${glossaryEntryKey(language, entry)}`, async () => {
        const own = await findOwnGlossaries();
        const ids = idsOf(entry).filter((id) => own.has(id));
        return store.getTermsForLanguage(project.id, language, ids, targets, cache);
      }),
    ownIds: async () => {
      const ids = [...(await findOwnGlossaries())];
      const own = await Promise.all(ids.map((id) => store.getGlossary(project.id, id)));
      return new Set(own.flatMap(({ terms }) => terms.map((term) => term.id)));
    },
  };
}

/**
 * The terms that occur in a text. Building a pattern for every term is slow, so
 * only those whose letters are there at all get one.
 */
export function termsIn(text: string, terms: readonly GlossaryTerm[]): GlossaryTerm[] {
  const lower = text.toLowerCase();
  return terms.filter(
    ({ source }) => lower.includes(source.toLowerCase()) && termMatchesText(source, text),
  );
}
