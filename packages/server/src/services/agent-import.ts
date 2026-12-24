import { setImmediate as letOthersRun } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { AGENT_MODULE_ID, type LQAIssue, type StringEntry } from '@zercade-dev/narn-shared';
import type { ImportResult } from '../modules/M2-csv-importer.js';
import { computeOverflowRatio } from '../modules/M10/builtin-checks.js';

/** Finds what is wrong with a text of a file, as it gets stored with it. Nothing if it is fine. */
export type TextCheck = (entry: StringEntry, language: string, text: string) => LQAIssue[];

/**
 * What a file from an agent changes. Unlike `ImportDiffSummary`, this compares
 * it with the strings in use, not with those that have left the project.
 */
export interface AgentImportReport {
  /** Rows with a source text. */
  withSource: number;
  /** Strings that come into use, because they are new or were gone. */
  added: number;
  /** The ids of strings in use that the file lacks. */
  missing: string[];
  /** Strings in use that get another place in the game or "Need translation?" mark. */
  updated: number;
  /** Notes the file fills in. */
  notes: number;
  /** Texts the file fills in. Names every language it has texts in, also with 0. */
  filled: Record<string, number>;
  /** Stored texts that stay although the file has another one, by language. */
  kept: Record<string, number>;
  /** Filled texts with errors. */
  failed: { entry: StringEntry; language: string; issues: LQAIssue[] }[];
  /** When the backup before the import was made. Absent on dry runs. */
  backup?: string;
}

/** Checking this many texts takes a few milliseconds. */
const CHECKED_AT_ONCE = 50;

const placeAndMark = ({ sources, needsTranslation }: StringEntry) => [sources, needsTranslation];

/**
 * Turns the strings of a file into what an agent's import stores, and reports
 * what that changes. A string keeps what the file has no column for: its place,
 * its "Need translation?" mark and, as a file without places isn't in the order
 * of the game, its position.
 */
export async function prepareAgentImport(
  file: ImportResult,
  storedEntries: readonly StringEntry[],
  check: TextCheck,
): Promise<AgentImportReport> {
  const { entries, diff, hasSourceColumn, hasNeedsTranslationColumn } = file;
  const storedById = new Map(storedEntries.map((entry) => [entry.id, entry]));
  const isInUse = (id: string) => storedById.get(id)!.orphanedAt == null;
  // A client string with a new text has a new id, only its key is the same.
  const superseded = new Set(diff.superseded);
  const replacedByKey = new Map(
    diff.superseded.map((id) => storedById.get(id)!).map((entry) => [entry.textKey, entry]),
  );
  const freePosition = storedEntries.reduce(
    (free, { sortIndex = -1 }) => Math.max(free, sortIndex + 1),
    0,
  );

  const report: AgentImportReport = {
    withSource: entries.filter(({ sourceText }) => sourceText.trim() !== '').length,
    added: 0,
    missing: diff.removed.filter((id) => isInUse(id) && !superseded.has(id)),
    updated: 0,
    notes: 0,
    filled: {},
    kept: {},
    failed: [],
  };
  let checked = 0;
  for (const entry of entries) {
    const stored = storedById.get(entry.id);
    const replacedEntry = replacedByKey.get(entry.textKey);
    const before = replacedEntry ?? stored;

    if (!hasSourceColumn) {
      entry.sortIndex = before ? before.sortIndex : freePosition + entry.sortIndex!;
      if (before) entry.sources = before.sources;
    }
    if (!hasNeedsTranslationColumn && before) entry.needsTranslation = before.needsTranslation;

    if (!before || before.orphanedAt != null) report.added += 1;
    else if (!replacedEntry && !isDeepStrictEqual(placeAndMark(entry), placeAndMark(before))) {
      report.updated += 1;
    }
    const isNewNote = entry.context !== '' && entry.context !== replacedEntry?.context;
    if (isNewNote && !stored?.context) report.notes += 1;

    for (const [language, record] of Object.entries(entry.translations)) {
      record.moduleId = AGENT_MODULE_ID;
      record.needsReview = true;
      report.filled[language] ??= 0;
      const storedText = stored?.translations[language]?.text;
      if (storedText) {
        if (storedText !== record.text) report.kept[language] = (report.kept[language] ?? 0) + 1;
        continue;
      }
      report.filled[language] += 1;

      // Nobody is asked to work on the others, so nobody would correct an error.
      const isWork = entry.sourceText && entry.needsTranslation && !stored?.ignored;
      if (!isWork) continue;
      if (checked++ % CHECKED_AT_ONCE === 0) await letOthersRun();
      const issues = check(entry, language, record.text);
      if (issues.length === 0) continue;
      const passed = issues.every(({ severity }) => severity === 'warning');
      if (!passed) report.failed.push({ entry, language, issues });
      entry.lqaResults[language] = {
        passed,
        issues,
        overflow: false,
        overflowRatio: computeOverflowRatio(entry.sourceText, record.text),
      };
    }
  }
  return report;
}
