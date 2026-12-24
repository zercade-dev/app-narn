import type { McpTool } from '../tool.js';
import { listProjects } from './list-projects.js';

/** Every tool there is. */
export const TOOLS: readonly McpTool[] = [listProjects];
