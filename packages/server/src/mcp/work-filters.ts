import type { StringEntry } from '@zercade-dev/narn-shared';
import { needsTranslation } from '../modules/trivial-matchers.js';
import { issuesToFix } from './issues.js';
import { ToolError } from './tool-error.js';

export const WORK_FILTERS = ['missing', 'needs_review', 'issues', 'all'] as const;
export type WorkFilter = (typeof WORK_FILTERS)[number];

/** Origins of texts NARN takes from the glossary, which agents can write. */
export const FROM_GLOSSARY = new Set(['trivial-glossary-exact', 'glossary-constant']);

/** Texts NARN filled in by itself, such as numbers and names. */
export const isAutomatic = (moduleId: string): boolean =>
  moduleId.startsWith('trivial-') || FROM_GLOSSARY.has(moduleId);

/** Nobody has to read numbers and the like. */
const hasToBeRead = (moduleId: string): boolean =>
  !isAutomatic(moduleId) || FROM_GLOSSARY.has(moduleId);

/** What is wrong with a stored text, in words. */
export function troubleWith(entry: StringEntry, language: string): string[] {
  const record = entry.translations[language];
  if (!record?.text) return [];
  const issues = issuesToFix(entry.lqaResults[language]?.issues).map((issue) => issue.detail);
  return issues.length === 0 && record.status === 'flagged' ? ['flagged'] : issues;
}

/**
 * Whether a string that is to be translated has something to do in a language.
 * The numbers an agent is told and the work it gets both come from here.
 */
export const IS_WORK: Record<WorkFilter, (entry: StringEntry, language: string) => boolean> = {
  missing: (entry, language) => needsTranslation(entry, language, false),
  needs_review: (entry, language) => {
    const record = entry.translations[language];
    return !!record?.text && record.status !== 'reviewed' && hasToBeRead(record.moduleId);
  },
  issues: (entry, language) => troubleWith(entry, language).length > 0,
  all: () => true,
};

/**
 * Whether a string has the category an agent asks for, in any letter case. One
 * that none of the entries has is an error that names the others.
 */
export function categoryFilter(
  entries: readonly StringEntry[],
  category: string | undefined,
): (entry: StringEntry) => boolean {
  if (category === undefined) return () => true;
  const wanted = category.trim().toLowerCase();
  const matches = (entry: StringEntry) =>
    entry.categories.some((one) => one.toLowerCase() === wanted);
  if (!entries.some(matches)) {
    const names = [...new Set(entries.flatMap((entry) => entry.categories))].sort();
    const list = names.length > 0 ? `There are: ${names.join(', ')}.` : 'It has none.';
    throw new ToolError(`No string of this project has the category "${category}". ${list}`);
  }
  return matches;
}
