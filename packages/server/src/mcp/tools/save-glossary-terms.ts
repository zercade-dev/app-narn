import { can, type Glossary, type GlossaryTerm } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { assertGlossaryTermEditAllowed } from '../../middleware/authz.js';
import { glossarySyncService } from '../../modules/M21-glossary-sync-service.js';
import { isExcludedFromTranslation } from '../../modules/M9/engine-helpers.js';
import { getGlossaryStore, getStringStore } from '../../storage/registry.js';
import type { GlossaryTermChanges } from '../../storage/types.js';
import { findGlossary } from '../glossaries.js';
import {
  readLanguageColumns,
  readNamedRows,
  readText,
  refusedPart,
  type Refusal,
} from '../inputs.js';
import { newsAbout, whyItStays, type Knowledge } from '../knowledge.js';
import { writableLanguages } from '../languages.js';
import { readRows, rowsInput, textInput } from '../rows.js';
import { termsIn } from '../terms.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { ToolError } from '../tool-error.js';

const MAX_TERM = 300;
const MAX_NOTE = 2_000;

/** What a call sets on one term. Everything it doesn't name stays. */
type Change = Omit<GlossaryTerm, 'id'>;

/** The terms of a glossary by their id. */
type StoredTerms = ReadonlyMap<string, GlossaryTerm>;

/**
 * Tells terms apart: a stored one by its id, a new one by its name in lower
 * case. A name that is no use has no key.
 */
type KeyOf = (name: string) => string | undefined;

/**
 * "Amber" may be a person and "amber" the material, so letter case only doesn't
 * matter when no term is spelled exactly like a name. A name that still fits
 * several terms is refused.
 */
function keyFinder(terms: readonly GlossaryTerm[], refused: Refusal[]): KeyOf {
  const lowerCase = (term: string) => term.trim().toLowerCase();
  const alike = new Map<string, GlossaryTerm[]>();
  for (const term of terms) {
    const key = lowerCase(term.source);
    alike.set(key, [...(alike.get(key) ?? []), term]);
  }
  return (name) => {
    const all = alike.get(lowerCase(name)) ?? [];
    const exact = all.filter((term) => term.source.trim() === name.trim());
    const fitting = exact.length > 0 ? exact : all;
    if (fitting.length < 2) return fitting[0]?.id ?? lowerCase(name);
    const spellings = new Set(fitting.map((term) => term.source.trim()));
    refused.push([
      name,
      spellings.size === 1
        ? `is in the glossary ${fitting.length} times. Ask the person to keep only one of them`
        : `fits several terms: ${[...spellings].join(', ')}. Use a spelling that only one of them has`,
    ]);
    return undefined;
  };
}

/** The glossary to change: the one an agent names, or the first of the project's own, if there is one. */
async function ownGlossary(
  projectId: string,
  wanted: string | undefined,
  isOwner: boolean,
): Promise<Glossary | undefined> {
  const store = getGlossaryStore();
  const summary =
    wanted === undefined
      ? (await store.listGlossaries(projectId)).find((one) => !one.readOnly)
      : await findGlossary(projectId, wanted);
  if (summary?.readOnly) {
    throw new ToolError(
      `"${summary.name}" is an official glossary and can't be changed. Leave out glossary to use the project's own. Nothing was saved.`,
    );
  }
  if (summary) return store.getGlossary(projectId, summary.id);
  if (isOwner) return undefined;
  throw new ToolError('This project has no glossary of its own, and only its owner can add one.');
}

/** What the rows of a call set, by term. */
function readTranslations(
  rows: unknown,
  languages: readonly string[],
  columns: readonly (string | undefined)[],
  keyOf: KeyOf,
  refused: Refusal[],
): Map<string, Change> {
  const changes = new Map<string, Change>();
  for (const [key, { name, cells }] of readNamedRows('rows', rows, languages, refused, { keyOf })) {
    const translations: Record<string, string> = {};
    for (const [i, language] of columns.entries()) {
      if (!language) continue;
      const read = readText(cells[i], MAX_TERM);
      if ('problem' in read) refused.push([name, `${language}: ${read.problem}`]);
      else if (read.text !== '') translations[language] = read.text;
    }
    changes.set(key, { source: name, translations });
  }
  return changes;
}

/** Adds what a call says about fixed names and meanings to its changes. */
function addNamesAndNotes(
  changes: Map<string, Change>,
  fixed: readonly string[],
  notes: unknown,
  stored: StoredTerms,
  keyOf: KeyOf,
  refused: Refusal[],
): void {
  const changeOf = (key: string, name: string): Change => {
    const change = changes.get(key) ?? { source: name.trim(), translations: {} };
    changes.set(key, change);
    return change;
  };
  for (const name of fixed) {
    const key = keyOf(name);
    if (key !== undefined) changeOf(key, name).constant = true;
  }
  for (const [key, { name, cells }] of readNamedRows('notes', notes, ['note'], refused, {
    keyOf,
  })) {
    const read = readText(cells[0], MAX_NOTE);
    if ('problem' in read) refused.push([name, `note: ${read.problem}`]);
    else if (changes.has(key) || stored.has(key)) changeOf(key, name).notes = read.text;
    else refused.push([name, 'not in this glossary. Add it with rows or fixed']);
  }
}

/**
 * Why a term can't be deleted yet, if so. An answer rarely has all its languages, so it is
 * enough to have read one of its texts.
 */
function deletionProblem({ id, notes, translations }: GlossaryTerm, known: Knowledge) {
  const texts = Object.entries({ note: notes, ...translations }).filter(([, text]) => text);
  if (texts.length > 0 && !texts.some(([part, text]) => known.has(id, part, text!))) {
    return "has texts that you haven't read";
  }
  const changed = texts
    .filter(([part, text]) => known.takeNews(id, part, text!))
    .map(([part, text]) => `${part}: ${newsAbout(text!)}`);
  return changed.length > 0
    ? `${changed.join('; ')}. Delete it again if it can still go`
    : undefined;
}

/** The ids of the terms a call deletes. One that it also changes stays as it is. */
function readDeletions(
  toDelete: readonly string[],
  changes: Map<string, Change>,
  stored: StoredTerms,
  keyOf: KeyOf,
  known: Knowledge,
  refused: Refusal[],
): string[] {
  const names = new Map<string, string>();
  for (const name of toDelete) {
    const key = keyOf(name);
    if (key !== undefined) names.set(key, name);
  }
  const ids: string[] = [];
  for (const [key, name] of names) {
    const term = stored.get(key);
    const problem = changes.delete(key)
      ? 'to be deleted and saved at once, nothing was done with it'
      : term
        ? deletionProblem(term, known)
        : 'not in this glossary';
    if (problem) refused.push([name, problem]);
    else ids.push(key);
  }
  return ids;
}

/** Why a term that isn't in the glossary can't be added. */
function additionProblem(change: Change, isOwner: boolean): string | undefined {
  const { source, translations, constant, notes } = change;
  if (source === '') return "a term can't be empty";
  if (!isOwner) return 'not in this glossary, and only the owner can add terms';
  return constant || notes || Object.keys(translations).length > 0
    ? undefined
    : 'a new term needs a translation, a note or a place in fixed';
}

/**
 * What a change makes different about a stored term, if anything. What it would
 * replace without the agent having read it stays and is refused.
 */
function patchFor(
  stored: GlossaryTerm,
  { source, translations, constant, notes }: Change,
  known: Knowledge,
  refused: Refusal[],
): Partial<GlossaryTerm> | undefined {
  const isNew = (part: string, text: string, before = '') => {
    if (text === before) return false;
    const unread = "has something already that you haven't read";
    const problem = whyItStays(known, [stored.id, part, before], unread);
    if (problem) refused.push([source, `${part}: ${problem}`]);
    return !problem;
  };
  const changed = Object.entries(translations).filter(([language, text]) =>
    isNew(language, text, stored.translations[language]),
  );
  const patch = {
    ...(changed.length > 0 && { translations: Object.fromEntries(changed) }),
    ...(constant && !stored.constant && { constant }),
    ...(notes !== undefined && isNew('note', notes, stored.notes) && { notes }),
  };
  return Object.keys(patch).length > 0 ? patch : undefined;
}

/**
 * By person and glossary: the state their agents left it in, and when somebody
 * else last changed it before that. Lost on a restart, then there is one more backup.
 */
const lastChanges = new Map<string, { updatedAt: number; byOthers: number }>();
const MAX_REMEMBERED = 1_000;

/** Backs up and changes terms in one go, so a backup has everything that others wrote. */
async function changeTerms(
  glossary: Glossary,
  changes: GlossaryTermChanges,
  { agent, project, backUp }: ProjectScope,
): Promise<GlossaryTerm[]> {
  const key = `${agent.userId}:${project.id}:${glossary.id}`;
  const last = lastChanges.get(key);
  const byOthers = last?.updatedAt === glossary.updatedAt ? last.byOthers : glossary.updatedAt;
  const onlyAdds = changes.update.size + changes.remove.length === 0;
  await backUp(onlyAdds ? 0 : byOthers);

  const store = getGlossaryStore();
  const outcome = await store.changeTerms(project.id, glossary.id, changes, glossary.updatedAt);
  if (!outcome) {
    throw new ToolError(
      'Somebody changed the glossary just now. Nothing was saved. Look at these terms with get_glossary, then send what still fits.',
    );
  }
  lastChanges.delete(key);
  lastChanges.set(key, { updatedAt: outcome.updatedAt, byOthers });
  if (lastChanges.size > MAX_REMEMBERED) lastChanges.delete(lastChanges.keys().next().value!);
  return outcome.saved;
}

async function countStringsWith(projectId: string, terms: readonly GlossaryTerm[]) {
  const entries = await getStringStore().loadLanguages(projectId, []);
  const live = entries.filter((entry) => !isExcludedFromTranslation(entry));
  return live.filter((entry) => termsIn(entry.sourceText, terms).length > 0).length;
}

export const saveGlossaryTerms = defineProjectTool({
  name: 'save_glossary_terms',
  title: 'Save glossary terms',
  description:
    'Adds, changes or deletes terms of the project’s own glossary, so every translation uses the same words. Terms are matched by their source. For names that stay the same in every language use fixed. What is there already is only replaced or deleted if you have read it. Official glossaries can’t be changed.',
  permission: 'context',
  effect: 'replace',
  heavy: true,
  needs: 'by-language',
  onWeb: true,
  input: {
    glossary: z
      .string()
      .max(200)
      .optional()
      .describe('Name or id. Without it, the first one of the project'),
    languages: z
      .array(z.string())
      .max(20)
      .default([])
      .describe('Languages of the text columns in rows, in this order'),
    rows: rowsInput(
      '[["term","translation in the 1st language","in the 2nd"], …]. "" leaves a translation as it is',
    ).optional(),
    fixed: z.array(textInput(MAX_TERM)).max(300).default([]).describe('Terms that are fixed names'),
    notes: rowsInput('[["term","what it means"], …]').optional(),
    delete: z.array(z.string().max(MAX_TERM)).max(300).default([]).describe('Terms to delete'),
  },
  async run({ glossary: wanted, languages, rows, fixed, notes, delete: toDelete }, scope) {
    const { project, access, known } = scope;
    const isOwner = can(access, { type: 'manage' });
    const writable = writableLanguages(project, access);
    const { columns, refused: refusedLanguages } = readLanguageColumns(
      project,
      languages,
      (language) => {
        if (language === project.sourceLanguage) return 'not a target language here';
        return writable.includes(language) ? undefined : 'you may not write it';
      },
    );
    let glossary = await ownGlossary(project.id, wanted, isOwner);
    const terms = glossary?.terms ?? [];
    const stored = new Map(terms.map((term) => [term.id, term]));
    const refused: Refusal[] = [];
    const keyOf = keyFinder(terms, refused);
    const changes = readTranslations(rows, languages, columns, keyOf, refused);
    const remove: string[] = [];
    if (isOwner) {
      addNamesAndNotes(changes, fixed, notes, stored, keyOf, refused);
      remove.push(...readDeletions(toDelete, changes, stored, keyOf, known, refused));
    } else {
      const ownersPart = { fixed, notes: readRows('notes', notes), delete: toDelete };
      for (const [input, items] of Object.entries(ownersPart)) {
        if (items.length === 0) continue;
        refused.push([input, 'only the owner can use this. You can fill in translations']);
      }
    }

    const add: Change[] = [];
    const update = new Map<string, Partial<GlossaryTerm>>();
    let unchanged = 0;
    for (const [key, change] of changes) {
      const term = stored.get(key);
      if (!term) {
        const problem = additionProblem(change, isOwner);
        if (problem) refused.push([change.source, problem]);
        else add.push(change);
        continue;
      }
      const refusedBefore = refused.length;
      const patch = patchFor(term, change, known, refused);
      if (!patch) {
        if (refused.length === refusedBefore) unchanged += 1;
        continue;
      }
      assertGlossaryTermEditAllowed(access, patch);
      update.set(key, patch);
    }

    let saved: GlossaryTerm[] = [];
    if (add.length + update.size + remove.length > 0) {
      if (!glossary) {
        await scope.backUp();
        glossary = await getGlossaryStore().createGlossary(project.id, 'Default');
      }
      saved = await changeTerms(glossary, { add, update, remove }, scope);
      await scope.note('terms', saved.length + remove.length);
      for (const term of saved) {
        const { translations = {}, notes = '' } = update.get(term.id) ?? term;
        for (const [language, text] of Object.entries(translations)) {
          known.wrote(term.id, language, text);
        }
        known.wrote(term.id, 'note', notes);
      }
      glossarySyncService.syncProject(project.id);
      await glossarySyncService.awaitSync(project.id);
    }
    const changed = saved.length - add.length;
    return {
      ...(glossary && { glossary: glossary.name }),
      ...(add.length > 0 && { added: add.length }),
      ...(changed > 0 && { changed }),
      ...(unchanged > 0 && { unchanged }),
      ...(remove.length > 0 && { deleted: remove.length }),
      ...(saved.length > 0 && { strings_with_terms: await countStringsWith(project.id, saved) }),
      ...(saved.length > 0 &&
        glossary?.enabled === false && {
          note: 'This glossary is switched off, so its terms are not used. The owner can switch it on with update_project.',
        }),
      ...(refusedLanguages.length > 0 && { refused_languages: refusedLanguages }),
      ...refusedPart(refused),
    };
  },
});
