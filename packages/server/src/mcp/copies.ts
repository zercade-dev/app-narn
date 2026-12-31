import type { Project } from '@zercade-dev/narn-shared';
import { getProjectStore, getWebCopyStore } from '../storage/registry.js';
import type { WebCopy } from '../storage/types.js';
import { messageOf } from '../sync/local/client.js';
import { problemOf, refreshCopy } from '../sync/local/engine.js';
import { ProjectNotFoundError } from '../types/errors.js';

export const copyOf = (projectId: string): Promise<WebCopy | null> =>
  getWebCopyStore().getCopy(projectId);

/** A copy and its project, with `refresh` after a look at the web version. */
export async function newestVersion(
  projectId: string,
  { refresh }: { refresh: boolean },
): Promise<{ project: Project; copy: WebCopy }> {
  if (refresh) await refreshCopy(projectId);
  const copy = await copyOf(projectId);
  if (!copy) throw new ProjectNotFoundError(projectId);
  return { project: await getProjectStore().loadProject(projectId), copy };
}

/** What an agent has to know about a copy, if there is anything. */
export async function noteAbout(projectId: string): Promise<string | undefined> {
  const problem = problemOf(projectId);
  const { setAside = 0 } = (await getWebCopyStore().countTexts()).get(projectId) ?? {};
  const notes = [
    problem &&
      `The last sync with the web version failed: ${messageOf(problem)} What you save stays on this computer until it works again, and changes of others are missing here.`,
    setAside > 0 &&
      `Texts in conflict with the web version: ${setAside}. sync_project lists them, the person decides.`,
  ];
  return notes.filter(Boolean).join('\n') || undefined;
}
