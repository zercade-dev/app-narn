import { projectTargetLanguages } from '@zercade-dev/narn-shared';
import { messageOf } from '../../sync/local/client.js';
import type { CopyAccess } from '../../sync/protocol.js';
import { listAllProjects } from '../projects.js';
import { table } from '../table.js';
import { defineTool } from '../tool.js';

interface Listed {
  id: string;
  name: string;
  source: string;
  targets: string[];
  /** Set for projects of the web version. */
  access?: CopyAccess;
  isHere: boolean;
}

/** What may be written, unless it's everything. */
function writableIn({ targets, access }: Listed): string | string[] | undefined {
  if (!access || targets.every((language) => access.writable.includes(language))) return undefined;
  return access.writable.length > 0 ? access.writable : 'nothing';
}

export const listProjects = defineTool({
  name: 'list_projects',
  title: 'List projects',
  description:
    'Start here. Lists the projects you can open: id, name, source language, target languages, and which of those you may write if not all. web marks projects of the web version, which others may be working on too. You work on a copy of them on this computer, and NARN keeps both the same. "no copy yet" means that it is made when you first use the project.',
  permission: 'read',
  effect: 'read',
  input: {},
  async run() {
    const { here, onWeb, problem } = await listAllProjects();
    const projects: Listed[] = [
      ...here.map(({ project, copy }) => ({
        id: project.id,
        name: project.name,
        source: project.sourceLanguage,
        targets: projectTargetLanguages(project),
        access: copy?.access,
        isHere: true,
      })),
      ...onWeb.map(({ id, there }) => ({
        id,
        name: there.name,
        source: there.sourceLanguage,
        targets: there.languages,
        access: there.access,
        isHere: false,
      })),
    ];
    return {
      ...table(projects, {
        id: ({ id }) => id,
        name: ({ name }) => name,
        source: ({ source }) => source,
        targets: ({ targets }) => targets,
        you_may_write: writableIn,
        web: ({ access, isHere }) => access && (isHere ? 'yes' : 'no copy yet'),
      }),
      ...(problem && {
        note: `${messageOf(problem)} Projects of the web version may be missing or out of date.`,
      }),
    };
  },
});
