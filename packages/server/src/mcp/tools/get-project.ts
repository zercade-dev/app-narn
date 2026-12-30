import {
  can,
  emptyStageDetails,
  entryCollection,
  getLengthLimit,
  isStaleTranslation,
  projectTargetLanguages,
  PSEUDO_MODULE_ID,
  type Project,
  type ProjectAccess,
  type RoutingRule,
  type StringEntry,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { languageConfig } from '../../modules/M4-language-config.js';
import { isExcludedFromTranslation } from '../../modules/M9/engine-helpers.js';
import { resolveRoutingRules } from '../../modules/M9/resolve-routing.js';
import { getGlossaryStore, getStringStore } from '../../storage/registry.js';
import { linkTo } from '../../sync/local/connection.js';
import { takeTurns } from '../../utils/take-turns.js';
import { usableTerms } from '../glossaries.js';
import { CATEGORY, STAGE, stagePart } from '../knowledge.js';
import { pickLanguages, shownLanguages, writableLanguages } from '../languages.js';
import { ownRuns } from '../own-runs.js';
import { STAGE_FIELDS } from '../stage-fields.js';
import { columnOf, cut } from '../string-columns.js';
import { table, type Table } from '../table.js';
import { room, tokensOf, type HasRoomFor } from '../tokens.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { IS_WORK } from '../work-filters.js';

/** About how much the lists of an answer may take together. */
const MAX_TOKENS = 8_000;
/** How many characters are shown of a stage text that doesn't fit. */
const MAX_PREVIEW = 300;

/** A list as part of the answer. Rows that don't fit are only counted. */
function part(
  name: string,
  { cols, rows }: Table,
  hasRoomFor: HasRoomFor,
  onShown: (row: unknown[]) => void = () => {},
) {
  const shown = rows.filter((row) => hasRoomFor(JSON.stringify(row)));
  shown.forEach(onShown);
  return {
    ...(shown.length > 0 && { [name]: { cols, rows: shown } }),
    ...(shown.length < rows.length && { [`more_${name}`]: rows.length - shown.length }),
  };
}

/** Approved by a person, or filled in by NARN and nothing to read. */
const isDone = (entry: StringEntry, language: string) =>
  !IS_WORK.missing(entry, language) && !IS_WORK.needs_review(entry, language);

async function progress(
  project: Project,
  access: ProjectAccess,
  live: readonly StringEntry[],
  languages: readonly string[],
): Promise<Table> {
  const writable = writableLanguages(project, access);
  const letOthers = takeTurns();
  const count = async (test: (entry: StringEntry, language: string) => boolean) => {
    const counts = new Map<string, number>();
    for (const language of languages) {
      await letOthers();
      counts.set(language, live.filter((entry) => test(entry, language)).length);
    }
    return (language: string) => counts.get(language);
  };
  const mayWrite = (language: string) => (writable.includes(language) ? 'yes' : 'no');
  return table(languages, {
    language: (language) => language,
    name: (language) => languageConfig.getLanguage(language)?.name,
    missing: await count(IS_WORK.missing),
    needs_review: await count(IS_WORK.needs_review),
    issues: await count(IS_WORK.issues),
    approved: await count(isDone),
    max_chars: (language) => getLengthLimit(language)?.maxChars,
    max_bytes: (language) => getLengthLimit(language)?.maxBytes,
    you_may_write: access.role === 'collaborator' ? mayWrite : () => '',
  });
}

/** Categories with the most strings first, and those that are only described last. */
function categories(project: Project, live: readonly StringEntry[]): Table {
  const descriptions = new Map(
    Object.entries(project.categoryDescriptions ?? {}).filter(([, text]) => text.trim()),
  );
  const strings = new Map([...descriptions.keys()].map((name) => [name, 0]));
  for (const name of live.flatMap((entry) => entry.categories)) {
    strings.set(name, (strings.get(name) ?? 0) + 1);
  }
  return table(
    [...strings].sort(([, a], [, b]) => b - a),
    {
      name: ([name]) => name,
      strings: ([, count]) => count,
      description: ([name]) => descriptions.get(name),
    },
  );
}

const languagesOf = ({ targetLanguages, targetLanguage }: RoutingRule): readonly string[] =>
  targetLanguages?.length ? targetLanguages : [targetLanguage ?? '*'];

/** Which strings and languages a rule is for, in words. */
function scopeOf(rule: RoutingRule): string {
  const languages = languagesOf(rule);
  const only = (what: string, values: readonly string[] | undefined) =>
    values?.length ? [`${what} ${values.join(', ')}`] : [];
  const limits = [
    ...(languages.includes('*') ? [] : [languages.join(', ')]),
    ...only('category', rule.categories),
    ...only('place', rule.sources),
    ...only('tone', rule.tones),
    ...only('achievement', rule.achievementTypes),
    ...(rule.maxLength === undefined ? [] : [`sources up to ${rule.maxLength} characters`]),
  ];
  return limits.join('; ') || 'everything';
}

/** All that a rule says about how texts should sound. */
const wishesOf = ({ promptOptions: wishes }: RoutingRule): string =>
  [wishes?.character, wishes?.tone, wishes?.gender, wishes?.notes].join('').trim();

/**
 * How the person wants texts to sound. Rules are stored in the order the router
 * tries them. The first one that fits a string counts, so those without wishes
 * are listed as well, up to the last one that has some.
 */
function guidance(
  routingRules: readonly RoutingRule[],
  languages: readonly string[],
  hasRoomFor: HasRoomFor,
): Table {
  const rules = routingRules.filter(
    (rule) =>
      rule.moduleId !== PSEUDO_MODULE_ID &&
      languagesOf(rule).some((language) => language === '*' || languages.includes(language)),
  );
  const end = rules.map((rule) => wishesOf(rule) !== '').lastIndexOf(true) + 1;
  const rows = rules.slice(0, end).map((rule) => {
    const isShown = hasRoomFor(wishesOf(rule));
    return { rule, isShown, wishes: isShown ? rule.promptOptions : undefined };
  });
  return table(rows, {
    applies_to: ({ rule }) => scopeOf(rule),
    character: ({ wishes }) => wishes?.character?.trim(),
    tone: ({ wishes }) => wishes?.tone?.trim(),
    gender: ({ wishes }) => wishes?.gender?.trim(),
    notes: ({ wishes }) => wishes?.notes?.trim(),
    too_long: ({ isShown }) => (isShown ? '' : 'ask again with languages'),
  });
}

/** All glossaries, and whether not one of the official ones is in use. */
async function glossaries(project: Project): Promise<{ all: Table; isOfficialOff: boolean }> {
  const summaries = await getGlossaryStore().listGlossaries(project.id);
  const all = await Promise.all(
    summaries.map(async (one) => ({ ...one, terms: await usableTerms(project, one.id) })),
  );
  const nameOf = (one: { name: string }) => one.name.trim().toLowerCase();
  const isShared = (name: string) => all.filter((one) => nameOf(one) === name).length > 1;
  const official = all.filter((one) => one.readOnly && one.terms.length > 0);
  return {
    all: table(all, {
      name: (one) => one.name,
      id: (one) => (isShared(nameOf(one)) ? one.id : ''),
      terms: (one) => one.terms.length,
      on: (one) => (one.enabled === false ? 'no' : 'yes'),
      official: (one) => (one.readOnly ? 'yes' : ''),
    }),
    isOfficialOff: official.length > 0 && official.every((one) => one.enabled === false),
  };
}

/**
 * Texts of the stage, by the names in `STAGE_FIELDS`, with their translations
 * into the `shown` languages and what those into all `languages` need.
 */
function stageDetails(
  { project, known }: ProjectScope,
  names: readonly string[],
  languages: readonly string[],
  hasRoomFor: HasRoomFor,
  shown: readonly string[] = [],
): Table {
  const details = project.stageDetails ?? emptyStageDetails();
  const rows = names.map((name) => {
    const id = STAGE_FIELDS.get(name)!;
    const field = details[id];
    const text = field.sourceText;
    const isComplete = hasRoomFor(text);
    if (isComplete) known.read(STAGE, stagePart(id, project.sourceLanguage), text);
    for (const language of shown) {
      known.read(STAGE, stagePart(id, language), field.translations[language]?.text ?? '');
    }
    return { name, field, source: isComplete ? text : cut(text, MAX_PREVIEW) };
  });
  return table(
    rows,
    {
      field: ({ name }) => name,
      source: ({ source }) => source,
      ...Object.fromEntries(
        shown.map((language) => [
          columnOf(language),
          ({ field }: (typeof rows)[0]) => field.translations[language]?.text,
        ]),
      ),
      max_length: ({ field }) => field.maxLength,
      missing: ({ field }) =>
        field.sourceText ? languages.filter((l) => !field.translations[l]?.text) : '',
      outdated: ({ field }) => languages.filter((l) => isStaleTranslation(field, l)),
      too_long: ({ field, source }) =>
        source === field.sourceText ? '' : 'cut, ask with stage_field',
    },
    ['source'],
  );
}

export const getProject = defineProjectTool({
  name: 'get_project',
  title: 'Get a project',
  description:
    'What to know about a project before working on it: progress and length limits per language, categories, glossaries, how the person wants texts to sound, stage details, and a link for people to review translations. Where several rows of guidance fit a string, only the first one counts, and one with nothing but applies_to means no special wishes. missing includes texts NARN fills in by itself, which get_work counts as auto. approved includes texts nobody has to read, such as numbers.',
  permission: 'read',
  effect: 'read',
  heavy: true,
  needs: 'read',
  input: {
    languages: z
      .array(z.string())
      .max(20)
      .optional()
      .describe(
        'Narrows progress, guidance and stage details to these target languages. Shows their guidance in full',
      ),
    stage_field: z
      .enum([...STAGE_FIELDS.keys()])
      .optional()
      .describe(
        'Answers only this text of the stage, in full and with its translations into languages, or into all if there are 3 or fewer',
      ),
  },
  async run({ languages: wanted, stage_field: stageField }, scope) {
    const { project, access, agent, copy, known } = scope;
    const targets = projectTargetLanguages(project);
    const languages = wanted ? pickLanguages(project, wanted) : targets;
    if (stageField) {
      const shown = shownLanguages(project, wanted);
      const texts = stageDetails(scope, [stageField], languages, () => true, shown);
      return { stage_details: texts };
    }

    const entries = await getStringStore().load(project.id);
    const live = entries.filter((entry) => !isExcludedFromTranslation(entry));
    const client = live.filter((entry) => entryCollection(entry) === 'client').length;
    // Only somebody who manages the project can bring these back.
    const removed = can(access, { type: 'manage' })
      ? entries.filter(
          (entry) => entry.orphanedAt != null && targets.some((l) => entry.translations[l]?.text),
        ).length
      : 0;
    const perLanguage = await progress(project, access, live, languages);

    // The order decides what gets the room. Guidance is needed for every text,
    // and stage texts that don't fit can be asked for one by one.
    const hasRoomFor = room(MAX_TOKENS - tokensOf(JSON.stringify(perLanguage)));
    // A collaborator has rules of their own. Those of the owner are private. A copy
    // comes with the ones the person has in the web version.
    const rules = guidance(
      copy ? project.routingRules : await resolveRoutingRules(project),
      languages,
      (text) => hasRoomFor(text) || wanted !== undefined,
    );
    const { all: allGlossaries, isOfficialOff } = await glossaries(project);
    const descriptions = new Map(Object.entries(project.categoryDescriptions ?? {}));
    const lists = {
      ...part('glossaries', allGlossaries, hasRoomFor),
      ...part('categories', categories(project, live), hasRoomFor, ([name]) => {
        known.read(CATEGORY, String(name), descriptions.get(String(name)) ?? '');
      }),
    };
    const maySwitch = can(access, { type: 'manage' }) && agent.permissions.has('manage');
    const stageTexts = stageDetails(scope, [...STAGE_FIELDS.keys()], languages, hasRoomFor);
    const hasStageTexts = Object.values(project.stageDetails ?? {}).some((one) => one.sourceText);

    return {
      id: project.id,
      name: project.name,
      source_language: project.sourceLanguage,
      role: access.role,
      ...(copy && { copy_of: copy.address }),
      strings: live.length,
      ...(client > 0 && { client_strings: client }),
      ...(removed > 0 && { removed_with_translations: removed }),
      languages: perLanguage,
      ...(await ownRuns(project.id, languages)),
      ...(rules.rows.length > 0 && { guidance: rules }),
      ...(isOfficialOff && {
        note: `The official glossaries hold the words the game itself uses. They are off here, so get_work doesn't show them. ${maySwitch ? 'update_project switches them on.' : 'The project owner can switch them on.'}`,
      }),
      ...lists,
      ...(hasStageTexts && { stage_details: stageTexts }),
      review_link: copy
        ? linkTo(copy, 'review/manual')
        : `${agent.origin}/review/manual?project=${project.id}`,
    };
  },
});
