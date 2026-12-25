import type { Project } from '@zercade-dev/narn-shared';
import { getProjectStore } from '../storage/registry.js';
import { ToolError } from './tool-error.js';

/** The projects that fit best: by id, by exact name or by an unmistakable start of the id. */
function matching(wanted: string, projects: readonly Project[]): Project[] {
  const name = wanted.trim().toLowerCase();
  const ways = [
    (project: Project) => project.id === wanted,
    (project: Project) => project.name.trim().toLowerCase() === name,
    (project: Project) => name.length >= 4 && project.id.startsWith(name),
  ];
  return ways.map((fits) => projects.filter(fits)).find((found) => found.length > 0) ?? [];
}

/** Finds the project an agent means. */
export async function findProject(wanted: string): Promise<Project> {
  const matches = matching(wanted, await getProjectStore().listProjects());
  const [match, ...others] = matches;
  if (!match) {
    throw new ToolError(`There is no project "${wanted}" you could open. Call list_projects.`);
  }
  if (others.length > 0) {
    const ids = matches.map(({ id }) => id).join(', ');
    throw new ToolError(`"${wanted}" fits several projects: ${ids}. Use the id.`);
  }
  return match;
}
