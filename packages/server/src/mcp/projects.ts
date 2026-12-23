import type { Project } from '@zercade-dev/narn-shared';
import { getProjectStore } from '../storage/registry.js';
import type { AgentContext } from './agent.js';
import { ToolError } from './tool-error.js';

/** The projects this key covers and its owner can open. */
export async function listAgentProjects(agent: AgentContext): Promise<Project[]> {
  const projects = await getProjectStore().listProjects();
  return projects.filter((project) => agent.projectIds?.has(project.id) ?? true);
}

/** Finds a project by its id, its exact name or an unmistakable start of its id. */
export async function findProject(wanted: string, agent: AgentContext): Promise<Project> {
  const projects = await listAgentProjects(agent);
  const name = wanted.trim().toLowerCase();
  const matches =
    [
      projects.filter((project) => project.id === wanted),
      projects.filter((project) => project.name.trim().toLowerCase() === name),
      projects.filter((project) => name.length >= 4 && project.id.startsWith(name)),
    ].find((found) => found.length > 0) ?? [];
  if (matches.length === 1) return matches[0]!;
  if (matches.length === 0) {
    throw new ToolError(`This key can't open a project "${wanted}". Call list_projects.`);
  }
  const ids = matches.map((project) => project.id).join(', ');
  throw new ToolError(`"${wanted}" fits several projects: ${ids}. Use the id.`);
}
