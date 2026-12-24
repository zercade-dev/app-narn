import { projectTargetLanguages, type StringEntry } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { getStringStore } from '../../storage/registry.js';
import { refusedPart } from '../inputs.js';
import { loadStrings, shownLanguages } from '../languages.js';
import { rememberShown } from '../shown-texts.js';
import { columnOf, contextColumns, cut, isByPerson, textColumns } from '../string-columns.js';
import { findStrings, idNamer, positionAfter, readReference, refersTo } from '../string-ids.js';
import { table } from '../table.js';
import { tokensOf } from '../tokens.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { ToolError } from '../tool-error.js';
import { categoryFilter, troubleWith } from '../work-filters.js';

/** A page ends before an agent has to read more than this. */
const TOKENS_TO_READ = 8_000;
/** Longer texts are only shown in full when an agent asks for a string by id. */
const MAX_TEXT = 300;

interface Row extends StringEntry {
  /** The id as the agent gets to see it. */
  name: string;
}

function leftOut(entry: StringEntry): string {
  if (entry.orphanedAt != null) return 'no longer in the project';
  if (entry.ignored) return 'ignored';
  return entry.needsTranslation === false ? 'not to be translated' : '';
}

/** A table of as many rows as an agent can read at once, with texts cut at `maxText` characters. */
function showRows(
  rows: readonly Row[],
  languages: readonly string[],
  maxText: number,
  { project, agent }: ProjectScope,
) {
  const targets = projectTargetLanguages(project);
  const columns: Record<string, (row: Row) => unknown> = {
    id: ({ name }) => name,
    source: ({ sourceText }) => cut(sourceText, maxText),
    ...contextColumns(project),
    ...textColumns(languages, maxText),
    translated: ({ translations }) =>
      languages.length === 0 ? targets.filter((l) => translations[l]?.text) : '',
    issues: (row) =>
      languages.flatMap((l) => troubleWith(row, l).map((detail) => `${l}: ${detail}`)),
    by_person: ({ translations }) => languages.filter((l) => isByPerson(translations[l])),
    left_out: leftOut,
  };

  let tokens = 0;
  const end = rows.findIndex((row, i) => {
    tokens += tokensOf(JSON.stringify(Object.values(columns).map((read) => read(row))));
    return tokens > TOKENS_TO_READ && i > 0;
  });
  const page = end === -1 ? rows : rows.slice(0, end);

  // An agent may only replace or approve a person's text that it has read in
  // full, together with the source.
  for (const { id, sourceText, translations } of page) {
    if (sourceText.length > maxText) continue;
    for (const language of languages) {
      const record = translations[language];
      if (!record?.text || record.text.length > maxText) continue;
      rememberShown({ keyId: agent.keyId, projectId: project.id, entryId: id, language }, record);
    }
  }
  return {
    page,
    strings: page.length > 0 ? table(page, columns, languages.map(columnOf)) : undefined,
  };
}

/** Exactly the strings an agent names, in its order. */
async function showByIds(
  ids: readonly (string | number)[],
  languages: readonly string[],
  scope: ProjectScope,
) {
  const references = [...new Set(ids.map(readReference))];
  const { entries, problems } = await findStrings(scope.project.id, references);
  const found = references.flatMap((name) => {
    const entry = entries.get(name);
    return entry ? [{ ...entry, name }] : [];
  });
  const { page, strings } = showRows(found, languages, Infinity, scope);
  const next = found[page.length];
  return {
    found: found.length,
    ...(next && {
      note: `That is all that fits into one answer. Ask again for the ids from ${next.name} on.`,
    }),
    ...refusedPart([...problems]),
    strings,
  };
}

export const searchStrings = defineProjectTool({
  name: 'search_strings',
  title: 'Search strings',
  description:
    'Finds strings by a piece of their source or translation, or by id, with their context and translations. Long texts are cut unless you ask by id. To translate a project, use get_work instead.',
  permission: 'read',
  effect: 'read',
  heavy: true,
  needs: 'read',
  input: {
    query: z.string().max(500).optional().describe('Letter case is ignored'),
    ids: z
      .array(z.union([z.string(), z.number()]))
      .max(100)
      .optional(),
    languages: z
      .array(z.string())
      .max(20)
      .optional()
      .describe('Translations to search and show. All of them if the project has 3 or fewer'),
    category: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(100).default(20),
    after: z.union([z.string(), z.number()]).optional().describe('next from the last answer'),
  },
  async run({ query = '', ids, languages: wanted, category, limit, after }, scope) {
    const { project } = scope;
    const languages = shownLanguages(project, wanted);
    if (ids?.length) {
      if (query || category !== undefined || after !== undefined) {
        throw new ToolError(
          'ids already says which strings you want. Leave out query, category and after.',
        );
      }
      return showByIds(ids, languages, scope);
    }
    const text = query.trim().toLowerCase();
    if (!text && category === undefined) {
      throw new ToolError(
        'Say what to look for with query or category, or name strings with ids. To go through a whole project, use get_work.',
      );
    }

    const entries = await loadStrings(project, languages);
    const live = entries.filter((entry) => entry.orphanedAt == null);
    const inCategory = categoryFilter(live, category);
    const reference = readReference(text);
    const found = live.filter((entry) => {
      const { id, sourceText, textKey, translations } = entry;
      const texts = [sourceText, textKey, ...languages.map((l) => translations[l]?.text)];
      const fits =
        texts.some((one) => one?.toLowerCase().includes(text)) || refersTo(reference, id);
      return fits && inCategory(entry);
    });
    // The string named in after may no longer fit the search.
    const behind = new Set(entries.slice(positionAfter(entries, after)));
    const rest = found.filter((entry) => behind.has(entry));

    let candidates = rest.slice(0, limit);
    if (languages.length === 0) {
      // Which languages have a text is only known with all of them loaded.
      candidates = await getStringStore().findByIdPrefix(
        project.id,
        candidates.map(({ id }) => id),
      );
    }
    const nameOf = idNamer(entries.map(({ id }) => id));
    const rows = candidates.map((entry) => ({ ...entry, name: nameOf(entry.id) }));
    const { page, strings } = showRows(rows, languages, MAX_TEXT, scope);
    return {
      found: found.length,
      ...(text !== '' &&
        languages.length === 0 && {
          note: 'Only sources were searched. Name languages to search their translations too.',
        }),
      ...(page.length < rest.length && { next: page.at(-1)!.name }),
      strings,
    };
  },
});
