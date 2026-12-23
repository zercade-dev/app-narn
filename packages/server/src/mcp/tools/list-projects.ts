import { projectTargetLanguages } from '@zercade-dev/narn-shared';
import { getMemberStore } from '../../storage/registry.js';
import { listAgentProjects } from '../projects.js';
import { table } from '../table.js';
import { defineTool } from '../tool.js';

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
    return table(projects, {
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
  },
});
