import {
  AGENT_MODULE_ID,
  can,
  emptyStageDetails,
  isStaleTranslation,
  type StageDetailField,
  type StageDetailFieldId,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { getProjectStore } from '../../storage/registry.js';
import { stageDetailsWriteLock } from '../../utils/stage-details-lock.js';
import {
  isSourceLanguage,
  overwriteFor,
  readLanguageColumns,
  readNamedRows,
  readText,
  refusedPart,
  type NamedRow,
  type Refusal,
} from '../inputs.js';
import { readCell, rowsInput } from '../rows.js';
import { STAGE_FIELDS } from '../stage-fields.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';

const MAX_TEXT = 20_000;

/** Origins of texts a person typed, or picked from the answers of the chat. */
const BY_PERSON = new Set(['manual', 'chat']);

interface StageText {
  /** The field as the agent wrote it. */
  name: string;
  id: StageDetailFieldId;
  language: string;
  text: string;
  /** The source text in its row, even one that can't be saved: "" without one, `undefined` if it is no text. */
  source: string | undefined;
}

type Outcome = 'saved' | 'unchanged' | 'refused';

/** Why this key, or the person behind it, can't write the texts of a language. */
function columnProblem(language: string, scope: ProjectScope): string | undefined {
  const { project, access, agent } = scope;
  const isSource = language === project.sourceLanguage;
  const permission = isSource ? 'context' : 'translate';
  if (!agent.permissions.has(permission)) return `needs a key with the permission "${permission}"`;
  if (isSource) {
    return can(access, { type: 'manage' })
      ? undefined
      : 'only the owner can change the source text';
  }
  return can(access, { type: 'write-language', language }) ? undefined : 'you may not write it';
}

/** The texts of a call. Those in the source language go first, because translations are judged by them. */
function readTexts(
  rows: ReadonlyMap<string, NamedRow>,
  columns: readonly (string | undefined)[],
  sourceColumn: number,
  refused: Refusal[],
): StageText[] {
  const texts: StageText[] = [];
  for (const [key, { name, cells }] of rows) {
    const id = STAGE_FIELDS[key];
    if (!id) {
      const names = Object.keys(STAGE_FIELDS).join(', ');
      refused.push([name, `not a field. There are: ${names}`]);
      continue;
    }
    const source = readCell(cells[sourceColumn])?.trim();
    for (const [i, language] of columns.entries()) {
      if (!language) continue;
      const read = readText(cells[i], MAX_TEXT);
      if ('problem' in read) refused.push([name, `${language}: ${read.problem}`]);
      else if (read.text !== '') texts.push({ name, id, language, text: read.text, source });
    }
  }
  const isSource = ({ language }: StageText) => Number(language === columns[sourceColumn]);
  return texts.sort((a, b) => isSource(b) - isSource(a));
}

/** Texts from agents come without whitespace around them, but people save some that way. */
const isStoredSource = (field: StageDetailField, text: string | undefined) =>
  text === field.sourceText.trim();

/** Nobody knows who wrote a source text, so each one counts as written by a person. */
function setSource(
  field: StageDetailField,
  text: string,
  overwrite: boolean,
  now: number,
): Outcome {
  if (isStoredSource(field, text)) return 'unchanged';
  if (field.sourceText !== '' && !overwrite) return 'refused';
  field.sourceText = text;
  field.sourceUpdatedAt = now;
  return 'saved';
}

function setTranslation(
  field: StageDetailField,
  language: string,
  text: string,
  overwrite: boolean,
  now: number,
): Outcome {
  const before = field.translations[language];
  if (text === before?.text) {
    if (!isStaleTranslation(field, language)) return 'unchanged';
    // The text still fits the changed source, so it only stops being outdated.
    field.translations[language] = { ...before, timestamp: now };
    return 'saved';
  }
  if (before?.text && BY_PERSON.has(before.moduleId) && !overwrite) return 'refused';
  field.translations[language] = { text, moduleId: AGENT_MODULE_ID, timestamp: now };
  return 'saved';
}

export const saveStageDetails = defineProjectTool({
  name: 'save_stage_details',
  title: 'Save stage details',
  description:
    'Saves the name, gameplay details and description of the stage, in the source language or translated. These are the texts players see before they start the stage. get_project shows them.',
  permission: ['translate', 'context'],
  effect: 'write',
  needs: 'by-language',
  input: {
    languages: z
      .array(z.string())
      .min(1)
      .max(20)
      .describe('Languages of the text columns in rows, in this order'),
    rows: rowsInput(
      '[["name","text in the 1st language","text in the 2nd"], …] with name, gameplay_details or stage_description. "" skips a language',
    ),
    overwrite: z
      .boolean()
      .default(false)
      .describe('Replace texts a person wrote. Ask the person first'),
  },
  async run({ languages, rows, overwrite }, scope) {
    const { id: projectId, sourceLanguage } = scope.project;
    const { columns, refused: refusedLanguages } = readLanguageColumns(
      scope.project,
      languages,
      (language) => columnProblem(language, scope),
    );
    const { mayOverwrite, becauseOfKey } = overwriteFor(scope.agent, overwrite);
    const refused: Refusal[] = [];
    const named = readNamedRows('rows', rows, languages, refused);
    const sourceColumn = languages.findIndex((one) => isSourceLanguage(scope.project, one));
    const texts = readTexts(named, columns, sourceColumn, refused);
    const check: Refusal[] = [];
    const count = { saved: 0, unchanged: 0 };

    await stageDetailsWriteLock.withLock(projectId, async () => {
      const { stageDetails } = await getProjectStore().loadProject(projectId);
      const details = { ...emptyStageDetails(), ...stageDetails };
      const now = Date.now();
      for (const { name, id, language, text, source } of texts) {
        const field = details[id];
        const isSource = language === sourceLanguage;
        // Players would see a name that translates another one, and nothing would mark it as outdated.
        if (!isSource && source !== '' && !isStoredSource(field, source)) {
          refused.push([name, `${language}: belongs to a source text that was not saved`]);
          continue;
        }
        const outcome = isSource
          ? setSource(field, text, overwrite, now)
          : setTranslation(field, language, text, mayOverwrite, now);
        if (outcome === 'refused') {
          refused.push([name, `${language}: written by a person${becauseOfKey}`]);
          continue;
        }
        count[outcome] += 1;
        const max = field.maxLength ?? Infinity;
        if (outcome === 'saved' && text.length > max) {
          check.push([name, `${language}: ${text.length} characters, ${max} are allowed`]);
        }
      }
      if (count.saved > 0) {
        await scope.backUp();
        await getProjectStore().updateProject(projectId, { stageDetails: details });
      }
    });

    return {
      saved: count.saved,
      ...(count.unchanged > 0 && { unchanged: count.unchanged }),
      ...(refusedLanguages.length > 0 && { refused_languages: refusedLanguages }),
      ...refusedPart(refused),
      ...(check.length > 0 && { check }),
    };
  },
});
