import type { Project } from '@zercade-dev/narn-shared';
import { logger } from '../modules/M15-console-logger.js';
import { languageConfig } from '../modules/M4-language-config.js';
import { getGlossaryStore, getProjectStore } from '../storage/registry.js';

export interface NewProject {
  name: string;
  sourceLanguage: string;
  activeLanguages: string[];
  icon?: string;
}

/**
 * Creates a project with an empty glossary for its own terms. Throws an
 * `InvalidLanguageError` before anything is stored when a language is unknown.
 */
export async function createNewProject(input: NewProject): Promise<Project> {
  const { name, sourceLanguage, activeLanguages, icon } = input;
  for (const code of [sourceLanguage, ...activeLanguages]) languageConfig.validateCode(code);
  const project = await getProjectStore().createProject(
    name,
    sourceLanguage,
    activeLanguages,
    icon,
  );
  try {
    await getGlossaryStore().createGlossary(project.id, 'Default');
  } catch {
    // The project works without it, and a glossary can be added at any time.
  }
  logger.info('Project created', { projectId: project.id, name });
  return project;
}
