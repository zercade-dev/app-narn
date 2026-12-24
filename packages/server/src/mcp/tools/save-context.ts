import { isDeepStrictEqual } from 'node:util';
import type { StringEntry } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { getProjectStore, getStringStore } from '../../storage/registry.js';
import type { EntryPatch } from '../../storage/types.js';
import { readNamedRows, readText, refusedPart, type Refusal } from '../inputs.js';
import { readCell, readRows, rowsInput } from '../rows.js';
import { findStrings, readReference } from '../string-ids.js';
import { defineProjectTool } from '../tool.js';
import { ToolError } from '../tool-error.js';

const MAX_NOTE = 2_000;
const MAX_VALUE = 200;
/** The app doesn't accept longer names either. */
const MAX_CATEGORY = 64;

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
  if (!cells.every((name) => name !== undefined)) return 'not a text';
  const names = cells.map((name) => name.trim()).filter((name) => name !== '');
  if (names.join(', ').length > MAX_VALUE) return `longer than ${MAX_VALUE} characters`;
  if (names.some((name) => name.length > MAX_CATEGORY)) {
    return `a name is longer than ${MAX_CATEGORY} characters`;
  }
  values.categories = [...new Set(names.map(categories.spell))];
  return undefined;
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

/** The descriptions of a call that differ from the stored ones, by category. */
function readDescriptions(
  wanted: Readonly<Record<string, string>>,
  stored: Readonly<Record<string, string>>,
  spell: (category: string) => string,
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
  return new Map([...texts].filter(([name, text]) => text !== (stored[name] ?? '')));
}

async function saveDescriptions(
  projectId: string,
  changes: ReadonlyMap<string, string>,
): Promise<void> {
  const { categoryDescriptions } = await getProjectStore().loadProject(projectId);
  const descriptions = { ...categoryDescriptions };
  for (const [name, text] of changes) {
    if (text === '') delete descriptions[name];
    else descriptions[name] = text;
  }
  await getProjectStore().updateProject(projectId, { categoryDescriptions: descriptions });
}

export const saveContext = defineProjectTool({
  name: 'save_context',
  title: 'Save context',
  description:
    'Saves what translators should know about strings: a note, tone, who speaks, their gender, and categories. Also describes categories. Worth it for texts that are unclear on their own, not for every string.',
  permission: 'context',
  effect: 'write',
  heavy: true,
  needs: 'manage',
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
      .record(z.string().max(200), z.string().max(500))
      .default({})
      .describe('{"UI": "Short labels on buttons"}. "" removes a description'),
  },
  async run({ fields, rows: rawRows, category_descriptions }, { project, backUp }) {
    if (fields.length === 0 && readRows('rows', rawRows).length > 0) {
      throw new ToolError(
        'fields has to name the columns of rows, such as ["note"]. Nothing was saved.',
      );
    }
    const refused: Refusal[] = [];
    const rows = readNamedRows('rows', rawRows, fields, refused, { readName: readReference });
    const { entries, problems } = await findStrings(project.id, rows.keys());
    refused.push(...problems);

    const { categoryDescriptions = {} } = project;
    const all = await getStringStore().loadLanguages(project.id, []);
    const categories = categoryNames([
      ...all.flatMap((entry) => entry.categories),
      ...Object.keys(categoryDescriptions),
    ]);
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
      if (Object.keys(values).length > 0) wanted.set(entry.id, { reference, entry, values });
    }
    const descriptions = readDescriptions(
      category_descriptions,
      categoryDescriptions,
      categories.spell,
      refused,
    );

    const toChange = [...wanted.values()].filter(({ entry, values }) => patchFor(entry, values));
    if (toChange.length + descriptions.size > 0) await backUp();
    const { length: changed } = await getStringStore().updateMany(
      project.id,
      toChange.map(({ entry }) => entry.id),
      (current) => patchFor(current, wanted.get(current.id)!.values),
    );
    if (descriptions.size > 0) await saveDescriptions(project.id, descriptions);
    return {
      changed,
      ...(wanted.size > changed && { unchanged: wanted.size - changed }),
      ...(descriptions.size > 0 && { descriptions: descriptions.size }),
      ...refusedPart(refused),
    };
  },
});
