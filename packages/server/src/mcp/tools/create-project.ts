import { z } from 'zod';
import { createNewProject } from '../../services/new-project.js';
import { getProjectStore } from '../../storage/registry.js';
import { createProjectOnWeb } from '../../sync/local/web-tools.js';
import { readLanguageCode } from '../inputs.js';
import { projectNameInput } from '../rows.js';
import { ToolError } from '../tool-error.js';
import { defineTool } from '../tool.js';

async function hasProject(name: string): Promise<boolean> {
  const plain = (text: string) => text.trim().toLowerCase();
  const projects = await getProjectStore().listProjects();
  return projects.some((project) => plain(project.name) === plain(name));
}

export const createProject = defineTool({
  name: 'create_project',
  title: 'Create a project',
  description:
    'Creates an empty project. Then bring in the strings with import_strings. Language codes look like en, es, pt-br, zh-hans.',
  permission: 'manage',
  effect: 'write',
  allProjectsOnly: true,
  input: {
    name: projectNameInput,
    source_language: z.string().max(20),
    languages: z.array(z.string().max(20)).max(20).describe('Languages to translate into'),
    on_web: z
      .boolean()
      .default(false)
      .describe('Creates it in the web version the person has connected, to share it with others'),
    same_name: z
      .boolean()
      .default(false)
      .describe('Creates it even if there is a project with this name'),
  },
  async run({ on_web: isOnWeb, ...wanted }) {
    if (isOnWeb) return createProjectOnWeb(wanted);
    const { name, source_language, languages, same_name: mayHaveSameName } = wanted;
    const sourceLanguage = readLanguageCode(source_language);
    const targets = new Set(languages.map(readLanguageCode));
    targets.delete(sourceLanguage);
    // An agent also asks again when the answer didn't reach it.
    if (!mayHaveSameName && (await hasProject(name))) {
      throw new ToolError(
        `There is a project "${name}" already, so nothing was created. Use that one, or set same_name if the person wants another.`,
      );
    }
    const project = await createNewProject({ name, sourceLanguage, activeLanguages: [...targets] });
    return {
      id: project.id,
      name: project.name,
      note: 'The project has no strings yet, import_strings brings them in. The official glossaries hold the words the game itself uses. They are off: get_project lists them, update_project switches them on.',
    };
  },
});
