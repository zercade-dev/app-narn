import { isDeepStrictEqual } from 'node:util';
import type { StringEntry } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { getProjectStore, getStringStore } from '../../storage/registry.js';
import type { EntryPatch } from '../../storage/types.js';
import { readNamedRows, readText, refusedPart, type Refusal } from '../inputs.js';
import { CATEGORY, whyItStays, type Knowledge } from '../knowledge.js';
import { NOT_A_TEXT, readCell, readRows, rowsInput, textInput } from '../rows.js';
import { CONTEXT } from '../string-columns.js';
import { findStrings, readReference } from '../string-ids.js';
import { defineProjectTool } from '../tool.js';
import { ToolError } from '../tool-error.js';

const MAX_NOTE = 2_000;
const MAX_VALUE = 200;
/** The app doesn't accept longer names either. */
const MAX_CATEGORY = 64;

const CHANGED = 'changed just now';

const FIELDS = ['note', 'character', 'tone', 'gender', 'categories'] as const;
type Field = (typeof FIELDS)[number];

/** What one row sets. "" clears a field, and a field that isn't there stays as it is. */
type Values = Partial<Record<Exclude<Field, 'categories'>, string>> & { categories?: string[] };

/** The categories a project has, whatever the letter case. */
interface CategoryNames {
  isKnown(name: string): boolean;
  /** The name as the project spells it already. A new one is written the way it came first. */
  spell(name: string): string;
  /** Into how many parts commas split a known name at most. */
  mostParts: number;
}

function categoryNames(known: readonly string[]): CategoryNames {
  const spelling = new Map<string, string>();
  const isKnown = (name: string) => spelling.has(name.toLowerCase());
  const spell = (name: string) => {
    if (!isKnown(name)) spelling.set(name.toLowerCase(), name);
    return spelling.get(name.toLowerCase())!;
  };
  let mostParts = 1;
  for (const name of known) {
    spell(name);
    mostParts = Math.max(mostParts, name.split(',').length);
  }
  return { isKnown, spell, mostParts };
}

/**
 * Splits a text such as "UI, Shops, traders". A category can have a comma in its
 * name, so parts that are a known one together stay together.
 */
function splitCategories(text: string, { isKnown, mostParts }: CategoryNames): string[] {
  const parts = text.split(',');
  const names: string[] = [];
  while (parts.length > 0) {
    let count = Math.min(parts.length, mostParts);
    while (count > 1 && !isKnown(parts.slice(0, count).join(',').trim())) count -= 1;
    names.push(parts.splice(0, count).join(','));
  }
  return names;
}

/** Puts one cell into `values`, or returns why it can't be saved. */
function readValue(
  values: Values,
  field: Field,
  cell: unknown,
  entry: StringEntry,
  categories: CategoryNames,
): string | undefined {
  if (field !== 'categories') {
    const read = readText(cell, field === 'note' ? MAX_NOTE : MAX_VALUE);
    if ('problem' in read) return read.problem;
    values[field] = read.text;
    return undefined;
  }
  // Exactly what the read tools show for this string.
  if (cell === entry.categories.join(', ')) {
    values.categories = entry.categories;
    return undefined;
  }
  let cells: (string | undefined)[];
  if (Array.isArray(cell)) {
    cells = cell.map(readCell);
  } else {
    const read = readText(cell, MAX_VALUE);
    if ('problem' in read) return read.problem;
    cells = splitCategories(read.text, categories);
  }
  if (!cells.every((name) => name !== undefined)) return NOT_A_TEXT;
  const names = cells.map((name) => name.trim()).filter((name) => name !== '');
  if (names.join(', ').length > MAX_VALUE) return `longer than ${MAX_VALUE} characters`;
  if (names.some((name) => name.length > MAX_CATEGORY)) {
    return `a name is longer than ${MAX_CATEGORY} characters`;
  }
  values.categories = [...new Set(names.map(categories.spell))];
  return undefined;
}

/** The fields in which these values replace something else. */
function replacedBy(values: Values, entry: StringEntry): Field[] {
  return FIELDS.filter((field) => {
    const before = CONTEXT[field](entry);
    const after = values[field];
    return after !== undefined && before !== '' && [after].flat().join(', ') !== before;
  });
}

const withoutEmpty = (metadata: StringEntry['metadata']) =>
  Object.fromEntries(Object.entries(metadata ?? {}).filter(([, value]) => value));

/** The change that gives a string these values, or nothing when it has them. */
function patchFor(
  current: StringEntry,
  { note, categories, ...metadata }: Values,
): EntryPatch | undefined {
  const before = {
    context: current.context,
    categories: current.categories,
    metadata: withoutEmpty(current.metadata),
  };
  const after = {
    context: note ?? before.context,
    categories: categories ?? before.categories,
    metadata: withoutEmpty({ ...before.metadata, ...metadata }),
  };
  return isDeepStrictEqual(before, after) ? undefined : after;
}

/** The descriptions of a call that differ from the stored ones and may replace them, by category. */
function readDescriptions(
  wanted: Readonly<Record<string, string>>,
  stored: ReadonlyMap<string, string>,
  spell: (category: string) => string,
  known: Knowledge,
  refused: Refusal[],
): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [category, description] of Object.entries(wanted)) {
    const name = category.trim();
    if (name === '') {
      refused.push([category, "a category can't be empty"]);
    } else if (name.length > MAX_CATEGORY) {
      refused.push([category, `longer than ${MAX_CATEGORY} characters`]);
    } else {
      texts.set(spell(name), description.trim());
    }
  }
  const changes = new Map<string, string>();
  for (const [name, text] of texts) {
    const before = stored.get(name) ?? '';
    if (text === before) continue;
    const unread = "has a description already that you haven't read";
    const problem = whyItStays(known, [CATEGORY, name, before], unread);
    if (problem) refused.push([name, problem]);
    else changes.set(name, text);
  }
  return changes;
}

/** Saves descriptions and returns how many. One that was changed since they were read stays. */
async function saveDescriptions(
  projectId: string,
  changes: ReadonlyMap<string, string>,
  known: Knowledge,
  refused: Refusal[],
): Promise<number> {
  if (changes.size === 0) return 0;
  let saved = 0;
  await getProjectStore().updateProject(projectId, ({ categoryDescriptions = {} }) => {
    const descriptions = new Map(Object.entries(categoryDescriptions));
    for (const [name, text] of changes) {
      if (!known.has(CATEGORY, name, descriptions.get(name) ?? '')) {
        refused.push([name, CHANGED]);
        continue;
      }
      if (text === '') descriptions.delete(name);
      else descriptions.set(name, text);
      known.wrote(CATEGORY, name, text);
      saved += 1;
    }
    return saved > 0 ? { categoryDescriptions: Object.fromEntries(descriptions) } : undefined;
  });
  return saved;
}

export const saveContext = defineProjectTool({
  name: 'save_context',
  title: 'Save context',
  description:
    'Saves what translators should know about strings: a note, tone, who speaks, their gender, and categories. Also describes categories. Worth it for texts that are unclear on their own, not for every string. What is there already is only replaced if you have read it.',
  permission: 'context',
  effect: 'replace',
  heavy: true,
  needs: 'manage',
  onWeb: true,
  input: {
    fields: z
      .array(z.enum(FIELDS))
      .max(5)
      .default([])
      .describe('Columns of rows after the id, in this order'),
    rows: rowsInput(
      '[["3f9a12bc","value of the 1st field"], …]. "" clears a field, null leaves it. Several categories: "UI, Shop"',
    ).optional(),
    category_descriptions: z
      .record(textInput(200), textInput(500))
      .default({})
      .describe('{"UI": "Short labels on buttons"}. "" removes a description'),
  },
  async run({ fields, rows: rawRows, category_descriptions }, scope) {
    const { project, known } = scope;
    if (fields.length === 0 && readRows('rows', rawRows).length > 0) {
      throw new ToolError(
        'fields has to name the columns of rows, such as ["note"]. Nothing was saved.',
      );
    }
    const refused: Refusal[] = [];
    const rows = readNamedRows('rows', rawRows, fields, refused, { readName: readReference });
    const { entries, problems } = await findStrings(project.id, rows.keys());
    refused.push(...problems);

    const storedDescriptions = new Map(Object.entries(project.categoryDescriptions ?? {}));
    const all = await getStringStore().loadLanguages(project.id, []);
    const categories = categoryNames([
      ...all.flatMap((entry) => entry.categories),
      ...storedDescriptions.keys(),
    ]);
    /** An agent that sends an old list again must not undo what a person has corrected since. */
    const takeOutUnread = (
      values: Values,
      entry: StringEntry,
      reference: string,
      reason: string,
    ) => {
      for (const field of replacedBy(values, entry)) {
        const problem = whyItStays(known, [entry.id, field, CONTEXT[field](entry)], reason);
        if (!problem) continue;
        delete values[field];
        refused.push([reference, `${field}: ${problem}`]);
      }
    };
    const wanted = new Map<string, { reference: string; entry: StringEntry; values: Values }>();
    for (const [reference, entry] of entries) {
      const twin = wanted.get(entry.id);
      if (twin) {
        refused.push([reference, `the same string as ${twin.reference}`]);
        continue;
      }
      if (entry.orphanedAt != null) {
        refused.push([reference, 'no longer in the project']);
        continue;
      }
      const values: Values = {};
      for (const [i, field] of fields.entries()) {
        const cell = rows.get(reference)!.cells[i];
        const problem =
          cell === null ? undefined : readValue(values, field, cell, entry, categories);
        if (problem) refused.push([reference, `${field}: ${problem}`]);
      }
      takeOutUnread(values, entry, reference, "has something already that you haven't read");
      if (Object.keys(values).length > 0) wanted.set(entry.id, { reference, entry, values });
    }
    const descriptions = readDescriptions(
      category_descriptions,
      storedDescriptions,
      categories.spell,
      known,
      refused,
    );

    const toChange = [...wanted.values()].filter(({ entry, values }) => patchFor(entry, values));
    if (toChange.length + descriptions.size > 0) {
      const newestLoss = Math.max(
        ...toChange.flatMap(({ entry, values }) =>
          replacedBy(values, entry).map((field) =>
            Math.min(entry.updatedAt, known.since(entry.id, field, CONTEXT[field](entry))),
          ),
        ),
        ...[...descriptions.keys()].map((name) =>
          Math.min(
            project.updatedAt,
            known.since(CATEGORY, name, storedDescriptions.get(name) ?? ''),
          ),
        ),
      );
      await scope.backUp(newestLoss);
    }
    const changed = await getStringStore().updateMany(
      project.id,
      toChange.map(({ entry }) => entry.id),
      (current) => {
        const { reference, values } = wanted.get(current.id)!;
        takeOutUnread(values, current, reference, CHANGED);
        return patchFor(current, values);
      },
    );
    for (const entry of changed) {
      for (const field of Object.keys(wanted.get(entry.id)!.values) as Field[]) {
        known.wrote(entry.id, field, CONTEXT[field](entry));
      }
    }
    const described = await saveDescriptions(project.id, descriptions, known, refused);
    await scope.note('notes', changed.length + described);
    return {
      changed: changed.length,
      ...(wanted.size > changed.length && { unchanged: wanted.size - changed.length }),
      ...(described > 0 && { descriptions: described }),
      ...refusedPart(refused),
    };
  },
});
