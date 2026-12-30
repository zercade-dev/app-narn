import {
  can,
  projectTargetLanguages,
  type Project,
  type ProjectAccess,
  type StringEntry,
} from '@zercade-dev/narn-shared';
import { getStringStore } from '../storage/registry.js';
import { ToolError } from './tool-error.js';

/** The target languages of a project that this person may write. */
export function writableLanguages(project: Project, access: ProjectAccess): string[] {
  return projectTargetLanguages(project).filter((language) =>
    can(access, { type: 'write-language', language }),
  );
}

/** The target language somebody means, as the project spells it. */
export function findLanguage(project: Project, wanted: string): string | undefined {
  const code = wanted.trim().toLowerCase();
  return projectTargetLanguages(project).find((target) => target.toLowerCase() === code);
}

/** The wanted languages as the project spells them. An unknown one is an error that names the others. */
export function pickLanguages(project: Project, wanted: readonly string[]): string[] {
  const picked = wanted.map((language) => {
    const match = findLanguage(project, language);
    if (match === undefined) {
      const list = projectTargetLanguages(project).join(', ') || 'none yet';
      throw new ToolError(
        `"${language}" isn't a target language of this project. It has: ${list}.`,
      );
    }
    return match;
  });
  return [...new Set(picked)];
}

/** Up to this many languages are shown without being asked for. */
const FEW = 3;

/**
 * The languages whose texts an answer shows: the wanted ones, or all of a small
 * project. In a big one an agent has to choose, or the answer gets too long.
 */
export function shownLanguages(project: Project, wanted: readonly string[] | undefined): string[] {
  if (wanted) return pickLanguages(project, wanted);
  const targets = projectTargetLanguages(project);
  return targets.length <= FEW ? targets : [];
}

/**
 * All strings of a project, at least with their translations into these
 * languages. The database takes longer to pick out many languages than to read
 * all of them.
 */
export function loadStrings(
  project: Project,
  languages: readonly string[],
): Promise<StringEntry[]> {
  const store = getStringStore();
  const isFew = languages.length <= projectTargetLanguages(project).length / 3;
  return isFew ? store.loadLanguages(project.id, languages) : store.load(project.id);
}
