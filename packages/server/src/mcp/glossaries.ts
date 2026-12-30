import {
  isComplete,
  projectTargetLanguages,
  type GlossarySummary,
  type GlossaryTerm,
  type Project,
} from '@zercade-dev/narn-shared';
import { getGlossaryStore } from '../storage/registry.js';
import { ToolError } from './tool-error.js';

/** The glossary an agent means by id or name. An unknown one is an error that names the others. */
export async function findGlossary(projectId: string, wanted: string): Promise<GlossarySummary> {
  const all = await getGlossaryStore().listGlossaries(projectId);
  const name = wanted.trim().toLowerCase();
  const byId = all.find((one) => one.id === wanted.trim());
  const byName = all.filter((one) => one.name.trim().toLowerCase() === name);
  const found = byId ?? (byName.length === 1 ? byName[0] : undefined);
  if (found) return found;
  if (byName.length > 1) {
    const ids = byName.map((one) => one.id).join(', ');
    throw new ToolError(`Several glossaries are called "${wanted}". Use an id: ${ids}.`);
  }
  const names = all.map((one) => one.name).join(', ');
  throw new ToolError(`There is no glossary "${wanted}". There are: ${names}.`);
}

/**
 * The terms of a glossary that NARN uses. It ignores terms of an official one
 * that aren't translated into all languages of the project.
 */
export async function usableTerms(project: Project, glossaryId: string): Promise<GlossaryTerm[]> {
  const { readOnly, terms } = await getGlossaryStore().getGlossary(project.id, glossaryId);
  const targets = projectTargetLanguages(project);
  return terms.filter((term) => !readOnly || term.constant || isComplete(term, targets));
}
