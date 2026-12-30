import type { Project, WebProblem } from '@zercade-dev/narn-shared';
import { getProjectStore, getWebCopyStore } from '../storage/registry.js';
import type { WebConnection, WebCopy } from '../storage/types.js';
import { checkConnection, projectsWithoutCopy, type WebProject } from '../sync/local/connection.js';
import { makeCopy } from '../sync/local/engine.js';
import { ToolError } from './tool-error.js';

/** What stands before the id of a project in the web version. */
export const WEB = 'web:';

/** A project on this computer. */
interface HereProject {
  id: string;
  name: string;
  project: Project;
  copy?: WebCopy;
}

async function projectsHere(): Promise<HereProject[]> {
  const copies = await getWebCopyStore().listCopies();
  const projects = await getProjectStore().listProjects();
  return projects.map((project) => {
    const { id, name } = project;
    return { id, name, project, copy: copies.find(({ projectId }) => projectId === id) };
  });
}

const projectsOnWeb = async (connection: WebConnection) =>
  (await projectsWithoutCopy(connection)).map((there) => ({
    id: WEB + there.id,
    name: there.name,
    there,
  }));

/**
 * All projects an agent can open: those on this computer, and those of the web version
 * that have no copy here yet. `problem` tells why there may be more of these.
 */
export async function listAllProjects(): Promise<{
  here: HereProject[];
  onWeb: { id: string; there: WebProject }[];
  problem?: WebProblem;
}> {
  const checked = await checkConnection();
  const here = await projectsHere();
  if (!checked) return { here, onWeb: [] };
  const { connection, problem } = checked;
  return { here, onWeb: await projectsOnWeb(connection), ...(problem && { problem }) };
}

/** The projects that fit best: by id, by exact name or by an unmistakable start of the id. */
function matching<T extends { id: string; name: string }>(
  wanted: string,
  projects: readonly T[],
  isAlso: (project: T) => boolean = () => false,
): T[] {
  const name = wanted.trim().toLowerCase();
  const ways = [
    (project: T) => project.id === wanted || isAlso(project),
    (project: T) => project.name.trim().toLowerCase() === name,
    (project: T) => name.length >= 4 && project.id.startsWith(name),
  ];
  return ways.map((fits) => projects.filter(fits)).find((found) => found.length > 0) ?? [];
}

/** Finds the project an agent means. One of the web version gets a copy here on the way. */
export async function findProject(wanted: string): Promise<Project> {
  const here = await projectsHere();
  const find = async (connection: WebConnection | null | undefined) =>
    matching(
      wanted,
      [...here, ...(connection ? await projectsOnWeb(connection) : [])],
      // A copy still goes by the id it was listed with before there was one.
      (one) =>
        'copy' in one &&
        one.copy?.address === connection?.address &&
        WEB + one.copy?.webId === wanted,
    );
  const known = await getWebCopyStore().getConnection();
  let matches = await find(known);
  if (matches.length === 0 && known) matches = await find((await checkConnection())?.connection);

  const [match, ...others] = matches;
  if (!match) {
    throw new ToolError(`There is no project "${wanted}" you could open. Call list_projects.`);
  }
  if (others.length > 0) {
    const ids = matches.map(({ id }) => id).join(', ');
    throw new ToolError(`"${wanted}" fits several projects: ${ids}. Use the id.`);
  }
  if ('project' in match) return match.project;
  const { projectId } = await makeCopy(known!.address, match.there.id);
  return getProjectStore().loadProject(projectId);
}
