import { projectTargetLanguages } from '@zercade-dev/narn-shared';
import { getProjectStore } from '../../storage/registry.js';
import { table } from '../table.js';
import { defineTool } from '../tool.js';

export const listProjects = defineTool({
  name: 'list_projects',
  title: 'List projects',
  description:
    'Start here. Lists the projects you can open: id, name, source language and target languages.',
  permission: 'read',
  effect: 'read',
  input: {},
  async run() {
    return table(await getProjectStore().listProjects(), {
      id: ({ id }) => id,
      name: ({ name }) => name,
      source: ({ sourceLanguage }) => sourceLanguage,
      targets: projectTargetLanguages,
    });
  },
});
