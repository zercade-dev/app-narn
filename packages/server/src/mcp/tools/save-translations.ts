import { z } from 'zod';
import type { ProjectScope } from '../tool.js';
import { listPart, refusedPart } from '../inputs.js';
import { findLanguage, writableLanguages } from '../languages.js';
import { readCell, readRows, rowsInput } from '../rows.js';
import { fillFreeAnswers, saveAgentTexts, type AgentText } from '../save-texts.js';
import { findStrings, readReference } from '../string-ids.js';
import { defineProjectTool } from '../tool.js';
import { ToolError } from '../tool-error.js';

const MAX_ROWS = 1_000;
/** Saving in spite of errors is for a handful of odd texts, not for whole pages. */
const MAX_FAILING_ROWS = 20;
const MAX_NOTE = 300;
/** As much as the table takes from a person. */
const MAX_TEXT = 5_000;

/** Id, language and reason. The language is empty when the whole row is meant. */
type Refusal = [reference: string, language: string, reason: string];

/** Why each asked language can't be saved, or how the project spells it. */
function readLanguages(wanted: readonly string[], { project, access }: ProjectScope) {
  const writable = writableLanguages(project, access);
  const problems: [language: string, reason: string][] = [];
  const columns = wanted.map((one) => {
    const language = findLanguage(project, one);
    if (language && writable.includes(language)) return language;
    problems.push([one, language ? 'you may not write it' : 'not a target language here']);
    return undefined;
  });
  return { columns, writable, problems };
}

export const saveTranslations = defineProjectTool({
  name: 'save_translations',
  title: 'Save translations',
  description:
    'Saves translations and checks each one. Refused texts come back with the reason: correct and send only those again. Listed under check: saved, but worth another look. Everything saved waits for a person to review it. A text that is already there is only replaced if you have read it, and one a person typed or approved only with overwrite.',
  permission: 'translate',
  effect: 'write',
  needs: 'by-language',
  input: {
    languages: z
      .array(z.string())
      .min(1)
      .max(20)
      .describe('Languages of the text columns in rows, in this order'),
    rows: rowsInput(
      '[["3f9a12bc","text in the 1st language","text in the 2nd"], …]. Ids from get_work. "" skips a language',
    ),
    notes: rowsInput(
      '[["3f9a12bc","es","your doubt"], …] for the reviewer, about texts in rows. Only where it helps',
    ).optional(),
    keep_failing: z
      .boolean()
      .default(false)
      .describe('Save texts even if tags or variables are wrong. Only when it can’t be avoided'),
    overwrite: z
      .boolean()
      .default(false)
      .describe(
        'Replace texts a person typed or approved, if you have read them and your key may approve translations. Ask first',
      ),
  },
  async run({ languages, rows: rawRows, notes: rawNotes, keep_failing, overwrite }, scope) {
    const { project, agent } = scope;
    const rows = readRows('rows', rawRows);
    const notes = readRows('notes', rawNotes);
    if (rows.length > MAX_ROWS) {
      throw new ToolError(`At most ${MAX_ROWS} rows per call. Nothing was saved.`);
    }
    if (keep_failing && rows.length > MAX_FAILING_ROWS) {
      throw new ToolError(
        `keep_failing takes at most ${MAX_FAILING_ROWS} rows. Send the others without it. Nothing was saved.`,
      );
    }

    const { columns, writable, problems } = readLanguages(languages, scope);
    const refused: Refusal[] = [];
    const cells = new Map<string, unknown[]>();
    for (const row of rows) {
      const [id, ...texts] = Array.isArray(row) ? (row as unknown[]) : [row];
      const reference = readReference(id);
      if (texts.length !== columns.length) {
        const [has, wants] = [texts.length, columns.length];
        refused.push([reference, '', `has ${has} texts for ${wants} languages`]);
      } else {
        if (cells.has(reference)) refused.push([reference, '', 'sent twice, the last row counts']);
        cells.set(reference, texts);
      }
    }
    const { entries, problems: unknown } = await findStrings(project.id, cells.keys());
    for (const [reference, reason] of unknown) refused.push([reference, '', reason]);

    const texts: AgentText[] = [];
    const referenceOf = new Map<string, string>();
    for (const [reference, entry] of entries) {
      if (referenceOf.has(entry.id)) {
        refused.push([reference, '', `the same string as ${referenceOf.get(entry.id)}`]);
        continue;
      }
      referenceOf.set(entry.id, reference);
      for (const [i, language] of columns.entries()) {
        const text = readCell(cells.get(reference)![i]);
        if (!language || text === '') continue;
        if (text === undefined) refused.push([reference, language, 'not a text']);
        else if (text.length > MAX_TEXT) {
          refused.push([reference, language, `longer than ${MAX_TEXT} characters`]);
        } else texts.push({ entry, language, text });
      }
    }
    for (const row of notes) {
      const [id, wanted, note] = (Array.isArray(row) ? row : [row]) as unknown[];
      const reference = readReference(id);
      const language = findLanguage(project, readCell(wanted) ?? '');
      const target = texts.find(
        (one) => one.language === language && one.entry === entries.get(reference),
      );
      if (target) target.note = readCell(note)?.trim().slice(0, MAX_NOTE);
      else refused.push([reference, language ?? '', 'the note belongs to no text in rows']);
    }

    const outcome = await saveAgentTexts({
      project,
      agent,
      texts,
      keepFailing: keep_failing,
      overwrite,
    });
    for (const { entryId, language, reason } of outcome.refused) {
      refused.push([referenceOf.get(entryId)!, language, reason]);
    }
    const auto = await fillFreeAnswers(project, agent, writable);
    const check = outcome.problems.map(({ entryId, language, issues }) => [
      referenceOf.get(entryId)!,
      language,
      issues.map((issue) => issue.detail).join('; '),
    ]);
    return {
      saved: outcome.saved,
      ...(outcome.unchanged > 0 && { unchanged: outcome.unchanged }),
      ...(auto > 0 && { auto }),
      ...(problems.length > 0 && { refused_languages: problems }),
      ...refusedPart(refused),
      ...listPart('check', check),
    };
  },
});
