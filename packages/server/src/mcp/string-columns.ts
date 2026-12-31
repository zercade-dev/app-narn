import {
  resolveAchievementMaxBytes,
  type Project,
  type StringEntry,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';

type Columns = Record<string, (entry: StringEntry) => unknown>;

/** At most `max` characters of a text, with a mark if that is not all of it. */
export const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** The title of the column with the texts of a language. The code of Indonesian is "id", like that of the ids. */
export const columnOf = (language: string): string =>
  language === 'id' ? 'id (Indonesian)' : language;

/** The translations of a string into these languages, cut at `maxText` characters. */
export const textColumns = (languages: readonly string[], maxText = Infinity): Columns =>
  Object.fromEntries(
    languages.map((language) => [
      columnOf(language),
      ({ translations }: StringEntry) => cut(translations[language]?.text ?? '', maxText),
    ]),
  );

/** What `save_context` can change about a string, as the read tools show it. */
export const CONTEXT = {
  note: ({ context }: StringEntry) => context,
  character: ({ metadata }: StringEntry) => metadata?.character ?? '',
  tone: ({ metadata }: StringEntry) => metadata?.tone ?? '',
  gender: ({ metadata }: StringEntry) => metadata?.gender ?? '',
  categories: ({ categories }: StringEntry) => categories.join(', '),
};

/**
 * What a translator should know about a string besides its text. Columns nobody
 * filled in are dropped by `table`.
 */
export function contextColumns(project: Project): Columns {
  const limits = (project.lqaConfig?.checks?.['achievement-length-limit']?.options ?? {}) as Record<
    string,
    unknown
  >;
  return {
    place: (entry) => entry.sources.join(', '),
    key: (entry) => entry.textKey,
    note: CONTEXT.note,
    character: CONTEXT.character,
    tone: CONTEXT.tone,
    gender: CONTEXT.gender,
    category: CONTEXT.categories,
    achievement: (entry) => entry.achievementType,
    max_bytes: ({ achievementType }) =>
      achievementType ? resolveAchievementMaxBytes(achievementType, limits) : undefined,
  };
}

/** Whether a person typed or approved this text, so an agent may not simply replace it. */
export const isByPerson = (record: TranslationRecord | undefined): boolean =>
  !!record?.text && (record.status === 'reviewed' || record.moduleId === 'manual');

/** Whether a text came in through a file. Nobody knows if a person wrote it. */
export const isImported = (record: TranslationRecord | undefined): boolean =>
  !!record?.text &&
  record.status !== 'reviewed' &&
  (record.moduleId === 'csv-import' || record.fromFile === true);

/** Languages in which the text of a string isn't just the work of a model. */
export function originColumns(languages: readonly string[]): Columns {
  const inWhich = (fits: typeof isByPerson) => (entry: StringEntry) =>
    languages.filter((language) => fits(entry.translations[language]));
  return { by_person: inWhich(isByPerson), imported: inWhich(isImported) };
}
