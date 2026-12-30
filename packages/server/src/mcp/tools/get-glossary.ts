import type { GlossarySummary, GlossaryTerm, Project } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { isExcludedFromTranslation } from '../../modules/M9/engine-helpers.js';
import { getGlossaryStore, getStringStore } from '../../storage/registry.js';
import { findGlossary, usableTerms } from '../glossaries.js';
import { shownLanguages } from '../languages.js';
import { columnOf } from '../string-columns.js';
import { table } from '../table.js';
import { findTermIdeas } from '../term-ideas.js';
import { tokensOf } from '../tokens.js';
import { defineProjectTool } from '../tool.js';

/** A page ends before an agent has to read more than this. */
const TOKENS_TO_READ = 8_000;
/** Quotes, commas and the mark of a fixed name, on top of the texts of a term. */
const TOKENS_AROUND = 10;
/** The longest source the app takes for a term. */
const MAX_SOURCE = 20_000;

interface Row {
  /** The glossary the term is from. */
  glossary: GlossarySummary;
  term: GlossaryTerm;
}

const inOrder = new Intl.Collator('en').compare;

async function glossariesInUse(projectId: string): Promise<GlossarySummary[]> {
  const all = await getGlossaryStore().listGlossaries(projectId);
  return all.filter((one) => one.enabled !== false);
}

async function termsOf(project: Project, glossaries: readonly GlossarySummary[]): Promise<Row[]> {
  const all = await Promise.all(
    glossaries.map(async (glossary) => {
      const terms = await usableTerms(project, glossary.id);
      return terms.map((term) => ({ glossary, term }));
    }),
  );
  return all.flat();
}

/** Takes terms until reading them gets too much. A term of two glossaries stays together. */
function fillPage(rows: readonly Row[], languages: readonly string[], limit: number): Row[] {
  let tokens = 0;
  const end = rows.findIndex(({ term }, i) => {
    const texts = [term.source, term.notes, ...languages.map((l) => term.translations[l])];
    tokens += texts.reduce((sum, text) => sum + tokensOf(text ?? ''), TOKENS_AROUND);
    const isFull = i >= limit || tokens > TOKENS_TO_READ;
    return isFull && i > 0 && inOrder(term.source, rows[i - 1]!.term.source) !== 0;
  });
  return end === -1 ? [...rows] : rows.slice(0, end);
}

async function suggestTerms(project: Project) {
  const entries = await getStringStore().loadLanguages(project.id, []);
  const known = await termsOf(project, await glossariesInUse(project.id));
  const { ideas, more } = await findTermIdeas(
    entries.filter((entry) => !isExcludedFromTranslation(entry)),
    project.sourceLanguage,
    known.map(({ term }) => term),
  );
  return {
    ideas: table(
      ideas,
      {
        words: ({ words }) => words,
        strings: ({ strings }) => strings,
        example: ({ example }) => example,
      },
      ['words', 'strings', 'example'],
    ),
    ...(more > 0 && { more_ideas: `${more} more. They come up once these are terms.` }),
  };
}

export const getGlossary = defineProjectTool({
  name: 'get_glossary',
  title: 'Get glossary terms',
  description:
    'Terms of the glossaries that are switched on, or of one glossary, with their translations. With suggest: words that come up in many strings and have no term yet, so you can agree on translations before you start. get_work already includes the terms you need for its strings.',
  permission: 'read',
  effect: 'read',
  heavy: ({ suggest }) => suggest,
  needs: 'read',
  input: {
    glossary: z.string().max(200).optional().describe('Name or id'),
    query: z.string().max(200).optional(),
    languages: z
      .array(z.string())
      .max(20)
      .optional()
      .describe('Translations to show. All of them if the project has 3 or fewer'),
    suggest: z.boolean().default(false),
    limit: z.number().int().min(1).max(300).default(100),
    after: z.string().max(MAX_SOURCE).optional().describe('next from the last answer'),
  },
  async run({ glossary, query = '', languages, suggest, limit, after }, { project, known }) {
    if (suggest) return suggestTerms(project);

    const shown = shownLanguages(project, languages);
    const glossaries =
      glossary === undefined
        ? await glossariesInUse(project.id)
        : [await findGlossary(project.id, glossary)];
    const wanted = query.trim().toLowerCase();
    const found = (await termsOf(project, glossaries))
      .filter(({ term }) =>
        [term.source, term.notes, ...shown.map((language) => term.translations[language])].some(
          (text) => text?.toLowerCase().includes(wanted),
        ),
      )
      .sort((a, b) => inOrder(a.term.source, b.term.source));
    const rest =
      after === undefined ? found : found.filter(({ term }) => inOrder(term.source, after) > 0);
    const page = fillPage(rest, shown, limit);
    const hasSeveral = new Set(found.map((row) => row.glossary.name)).size > 1;
    for (const { term } of page.filter((row) => !row.glossary.readOnly)) {
      known.read(term.id, 'note', term.notes ?? '');
      for (const language of shown) {
        known.read(term.id, language, term.translations[language] ?? '');
      }
    }

    return {
      found: found.length,
      ...(wanted !== '' &&
        shown.length === 0 && {
          note: 'Only terms and notes were searched. Name languages to search translations too.',
        }),
      ...(page.length < rest.length && { next: page.at(-1)!.term.source }),
      ...(page.length > 0 && {
        terms: table(
          page,
          {
            glossary: (row) => (hasSeveral ? row.glossary.name : ''),
            term: ({ term }) => term.source,
            ...Object.fromEntries(
              shown.map((language) => [
                columnOf(language),
                ({ term }: Row) =>
                  term.translations[language] || (term.constant ? term.source : ''),
              ]),
            ),
            fixed_name: ({ term }) => (term.constant ? 'yes' : ''),
            note: ({ term }) => term.notes,
          },
          shown.map(columnOf),
        ),
      }),
    };
  },
});
