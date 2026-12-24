import { randomBytes } from 'node:crypto';
import { ToolError } from './tool-error.js';
import type { ProjectScope } from './tool.js';

const LIFETIME_MS = 10 * 60_000;
const MAX_PER_PERSON = 3;
const MAX_BYTES = 200 * 1024 * 1024;

interface WaitingFile {
  id: string;
  userId: string;
  agentId: string;
  projectId: string;
  packed: Buffer;
  /** Stands for the strings the agent was told are missing in the file. */
  missing: string;
  endsAt: number;
}

/** Files an agent has seen the effect of and may import now, the oldest first. Lost on a restart. */
let files: WaitingFile[] = [];

const isFor = ({ agentId, projectId }: WaitingFile, { agent, project }: ProjectScope) =>
  agentId === agent.id && projectId === project.id;

/**
 * Keeps a packed file for its import and returns the id for that. It replaces the
 * one from the same agent for the same project, and the oldest of the person if
 * there is no room for one more. Files of other people never have to go.
 */
export function keepFile(
  { packed, missing }: Pick<WaitingFile, 'packed' | 'missing'>,
  scope: ProjectScope,
): string {
  const now = Date.now();
  const { userId, id: agentId } = scope.agent;
  const others = files.filter((file) => file.endsAt > now && !isFor(file, scope));
  const ofPerson = others.filter((file) => file.userId === userId);
  const oldest = ofPerson.length < MAX_PER_PERSON ? undefined : ofPerson[0];
  const staying = others.filter((file) => file !== oldest);
  const bytes = staying.reduce((sum, file) => sum + file.packed.length, packed.length);
  if (bytes > MAX_BYTES) {
    throw new ToolError(
      'Too many big files are waiting for their import, so this one was not kept. Send it again in 10 minutes.',
    );
  }
  const id = randomBytes(6).toString('hex');
  const file = {
    id,
    userId,
    agentId,
    projectId: scope.project.id,
    packed,
    missing,
    endsAt: now + LIFETIME_MS,
  };
  files = [...staying, file];
  setTimeout(() => forgetFile(id), LIFETIME_MS).unref();
  return id;
}

/** The file with this id, if it still waits and is meant for this agent and project. */
export function waitingFile(id: string, scope: ProjectScope): WaitingFile | undefined {
  return files.find((one) => one.id === id && isFor(one, scope) && one.endsAt > Date.now());
}

export function forgetFile(id: string): void {
  files = files.filter((file) => file.id !== id);
}
