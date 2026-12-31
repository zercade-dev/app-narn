import { isDeepStrictEqual } from 'node:util';
import { projectTargetLanguages, type Project } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { glossarySyncService } from '../../modules/M21-glossary-sync-service.js';
import { getGlossaryStore, getProjectStore } from '../../storage/registry.js';
import { findGlossary } from '../glossaries.js';
import { isSourceLanguage, readLanguageCode, refusedPart, type Refusal } from '../inputs.js';
import { findLanguage } from '../languages.js';
import { projectNameInput } from '../rows.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { ToolError } from '../tool-error.js';

const IS_SOURCE = 'the source language of this project';

/** Why one item of a call was left out. Only a `ToolError` is about the item, others are thrown again. */
function reasonOf(error: unknown): string {
  if (error instanceof ToolError) return error.message;
  throw error;
}

/** The active languages after a call. */
function changeLanguages(
  project: Project,
  toAdd: readonly string[],
  toRemove: readonly string[],
  refused: Refusal[],
): string[] {
  const languages = new Set(project.activeLanguages);
  for (const wanted of toAdd) {
    try {
      const code = readLanguageCode(wanted);
      if (isSourceLanguage(project, code)) refused.push([wanted, IS_SOURCE]);
      else languages.add(code);
    } catch (error) {
      refused.push([wanted, reasonOf(error)]);
    }
  }
  for (const wanted of toRemove) {
    const language = findLanguage(project, wanted);
    if (language) languages.delete(language);
    else if (isSourceLanguage(project, wanted)) refused.push([wanted, IS_SOURCE]);
    else refused.push([wanted, 'not a target language here']);
  }
  return [...languages];
}

/** Switches glossaries and returns those that weren't in the wanted state already. */
async function switchGlossaries(
  { project: { id: projectId }, backUp }: ProjectScope,
  wanted: Readonly<Record<string, boolean>>,
  refused: Refusal[],
): Promise<[name: string, on: boolean][]> {
  const switched: [name: string, on: boolean][] = [];
  for (const [which, on] of Object.entries(wanted)) {
    try {
      const { id, name, enabled } = await findGlossary(projectId, which);
      if ((enabled !== false) === on) continue;
      await backUp();
      await getGlossaryStore().updateGlossary(projectId, id, { enabled: on });
      switched.push([name, on]);
    } catch (error) {
      refused.push([which, reasonOf(error)]);
    }
  }
  if (switched.length > 0) {
    glossarySyncService.syncProject(projectId);
    await glossarySyncService.awaitSync(projectId);
  }
  return switched;
}

export const updateProject = defineProjectTool({
  name: 'update_project',
  title: 'Update a project',
  description:
    'Renames a project, adds or removes languages, and switches glossaries on or off. The official glossaries hold the words the game itself uses. They are off in a new project. Translations of a removed language stay stored.',
  permission: 'manage',
  effect: 'replace',
  heavy: true,
  needs: 'manage',
  onWeb: true,
  input: {
    name: projectNameInput.optional(),
    add_languages: z.array(z.string().max(20)).max(20).default([]),
    remove_languages: z.array(z.string().max(20)).max(20).default([]),
    glossaries: z
      .record(z.string().max(200), z.boolean())
      .default({})
      .describe('{"Name or id": true} switches a glossary on'),
  },
  async run({ name, add_languages, remove_languages, glossaries }, scope) {
    const store = getProjectStore();
    const { id } = scope.project;
    const patchFor = (project: Project, problems: Refusal[]) => {
      const activeLanguages = changeLanguages(project, add_languages, remove_languages, problems);
      const patch = {
        ...(name !== undefined && name !== project.name && { name }),
        ...(!isDeepStrictEqual(activeLanguages, project.activeLanguages) && { activeLanguages }),
      };
      return Object.keys(patch).length > 0 ? patch : undefined;
    };
    if (patchFor(await store.loadProject(id), [])) await scope.backUp();
    // A backup takes a while, and somebody else may have changed the languages meanwhile.
    const refused: Refusal[] = [];
    const before = await store.loadProject(id);
    const patch = patchFor(before, refused);
    const project = patch ? await store.updateProject(id, patch) : before;
    const switched = await switchGlossaries(scope, glossaries, refused);
    await scope.note('settings', Object.keys(patch ?? {}).length + switched.length);
    return {
      name: project.name,
      languages: projectTargetLanguages(project),
      ...(switched.length > 0 && { glossaries: switched }),
      ...refusedPart(refused),
      ...(!patch && switched.length === 0 && { note: 'Nothing changed.' }),
    };
  },
});
