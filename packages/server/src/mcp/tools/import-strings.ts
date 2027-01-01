import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import {
  buildCsvColumnMap,
  parseGameCSVByLine,
  type LQAIssue,
  type StringEntry,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { MASK_INTEGRITY_CHECK_ID } from '../../modules/M10/registry.js';
import {
  runImportPipeline,
  type AgentImport,
  type ImportPipelineResult,
} from '../../services/import-pipeline.js';
import { getGlossaryStore, getProjectStore } from '../../storage/registry.js';
import { importFileOnWeb } from '../../sync/local/web-tools.js';
import { runInTurns } from '../../utils/take-turns.js';
import { backUpBeforeImport, noteImport } from '../backup.js';
import { blockingIssues, checkMarkup, maskOptions, wrongScript } from '../check-text.js';
import { hasDoubledQuotes } from '../doubled-quotes.js';
import { createFileLink, type FilePurpose } from '../files.js';
import { isStorable } from '../rows.js';
import { table } from '../table.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { ToolError } from '../tool-error.js';
import { forgetFile, keepFile, waitingFile } from '../waiting-files.js';

const zip = promisify(gzip);
const unzip = promisify(gunzip);

const MAX_EXAMPLES = 10;
const MAX_EXAMPLE_TEXT = 80;

const BROKEN = 'In these rows a quote inside a cell stands before a comma or a line break.';

const cut = (text: string) =>
  text.length > MAX_EXAMPLE_TEXT ? `${text.slice(0, MAX_EXAMPLE_TEXT)}…` : text;

/** What save_translations refuses a text for or warns about, as far as its markup and script go. */
function issuesIn(entry: StringEntry, language: string, text: string): LQAIssue[] {
  const options = maskOptions(entry);
  const markup = checkMarkup(entry.sourceText, text, options);
  const isForeign = wrongScript(entry.sourceText, text, language, options);
  return [...markup.issues, ...blockingIssues(markup, isForeign, language)].map((issue) => ({
    ...issue,
    checkId: MASK_INTEGRITY_CHECK_ID,
  }));
}

/** Why a file has no string to import. */
function whyEmpty(result: ImportPipelineResult, sourceLanguage: string): string {
  const { imported, skippedRows, malformedRows, collection } = result;
  const withoutText = imported + skippedRows;
  if (withoutText + malformedRows === 0) return 'The file has no rows below its column names.';
  const lacks = collection === 'client' ? 'a key or a text' : 'a text';
  return [
    'The file has no string to import.',
    ...(withoutText > 0 ? [`Rows without ${lacks} in "${sourceLanguage}": ${withoutText}.`] : []),
    ...(malformedRows > 0 ? [`Broken rows: ${malformedRows}. ${BROKEN}`] : []),
  ].join(' ');
}

/** One short text for a list of strings, whatever their order. */
const digestOf = (ids: readonly string[]) =>
  createHash('sha256')
    .update([...ids].sort().join('\n'))
    .digest('base64url');

/** With `remove_missing`: the {@link digestOf} the strings the agent has seen the number of. */
type Removal = { shown: string } | undefined;

/** Throws if a file has nothing to import or does what the agent may not do. */
function refuseUnfit(result: ImportPipelineResult, scope: ProjectScope, removal: Removal): void {
  const { permissions } = scope.agent;
  const { withSource, filled, notes, missing } = result.agent!;
  if (withSource === 0) throw new ToolError(whyEmpty(result, scope.project.sourceLanguage));
  const translated = Object.keys(filled);
  if (translated.length > 0 && !permissions.has('translate')) {
    throw new ToolError(
      `The file has translations (${translated.join(', ')}) and the NARN API key may not translate. Ask the person for one that may, or send the file without these columns.`,
    );
  }
  if (notes > 0 && !permissions.has('context')) {
    throw new ToolError(
      `The file has new notes (${notes}) and the NARN API key lacks the permission "context". Ask the person for one that has it, or send the file without the column for notes.`,
    );
  }
  if (removal && result.malformedRows > 0) {
    throw new ToolError(
      `Nothing was imported. The file has broken_rows (${result.malformedRows}), so remove_missing would also remove strings that are in the file. ${BROKEN} Correct them and send the file again, or leave out remove_missing.`,
    );
  }
  if (removal && digestOf(missing) !== removal.shown) {
    throw new ToolError(
      'Nothing was imported. Somebody has added or removed strings since you looked at the file, so remove_missing would remove others than those in missing_in_file. Send the file again and look at the new number.',
    );
  }
}

const agentImport = (scope: ProjectScope, removal?: Removal): AgentImport => ({
  check: issuesIn,
  approve: (planned) => refuseUnfit(planned, scope, removal),
  async backUp(stored) {
    const { id } = scope.project;
    const all = [
      ...stored,
      await getProjectStore().loadProject(id),
      ...(await getGlossaryStore().listGlossaries(id)),
    ];
    const changedAt = all.reduce((newest, one) => Math.max(newest, one.updatedAt), 0);
    return backUpBeforeImport(id, scope.agent.userId, changedAt);
  },
});

/** Leaves out numbers that are zero, and empty lists and objects. */
const withoutEmpty = (values: Record<string, number | object>) =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) =>
      typeof value === 'number' ? value > 0 : Object.keys(value).length > 0,
    ),
  );

/** What an import changes, as the agent reads it. */
function countsOf(result: ImportPipelineResult) {
  const { added, missing, updated, notes, filled, kept, failed } = result.agent!;
  const withErrors: Record<string, number> = {};
  for (const { language } of failed) withErrors[language] = (withErrors[language] ?? 0) + 1;
  return {
    new: added,
    changed: result.diff.changed,
    missing_in_file: missing.length,
    ...withoutEmpty({
      updates: updated,
      notes,
      fills: withoutEmpty(filled),
      keeps: kept,
      with_errors: withErrors,
      new_languages: result.activatedLanguages,
      skipped_rows: result.skippedRows,
      broken_rows: result.malformedRows,
      repeated_columns: result.duplicateLanguageHeaders,
      unknown_columns: result.unrecognizedHeaders,
    }),
    collection: result.collection,
  };
}

const isBroken = () =>
  new ToolError('The file has broken characters. Save it as UTF-8 and send it again.');

function decode(file: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    throw isBroken();
  }
}

/** Shows what a file would change. Nothing is imported before the agent has seen that. */
export async function showImport(file: Buffer | string, scope: ProjectScope) {
  const { project } = scope;
  const csv = typeof file === 'string' ? file : decode(file);
  if (!isStorable(csv)) throw isBroken();
  const { headers } = await runInTurns(parseGameCSVByLine(csv, { maxRows: 0 }));
  const inFile = [...buildCsvColumnMap(headers, project.sourceLanguage).colToCode.values()];
  // Without this column every row would become a string that has no source text.
  if (!inFile.includes(project.sourceLanguage)) {
    throw new ToolError(
      `The file has no column for "${project.sourceLanguage}", the source language of this project. Its first line has to name the columns, like in a file from the game editor.`,
    );
  }
  const result = await runImportPipeline(project.id, csv, {
    dryRun: true,
    agent: agentImport(scope),
  });
  const { missing, updated, kept, failed } = result.agent!;
  const isDoubled = await runInTurns(hasDoubledQuotes(csv));
  const inProject = [
    project.sourceLanguage,
    ...project.activeLanguages,
    ...result.activatedLanguages,
  ];
  const onlyInFile = [...new Set(inFile)].filter((language) => !inProject.includes(language));
  const note = [
    'Nothing has changed yet. To import the file, call import_strings with apply set to this id within 10 minutes.',
    isDoubled &&
      'All quotes inside the cells are doubled, as libraries for CSV files write them. Here they are written once, so each of these texts would get two quotes in place of one. Unless that is what you want, write the cells as they are and send the file again.',
    result.malformedRows > 0
      ? `broken_rows are left out and their strings count as missing, so remove_missing is refused. ${BROKEN}`
      : missing.length > 0 &&
        'Strings missing in the file stay in the project. Add remove_missing only if the person wants them gone.',
    result.collection === 'client' &&
      result.diff.changed > 0 &&
      'changed counts client strings with another text than before. Their old versions leave the project, also without remove_missing. The person finds them with their translations on the Orphans page.',
    updated > 0 && 'updates counts strings that get the place or "Need translation?" of the file.',
    Object.keys(kept).length > 0 &&
      'keeps counts stored texts that differ from the file. They stay as they are.',
    failed.length > 0 &&
      'Correct the texts in with_errors and send the file again. If you import them as they are, they are stored as failed, and get_work with the filter issues hands them out.',
    result.skippedRows > 0 && 'skipped_rows have no text or key, or repeat an earlier string.',
    result.duplicateLanguageHeaders.length > 0 &&
      'repeated_columns are for a language that has a column already. Leave one column per language and send the file again.',
    onlyInFile.length > 0 &&
      'languages_only_in_file have empty columns, and the project does not have them. The editor only takes a file with the same columns it wrote, so add them with update_project before you export strings for it.',
  ];
  return {
    ...countsOf(result),
    ...(onlyInFile.length > 0 && { languages_only_in_file: onlyInFile }),
    ...(failed.length > 0 && {
      examples: table(failed.slice(0, MAX_EXAMPLES), {
        key: ({ entry }) => entry.textKey,
        source: ({ entry }) => cut(entry.sourceText),
        language: ({ language }) => language,
        problem: ({ issues }) => cut(issues.map(({ detail }) => detail).join('; ')),
      }),
    }),
    apply: keepFile({ packed: await zip(csv), missing: digestOf(missing) }, scope),
    note: note.filter(Boolean).join(' '),
  };
}

async function importFile(id: string, removeMissing: boolean, scope: ProjectScope) {
  const file = waitingFile(id, scope);
  if (!file) {
    throw new ToolError(
      'No file is waiting under this id. A file waits 10 minutes, for one import and until the next one is shown. Only the last 3 files of a person wait. Send the file again.',
    );
  }
  const csv = (await unzip(file.packed)).toString();
  const result = await runImportPipeline(scope.project.id, csv, {
    mode: removeMissing ? 'full-replace' : 'add-only',
    agent: agentImport(scope, removeMissing ? { shown: file.missing } : undefined),
  });
  forgetFile(id);
  noteImport(scope.project.id, scope.agent.userId);
  await scope.note('strings', result.agent!.withSource);
  return {
    ...countsOf(result),
    ...(removeMissing && { removed: result.agent!.missing.length }),
    backup: result.agent!.backup,
  };
}

/** The first call without a file: how to send one from this computer. */
function askForFile(
  scope: ProjectScope,
  purpose: Pick<Extract<FilePurpose, { method: 'PUT' }>, 'needs' | 'receive'>,
) {
  const link = createFileLink(scope, { method: 'PUT', ...purpose });
  return {
    command: `curl -sS -T FILE '${link}'`,
    note: 'Put the path of the file in place of FILE. Quotes inside a cell are written once, not doubled. The link works for 10 minutes and one file. The answer shows what would change, nothing is imported yet.',
  };
}

export const importStrings = defineProjectTool({
  name: 'import_strings',
  title: 'Import strings',
  description:
    'Brings a CSV file from the game editor into the project. First call: without csv you get a command that uploads a file, with csv you send a small one directly. Both only show what would change, with an id. Second call: pass that id as apply. Translations and notes in the file fill gaps and never replace what is stored.',
  permission: 'manage',
  effect: 'replace',
  heavy: true,
  needs: 'manage',
  onWeb: true,
  // The web version can't reach a file on this computer, so it is passed on.
  runHere: ({ csv, apply, remove_missing }, scope) =>
    csv || apply || remove_missing
      ? undefined
      : askForFile(scope, {
          needs: 'read',
          receive: (file, { project }) => importFileOnWeb(project.id, file),
        }),
  input: {
    csv: z
      .string()
      .max(200_000)
      .optional()
      .describe('Content of the file. Quotes inside a cell are written once, not doubled'),
    apply: z.string().max(100).optional().describe('Id from the first call'),
    remove_missing: z
      .boolean()
      .default(false)
      .describe(
        'With apply: strings that are not in the file leave the project. The person can bring them back',
      ),
  },
  async run({ csv, apply, remove_missing }, scope) {
    if (csv && apply) {
      throw new ToolError(
        'Send csv or apply, not both. apply imports the file that was shown before.',
      );
    }
    if (remove_missing && !apply) {
      throw new ToolError(
        'remove_missing only works with apply. Send the file without it and look at missing_in_file first.',
      );
    }
    if (apply) return importFile(apply, remove_missing, scope);
    if (csv) return showImport(csv, scope);
    return askForFile(scope, { needs: 'manage', receive: showImport });
  },
});
