import type { McpTool } from '../tool.js';
import { getProject } from './get-project.js';
import { getWork } from './get-work.js';
import { listProjects } from './list-projects.js';
import { saveTranslations } from './save-translations.js';
import { searchStrings } from './search-strings.js';

/** Every tool there is. */
export const TOOLS: readonly McpTool[] = [
  listProjects,
  getProject,
  getWork,
  saveTranslations,
  searchStrings,
];
