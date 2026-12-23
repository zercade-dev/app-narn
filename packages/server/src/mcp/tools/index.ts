import type { McpTool } from '../tool.js';
import { listProjects } from './list-projects.js';

/** Every tool there is. A key only gets the ones its permissions allow. */
export const TOOLS: readonly McpTool[] = [listProjects];
