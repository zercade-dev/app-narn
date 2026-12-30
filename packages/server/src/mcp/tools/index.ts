import type { McpTool, ProjectTool } from '../tool.js';
import { createProject } from './create-project.js';
import { exportStrings } from './export-strings.js';
import { getGlossary } from './get-glossary.js';
import { getProject } from './get-project.js';
import { getWork } from './get-work.js';
import { importStrings } from './import-strings.js';
import { listProjects } from './list-projects.js';
import { resolveConflicts } from './resolve-conflicts.js';
import { reviewTranslations } from './review-translations.js';
import { saveContext } from './save-context.js';
import { saveGlossaryTerms } from './save-glossary-terms.js';
import { saveStageDetails } from './save-stage-details.js';
import { saveTranslations } from './save-translations.js';
import { searchStrings } from './search-strings.js';
import { syncProject } from './sync-project.js';
import { updateProject } from './update-project.js';

/** Every tool there is. */
export const TOOLS: readonly McpTool[] = [
  listProjects,
  getProject,
  getWork,
  saveTranslations,
  searchStrings,
  getGlossary,
  saveGlossaryTerms,
  saveContext,
  saveStageDetails,
  reviewTranslations,
  createProject,
  updateProject,
  importStrings,
  exportStrings,
  syncProject,
  resolveConflicts,
];

/** The tools that the web version carries out for a copy. */
export const WEB_TOOLS: ReadonlyMap<string, ProjectTool> = new Map(
  TOOLS.filter((tool): tool is ProjectTool => 'onWeb' in tool && tool.onWeb === true).map(
    (tool) => [tool.name, tool],
  ),
);
