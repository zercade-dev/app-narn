import { PSEUDO_LANGUAGE_CODE, type Project } from '@zercade-dev/narn-shared';
import { languageConfig } from '../modules/M4-language-config.js';
import type { AgentContext } from './agent.js';
import { findLanguage } from './languages.js';
import { NOT_A_TEXT, readCell, readRows } from './rows.js';
import { ToolError } from './tool-error.js';

const MAX_ROWS = 1_000;
const MAX_NAME = 300;
const MAX_LISTED = 50;

/** Something an agent sent that was left out, and why. */
export type Refusal = [what: string, reason: string];

/**
 * A list as part of an answer. One mistake can repeat in a thousand rows and an
 * agent pays for each one it reads, so of a long list it gets the start and how
 * many more there are.
 */
export function listPart(name: string, list: readonly unknown[]): Record<string, unknown> {
  const more = list.length - MAX_LISTED;
  return {
    ...(list.length > 0 && { [name]: list.slice(0, MAX_LISTED) }),
    ...(more > 0 && { [`more_${name}`]: more }),
  };
}

/** What was left out of a call, and why. */
export const refusedPart = (refused: readonly unknown[]) => listPart('refused', refused);

export interface NamedRow {
  /** The first cell, such as an id or a term. */
  name: string;
  cells: unknown[];
}

/**
 * Reads rows that start with the name of something. They come back by the key
 * of that name, which is the name in lower case or what `keyOf` makes of it. Of
 * two rows with one key the last one counts. A row that doesn't fit the columns
 * is refused, and one whose name has no key is left out.
 */
export function readNamedRows(
  input: string,
  value: unknown,
  columns: readonly unknown[],
  refused: Refusal[],
  {
    readName = (cell: unknown): string | undefined => readCell(cell)?.trim(),
    keyOf = (name: string): string | undefined => name.toLowerCase(),
  } = {},
): Map<string, NamedRow> {
  const rows = readRows(input, value);
  if (rows.length > MAX_ROWS) {
    throw new ToolError(`At most ${MAX_ROWS} rows per call. Nothing was saved.`);
  }
  const named = new Map<string, NamedRow>();
  for (const row of rows) {
    const [first, ...cells] = (Array.isArray(row) ? row : [row]) as unknown[];
    const name = readName(first);
    if (name === undefined) {
      refused.push([String(first).slice(0, 40), NOT_A_TEXT]);
      continue;
    }
    if (name.length > MAX_NAME) {
      refused.push([`${name.slice(0, 40)}…`, `longer than ${MAX_NAME} characters`]);
      continue;
    }
    if (cells.length !== columns.length) {
      refused.push([name, `has ${cells.length} values for ${columns.length} columns`]);
      continue;
    }
    const key = keyOf(name);
    if (key === undefined) continue;
    if (named.has(key)) refused.push([name, 'sent twice, the last row counts']);
    named.set(key, { name, cells });
  }
  return named;
}

/** Reads a cell as a text of limited length, or tells why it can't be saved. */
export function readText(cell: unknown, max: number): { text: string } | { problem: string } {
  const text = readCell(cell)?.trim();
  if (text === undefined) return { problem: NOT_A_TEXT };
  return text.length > max ? { problem: `longer than ${max} characters` } : { text };
}

/** Only somebody who may approve translations may replace those of a person. */
export function overwriteFor(
  { permissions }: AgentContext,
  isAsked: boolean,
): { mayOverwrite: boolean; becauseOfKey: string } {
  const mayOverwrite = isAsked && permissions.has('review');
  return {
    mayOverwrite,
    becauseOfKey: isAsked && !mayOverwrite ? ', and the NARN API key may not replace that' : '',
  };
}

export function isSourceLanguage(project: Project, wanted: string): boolean {
  return wanted.trim().toLowerCase() === project.sourceLanguage.toLowerCase();
}

/**
 * The languages of the text columns as the project spells them. One with a
 * problem is `undefined`, so the texts in the other columns can still be saved.
 */
export function readLanguageColumns(
  project: Project,
  wanted: readonly string[],
  problemWith: (language: string) => string | undefined,
): { columns: (string | undefined)[]; refused: Refusal[] } {
  const refused: Refusal[] = [];
  const seen = new Set<string>();
  const columns = wanted.map((one) => {
    const language = isSourceLanguage(project, one)
      ? project.sourceLanguage
      : findLanguage(project, one);
    const isRepeated = language !== undefined && seen.has(language);
    const problem = isRepeated
      ? 'named twice, only the first column counts'
      : language
        ? problemWith(language)
        : 'not a target language here';
    if (language) seen.add(language);
    if (!problem) return language;
    refused.push([one, problem]);
    return undefined;
  });
  return { columns, refused };
}

/** The code of a language NARN knows, whatever its letter case. An unknown one is an error that names them all. */
export function readLanguageCode(wanted: string): string {
  const codes = languageConfig
    .getRegistry()
    .map((language) => language.code)
    .filter((code) => code !== PSEUDO_LANGUAGE_CODE);
  const code = wanted.trim().toLowerCase();
  if (codes.includes(code)) return code;
  throw new ToolError(`NARN has no language "${wanted}". It has: ${codes.join(', ')}.`);
}
