import { digestsOf, learn } from '../../mcp/knowledge.js';
import { WEB } from '../../mcp/projects.js';
import { ToolError } from '../../mcp/tool-error.js';
import { getWebCopyStore } from '../../storage/registry.js';
import type { ToolAnswer } from '../protocol.js';
import { WebClient, WebError } from './client.js';
import { clientOf, makeCopy, markStale, syncCopy } from './engine.js';

/** Sends the texts of a copy, so a tool that runs in the web version finds them there. */
async function sendTexts(projectId: string): Promise<void> {
  const { unsent = 0 } = (await getWebCopyStore().countTexts()).get(projectId) ?? {};
  if (unsent > 0) await syncCopy(projectId);
}

function readResult(answer: ToolAnswer): unknown {
  if ('error' in answer) throw new ToolError(answer.error);
  return answer.result;
}

/** Has the web version run a tool for a copy, with what the agent knows about the project. */
export async function runToolOnWeb(
  projectId: string,
  tool: string,
  args: Record<string, unknown>,
  agentId: string,
): Promise<unknown> {
  const { client, copy } = await clientOf(projectId);
  await sendTexts(projectId);
  const digests = digestsOf(agentId, projectId);
  const answer = await client.runTool(copy.webId, tool, { args, ...digests });
  learn(agentId, projectId, { own: answer.wrote });
  markStale(projectId);
  return readResult(answer);
}

/** Shows what a file would change in the project of a copy. */
export async function importFileOnWeb(projectId: string, file: Buffer): Promise<unknown> {
  const { client, copy } = await clientOf(projectId);
  await sendTexts(projectId);
  return readResult(await client.importFile(copy.webId, file));
}

/**
 * Creates a project in the web version and fetches a copy. Answers like the tool, with the
 * id of the copy. The project is also there when the copy can't be made.
 */
export async function createProjectOnWeb(args: Record<string, unknown>): Promise<object> {
  const connection = await getWebCopyStore().getConnection();
  if (!connection) throw new WebError('not-connected');
  const answer = await new WebClient(connection).createProject(args);
  const created = readResult(answer) as { id: string };
  try {
    const { projectId } = await makeCopy(connection.address, created.id);
    return { ...created, id: projectId };
  } catch (error) {
    if (!(error instanceof WebError)) throw error;
    const problem = `The project was created, but it couldn't be opened yet: ${error.message}`;
    return { ...created, id: WEB + created.id, problem };
  }
}
