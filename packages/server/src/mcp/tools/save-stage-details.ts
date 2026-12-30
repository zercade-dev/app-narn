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
import { STAGE, stagePart, whyItStays, type Knowledge } from '../knowledge.js';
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

/** Why the agent, or its person, can't write the texts of a language. */
function columnProblem(language: string, scope: ProjectScope): string | undefined {
  const { project, access, agent } = scope;
  const isSource = language === project.sourceLanguage;
  const permission = isSource ? 'context' : 'translate';
  if (!agent.permissions.has(permission))
    return `needs a NARN API key with the permission "${permission}"`;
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
    const id = STAGE_FIELDS.get(key);
    if (!id) {
      const names = [...STAGE_FIELDS.keys()].join(', ');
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

const LOOK_FIRST = 'Look at it with get_project and stage_field first';

/** What stands in a field in one language. */
interface Stored {
  text: string;
  changedAt: number;
  /** Nobody knows who wrote a source text, so each one counts as written by a person. */
  isByPerson: boolean;
  isOutdated: boolean;
}

function storedIn(field: StageDetailField, language: string, isSource: boolean): Stored {
  if (isSource) {
    const { sourceText: text, sourceUpdatedAt: changedAt } = field;
    return { text, changedAt, isByPerson: true, isOutdated: false };
  }
  const { text = '', timestamp = 0, moduleId = '' } = field.translations[language] ?? {};
  return {
    text,
    changedAt: timestamp,
    isByPerson: BY_PERSON.has(moduleId),
    isOutdated: isStaleTranslation(field, language),
  };
}

/** Why the text that is there stays, if it does. */
function keptBecause(
  { text, isByPerson, isOutdated }: Stored,
  part: string,
  known: Knowledge,
  { mayOverwrite, becauseOfKey }: ReturnType<typeof overwriteFor>,
): string | undefined {
  if (text === '') return undefined;
  if (isByPerson && !mayOverwrite) return `written by a person${becauseOfKey}`;
  // A text of a machine whose source has changed since is no loss.
  if (isOutdated && !isByPerson) return undefined;
  const unread = `has a text already that you haven't read. ${LOOK_FIRST}`;
  return whyItStays(known, [STAGE, part, text], unread);
}

/**
 * Why a translation can't be saved because of its source. Players would see a
 * text that translates another one, and nothing would mark it as outdated.
 */
function sourceProblem(
  field: StageDetailField,
  sourceInRow: string | undefined,
  isKnown: boolean,
): string | undefined {
  if (sourceInRow === '') {
    return isKnown ? undefined : `you haven't read its source as it is now. ${LOOK_FIRST}`;
  }
  return isStoredSource(field, sourceInRow)
    ? undefined
    : 'belongs to a source text that was not saved';
}

export const saveStageDetails = defineProjectTool({
  name: 'save_stage_details',
  title: 'Save stage details',
  description:
    'Saves the name, gameplay details and description of the stage, in the source language or translated. These are the texts players see before they start the stage. Read them first with get_project, and with its stage_field to see translations: only what you have read is replaced.',
  permission: ['translate', 'context'],
  effect: 'replace',
  needs: 'by-language',
  onWeb: true,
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
    const { known } = scope;
    const rights = overwriteFor(scope.agent, overwrite);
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
      let newestLoss = 0;
      for (const { name, id, language, text, source } of texts) {
        const field = details[id];
        const isSource = language === sourceLanguage;
        const part = stagePart(id, language);
        const before = storedIn(field, language, isSource);
        const knownSince = known.since(STAGE, part, before.text);
        const isSame = isSource ? isStoredSource(field, text) : text === before.text;
        const knowsSource = known.has(STAGE, stagePart(id, sourceLanguage), field.sourceText);
        const problem =
          (isSource ? undefined : sourceProblem(field, source, knowsSource)) ??
          // Nobody else can say whether a source text may go, so there it takes no special key.
          (isSame
            ? undefined
            : keptBecause(
                before,
                part,
                known,
                isSource ? { mayOverwrite: overwrite, becauseOfKey: '' } : rights,
              ));
        if (problem) {
          refused.push([name, `${language}: ${problem}`]);
          continue;
        }
        if (isSame && !before.isOutdated) {
          count.unchanged += 1;
          continue;
        }
        if (isSource) {
          field.sourceText = text;
          field.sourceUpdatedAt = now;
        } else {
          // A text that still fits the changed source only stops being outdated.
          const moduleId = isSame ? field.translations[language]!.moduleId : AGENT_MODULE_ID;
          field.translations[language] = { text, moduleId, timestamp: now };
        }
        if (!isSame) newestLoss = Math.max(newestLoss, Math.min(before.changedAt, knownSince));
        known.wrote(STAGE, part, text);
        count.saved += 1;
        const max = field.maxLength ?? Infinity;
        if (text.length > max) {
          check.push([name, `${language}: ${text.length} characters, ${max} are allowed`]);
        }
      }
      if (count.saved > 0) {
        await scope.backUp(newestLoss);
        await getProjectStore().updateProject(projectId, { stageDetails: details });
      }
    });
    await scope.note('stageDetails', count.saved);

    return {
      saved: count.saved,
      ...(count.unchanged > 0 && { unchanged: count.unchanged }),
      ...(refusedLanguages.length > 0 && { refused_languages: refusedLanguages }),
      ...refusedPart(refused),
      ...(check.length > 0 && { check }),
    };
  },
});
