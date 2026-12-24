import { projectTargetLanguages } from '@zercade-dev/narn-shared';
import { getMemberStore } from '../../storage/registry.js';
import { listAgentProjects } from '../projects.js';
import { table } from '../table.js';
import { defineTool } from '../tool.js';

/** An agent mentions the end of its key when it is this close. */
const SOON_MS = 7 * 24 * 60 * 60_000;

export const listProjects = defineTool({
  name: 'list_projects',
  title: 'List projects',
  description:
    'Start here. Lists the projects this key can open: id, name, source language, target languages, and which of those languages you may write when the project belongs to someone else.',
  permission: 'read',
  effect: 'read',
  input: {},
  async run(_args, agent) {
    const projects = await listAgentProjects(agent);
    const shared = new Map(
      (await getMemberStore().listMyMemberships())
        .filter((member) => member.role === 'collaborator')
        .map((member) => [member.projectId, member.writableLanguages]),
    );
    const list = table(projects, {
      id: (project) => project.id,
      name: (project) => project.name,
      source: (project) => project.sourceLanguage,
      targets: (project) => projectTargetLanguages(project),
      you_may_write: (project) => {
        const languages = shared.get(project.id);
        if (!languages) return undefined;
        return languages.length > 0 ? languages : 'nothing';
      },
    });
    if (agent.keyEndsAt.getTime() - Date.now() > SOON_MS) return list;
    const day = agent.keyEndsAt.toISOString().slice(0, 10);
    const note = `This API key stops working on ${day}. Tell the person that they can extend it in NARN under "Connect an agent".`;
    return { ...list, note };
  },
});
