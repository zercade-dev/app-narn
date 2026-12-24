import {
  entryCollection,
  getLengthLimit,
  type GlossaryTerm,
  type Project,
  type StringEntry,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { isExcludedFromTranslation } from '../../modules/M9/engine-helpers.js';
import { needsTranslation } from '../../modules/trivial-matchers.js';
import { takeTurns } from '../../utils/take-turns.js';
import { freeAnswer, keepForNextSave, MAX_FILLED } from '../free-answers.js';
import { rememberString, type Knowledge } from '../knowledge.js';
import { loadStrings, pickLanguages, writableLanguages } from '../languages.js';
import { ownRuns } from '../own-runs.js';
import { nearlySame, sharingRareWords } from '../similar.js';
import { columnOf, contextColumns, originColumns, textColumns } from '../string-columns.js';
import { idNamer, positionAfter } from '../string-ids.js';
import { table } from '../table.js';
import { termLookup, termsIn, type TermLookup } from '../terms.js';
import { tokensOf } from '../tokens.js';
import { defineProjectTool } from '../tool.js';
import { ToolError } from '../tool-error.js';
import {
  categoryFilter,
  IS_WORK,
  isAutomatic,
  troubleWith,
  WORK_FILTERS,
} from '../work-filters.js';

/** A page ends before an agent has to read or write more than this. */
const TOKENS_TO_READ = 8_000;
const TOKENS_TO_WRITE = 10_000;
const MAX_STRINGS = 300;
/** Id, commas and short context, on top of the texts of a string. */
const TOKENS_AROUND = 15;
/** A translation takes about this many tokens for each one of its source. */
const GROWTH = 1.6;

/** Parts are dealt out in blocks, so an agent sees strings next to each other. */
const BLOCK = 25;
const MAX_TERMS = 80;
const EXAMPLES = 5;
const MAX_EXAMPLE_LENGTH = 200;
/** Shorter sources stay below the limits of every language. */
const LONG_SOURCE = 300;

/** Reads "2/4" and tells which strings of the project belong to that part. */
function readPart(part: string | undefined): (index: number) => boolean {
  if (part === undefined) return () => true;
  const [, one, all] = /^(\d{1,2})\/(\d{1,2})$/.exec(part.trim()) ?? [];
  const [mine, parts] = [Number(one), Number(all)];
  if (!(mine >= 1 && mine <= parts)) {
    throw new ToolError(`part has to look like "2/4", not "${part}".`);
  }
  return (index) => Math.floor(index / BLOCK) % parts === mine - 1;
}

/** The open languages of every string that NARN can fill in without a translator. */
async function findFreeGaps(
  project: Project,
  entries: readonly StringEntry[],
  languages: readonly string[],
  terms: TermLookup,
): Promise<Map<string, string[]>> {
  const gaps = new Map<string, string[]>();
  const letOthers = takeTurns();
  for (const entry of entries) {
    await letOthers();
    const free: string[] = [];
    for (const language of languages) {
      if (!needsTranslation(entry, language, false)) continue;
      const known = await terms.all(entry, language);
      if (freeAnswer(entry, language, project.sourceLanguage, known)) free.push(language);
    }
    if (free.length > 0) gaps.set(entry.id, free);
  }
  return gaps;
}

interface Work {
  entry: StringEntry;
  /** The languages that need something. */
  todo: string[];
  /** A removed string with nearly the same source, whose translations may still fit. */
  was: StringEntry | undefined;
}

/** Takes strings until reading them, or writing their translations, gets too much. */
function fillPage(
  work: Iterable<Work>,
  shownLanguages: readonly string[],
  limit: number,
  writes: boolean,
): Work[] {
  const page: Work[] = [];
  let toRead = 0;
  let toWrite = 0;
  for (const one of work) {
    const { entry, todo, was } = one;
    const source = tokensOf(entry.sourceText);
    const texts = [
      entry.context,
      ...shownLanguages.map((language) => entry.translations[language]?.text ?? ''),
      ...(was ? [was.sourceText, ...todo.map((l) => was.translations[l]?.text ?? '')] : []),
    ];
    toRead += TOKENS_AROUND + source + texts.reduce((sum, text) => sum + tokensOf(text), 0);
    toWrite += writes ? TOKENS_AROUND / 2 + todo.length * (1 + GROWTH * source) : 0;
    const full = toRead > TOKENS_TO_READ || toWrite > TOKENS_TO_WRITE || page.length === limit;
    if (full && page.length > 0) break;
    page.push(one);
  }
  return page;
}

interface TermRow {
  term: GlossaryTerm;
  /** What is shown for a language, and the term it comes from: several glossaries can have one. */
  texts: Map<string, { text: string; from: GlossaryTerm }>;
  uses: number;
}

/** The glossary terms that occur on a page, one row for all languages. */
async function termsOnPage(
  page: readonly Work[],
  languages: readonly string[],
  terms: TermLookup,
  known: Knowledge,
) {
  const found = new Map<string, TermRow>();
  for (const { entry } of page) {
    const seen = new Set<string>();
    for (const language of languages) {
      for (const term of termsIn(entry.sourceText, await terms.all(entry, language))) {
        const key = term.source.toLowerCase();
        const row = found.get(key) ?? { term, texts: new Map(), uses: 0 };
        found.set(key, row);
        if (!seen.has(key)) row.uses += 1;
        seen.add(key);
        const text = term.translations[language] || (term.constant ? term.source : '');
        if (!row.texts.get(language)?.text) row.texts.set(language, { text, from: term });
      }
    }
  }
  const rows = [...found.values()].sort((a, b) => b.uses - a.uses);
  const shown = rows.slice(0, MAX_TERMS);
  // Nobody can change the others, so there is no need to remember them.
  const own = await terms.ownIds();
  for (const { term, texts } of shown) {
    if (own.has(term.id)) known.read(term.id, 'note', term.notes ?? '');
    for (const [language, { from }] of texts) {
      if (own.has(from.id)) known.read(from.id, language, from.translations[language] ?? '');
    }
  }
  return {
    terms: table(shown, {
      term: ({ term }) => term.source,
      ...Object.fromEntries(
        languages.map((language) => [
          columnOf(language),
          (row: TermRow) => row.texts.get(language)?.text,
        ]),
      ),
      fixed_name: ({ term }) => (term.constant ? 'yes' : ''),
      note: ({ term }) => term.notes,
    }),
    leftOut: Math.max(0, rows.length - MAX_TERMS),
  };
}

/** Translated strings that share rare words with a page, approved ones first. */
async function examplesFor(
  page: readonly Work[],
  live: readonly StringEntry[],
  languages: readonly string[],
): Promise<StringEntry[]> {
  const sources = page.map(({ entry }) => entry.sourceText);
  const onPage = new Set(page.map(({ entry }) => entry.id));
  const usable = live.filter(
    (entry) =>
      !onPage.has(entry.id) &&
      entry.sourceText.length <= MAX_EXAMPLE_LENGTH &&
      languages.some((language) => {
        const record = entry.translations[language];
        return !!record?.text && !isAutomatic(record.moduleId);
      }),
  );
  const isApproved = (entry: StringEntry) =>
    languages.some((language) => entry.translations[language]?.status === 'reviewed');
  const approved = await sharingRareWords(sources, usable.filter(isApproved), EXAMPLES);
  const others = usable.filter((entry) => !isApproved(entry));
  return [...approved, ...(await sharingRareWords(sources, others, EXAMPLES - approved.length))];
}

export const getWork = defineProjectTool({
  name: 'get_work',
  title: 'Get strings to work on',
  description:
    'The next strings to translate, check or fix, with their context, the glossary terms in them and a few similar translated strings. Answer with save_translations, then ask again with after = next until left is 0. Then ask once without after: strings you skipped or that were refused come up again. todo names the languages a string needs, if not all of them: send "" for the others. Numbers, names and the like are filled in by NARN and only counted in auto.',
  permission: 'read',
  effect: 'read',
  heavy: true,
  needs: 'read',
  input: {
    languages: z.array(z.string()).min(1).max(5).describe('Target languages to work on'),
    filter: z
      .enum(WORK_FILTERS)
      .default('missing')
      .describe(
        'missing: no text yet. needs_review: not approved yet. issues: a check or a person found something',
      ),
    category: z.string().max(200).optional(),
    collection: z
      .enum(['main', 'client'])
      .optional()
      .describe('main: texts of the stage. client: texts of client scripts'),
    limit: z.number().int().min(1).max(MAX_STRINGS).default(MAX_STRINGS),
    after: z.union([z.string(), z.number()]).optional().describe('next from the last answer'),
    part: z
      .string()
      .max(5)
      .optional()
      .describe('"2/4" for the second of four agents that work side by side'),
  },
  async run({ languages: wanted, filter, category, collection, limit, after, part }, scope) {
    const { project, access, agent, known } = scope;
    const languages = pickLanguages(project, wanted);
    const writable = writableLanguages(project, access);
    const closed = languages.filter((language) => !writable.includes(language));
    if (closed.length > 0) {
      const open = writable.join(', ') || 'none';
      throw new ToolError(
        `You can't write ${closed.join(', ')} in this project. Languages you may write: ${open}.`,
      );
    }

    const entries = await loadStrings(project, languages);
    const live = entries.filter((entry) => !isExcludedFromTranslation(entry));
    const terms = termLookup(project);
    const fillsGaps = filter === 'missing' || filter === 'all';
    const free = fillsGaps ? await findFreeGaps(project, live, languages, terms) : new Map();
    const mayTranslate = agent.permissions.has('translate');
    if (mayTranslate) keepForNextSave(agent.id, project.id, free);

    const start = positionAfter(entries, after);
    const isMine = readPart(part);
    const inCategory = categoryFilter(live, category);
    const removed = await nearlySame(
      entries.filter(
        (entry) => entry.orphanedAt != null && languages.some((l) => entry.translations[l]?.text),
      ),
    );
    const open: Omit<Work, 'was'>[] = [];
    const letOthers = takeTurns();
    for (const [index, entry] of entries.entries()) {
      await letOthers();
      if (index < start || !isMine(index) || isExcludedFromTranslation(entry)) continue;
      if (!inCategory(entry) || (collection && entryCollection(entry) !== collection)) continue;
      const automatic = free.get(entry.id) ?? [];
      const todo = languages.filter((l) => IS_WORK[filter](entry, l) && !automatic.includes(l));
      if (todo.length > 0) open.push({ entry, todo });
    }

    const reworks = filter !== 'missing';
    const shown = reworks ? languages : [];
    const withRemoved = function* (): Generator<Work> {
      for (const one of open) {
        yield { ...one, was: reworks ? undefined : removed(one.entry.sourceText) };
      }
    };
    const page = fillPage(withRemoved(), shown, limit, filter === 'missing' || filter === 'issues');
    for (const { entry, todo } of page) {
      rememberString(known, entry, { texts: shown, problems: todo });
    }

    const nameOf = idNamer(entries.map((entry) => entry.id));
    const left = open.length - page.length;
    const auto = [...free.values()].reduce((sum, gaps) => sum + gaps.length, 0);
    const { terms: termTable, leftOut } = await termsOnPage(page, languages, terms, known);
    const examples = reworks ? [] : await examplesFor(page, live, languages);
    const isLong = page.some(({ entry }) => entry.sourceText.length > LONG_SOURCE);
    const ofEntry = (columns: Record<string, (entry: StringEntry) => unknown>) =>
      Object.fromEntries(
        Object.entries(columns).map(([name, read]) => [name, ({ entry }: Work) => read(entry)]),
      );

    return {
      left,
      ...(left > 0 && { next: nameOf(page.at(-1)!.entry.id) }),
      ...(auto > 0 && { auto }),
      ...(page.length === 0 && { note: whatIsLeft(auto, mayTranslate) }),
      ...(await ownRuns(project.id, languages)),
      ...(isLong && { limits: limitsOf(languages) }),
      ...(termTable.rows.length > 0 && { terms: termTable }),
      ...(leftOut > 0 && { more_terms: `${leftOut} more, see get_glossary` }),
      ...(examples.length > 0 && {
        examples: table(examples, { source: (e) => e.sourceText, ...textColumns(languages) }),
      }),
      ...(page.length > 0 && {
        strings: table(
          page,
          {
            id: ({ entry }) => nameOf(entry.id),
            source: ({ entry }) => entry.sourceText,
            todo: ({ todo }) => (todo.length < languages.length ? todo : ''),
            ...ofEntry({ ...contextColumns(project), ...textColumns(shown) }),
            issues: ({ entry, todo }) =>
              todo.flatMap((l) => troubleWith(entry, l).map((detail) => `${l}: ${detail}`)),
            ...ofEntry(originColumns(shown)),
            was: ({ was }) =>
              was && [was.sourceText, ...languages.map((l) => was.translations[l]?.text ?? '')],
          },
          shown.map(columnOf),
        ),
      }),
    };
  },
});

/** What an agent reads when there is no string for it, only texts that NARN fills in. */
function whatIsLeft(auto: number, mayTranslate: boolean): string {
  if (auto === 0) return 'Nothing to do here.';
  if (!mayTranslate) {
    return `Nothing left to write. NARN fills in the last ${auto} texts by itself once somebody who may translate saves something with an agent.`;
  }
  const some = auto > MAX_FILLED ? `${MAX_FILLED} of the last ${auto}` : `the last ${auto}`;
  return `Nothing left to write. Call save_translations with an empty list of rows and NARN fills in ${some} texts by itself.`;
}

function limitsOf(languages: readonly string[]): Record<string, string> {
  const limits = languages.flatMap((language) => {
    const limit = getLengthLimit(language);
    return limit
      ? [[language, `${limit.maxChars} characters, ${limit.maxBytes} bytes`] as const]
      : [];
  });
  return Object.fromEntries(limits);
}
