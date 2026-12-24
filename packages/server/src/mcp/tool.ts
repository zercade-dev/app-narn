import type { CallToolResult, McpServer, ToolAnnotations } from '@modelcontextprotocol/server';
import type { ApiKeyPermission, Project, ProjectAccess } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { assertProjectAccess } from '../middleware/authz.js';
import { logger } from '../modules/M15-console-logger.js';
import { ForbiddenError } from '../types/errors.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import type { AgentContext } from './agent.js';
import { backUpBeforeChange } from './backup.js';
import { knowledgeOf, type Knowledge } from './knowledge.js';
import { findProject } from './projects.js';
import { checkKeyStillWorks, SignInError } from './sign-in.js';
import { ToolError } from './tool-error.js';

type Shape = z.ZodRawShape;
type Args<S extends Shape> = z.infer<z.ZodObject<S>>;
type ToolPermission = 'read' | ApiKeyPermission;

/**
 * What the person behind the key must be allowed to do in the project. With
 * `by-language` the tool itself checks which languages they may write, because
 * only it knows which ones a call touches.
 */
export type ProjectNeed = 'read' | 'manage' | 'by-language';

interface ToolText<S extends Shape> {
  /** Verb first. Agents and permission rules refer to it, so it can't change later. */
  name: string;
  title: string;
  /** When to use the tool and what comes back. */
  description: string;
  /** What the key must allow. In a list, one of them is enough. */
  permission: ToolPermission | readonly ApiKeyPermission[];
  effect: 'read' | 'write' | 'delete';
  /** Reads or rewrites a whole project. Each person gets one such call at a time. */
  heavy?: boolean | ((args: Args<S>) => boolean);
  input: S;
}

export interface McpTool {
  name: string;
  permissions: readonly ToolPermission[];
  /** `none` for tools that work on no particular project. */
  projectNeed: ProjectNeed | 'none';
  /** Not for keys that are limited to chosen projects. */
  allProjectsOnly: boolean;
  addTo(server: McpServer, agent: AgentContext): void;
}

const ANNOTATIONS: Record<ToolText<Shape>['effect'], ToolAnnotations> = {
  read: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  write: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  delete: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

const heavyWork = new KeyedAsyncLock();

/** Heavy work of one person, one piece after another. */
export const runHeavy = <T>(userId: string, work: () => Promise<T>): Promise<T> =>
  heavyWork.withLock(userId, work);

/**
 * How many calls of one person can be under way, which is more than all their
 * subagents need. Each keeps what it carries in memory until it is done.
 */
const MAX_OPEN_CALLS = 60;
const openCalls = new Map<string, number>();

async function asOpenCall<T>(userId: string, work: () => Promise<T>): Promise<T> {
  const open = openCalls.get(userId) ?? 0;
  if (open >= MAX_OPEN_CALLS) {
    throw new ToolError(
      'Too many calls at the same time. Wait for some answers, then send this one again.',
    );
  }
  openCalls.set(userId, open + 1);
  try {
    return await work();
  } finally {
    const left = openCalls.get(userId)! - 1;
    if (left > 0) openCalls.set(userId, left);
    else openCalls.delete(userId);
  }
}

export function mayUse(tool: McpTool, agent: AgentContext): boolean {
  if (tool.allProjectsOnly && agent.projectIds) return false;
  return tool.permissions.some((one) => one === 'read' || agent.permissions.has(one));
}

/** What an agent is told about a failure. Anything unexpected only goes to the log. */
export function explain(tool: string, err: unknown): string {
  if (err instanceof ToolError || err instanceof SignInError) return err.message;
  if (err instanceof ForbiddenError) {
    const language = /^(?:write-language|review-manual):(.+)$/.exec(err.capability)?.[1];
    return language === undefined
      ? 'Only the owner of this project can do this.'
      : `You can't write "${language}" in this project.`;
  }
  const { statusCode, message } = err as { statusCode?: number; message?: string };
  if (statusCode !== undefined && statusCode < 500 && message) return message;
  logger.error('mcp:tool-failed', { tool, message: message ?? String(err) });
  return 'Something went wrong in NARN and nothing more is known. Try once more, then tell the person.';
}

async function answer(tool: string, work: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await work();
    const text = typeof result === 'string' ? result : JSON.stringify(result);
    return { content: [{ type: 'text', text }] };
  } catch (err) {
    return { isError: true, content: [{ type: 'text', text: explain(tool, err) }] };
  }
}

/** A tool that works on no particular project. */
export function defineTool<S extends Shape>(
  def: ToolText<S> & {
    allProjectsOnly?: boolean;
    run(args: Args<S>, agent: AgentContext): Promise<unknown>;
  },
): McpTool {
  const { allProjectsOnly = false } = def;
  return register(def, { projectNeed: 'none', allProjectsOnly }, def.run);
}

export interface ProjectScope {
  agent: AgentContext;
  project: Project;
  access: ProjectAccess;
  /** What the agent has read and written in this project. */
  known: Knowledge;
  /**
   * Makes sure there is a recent backup and answers when it was made. For changes
   * that reverting an agent's run doesn't undo. Call it right before the first
   * one, once it's clear that there is something to save. `newestLoss` is when
   * somebody else last changed anything that is about to be replaced.
   */
  backUp(newestLoss?: number): Promise<string>;
}

/** The scope of a call or a link, once `access` has been checked. */
export function projectScope(
  agent: AgentContext,
  project: Project,
  access: ProjectAccess,
): ProjectScope {
  return {
    agent,
    project,
    access,
    known: knowledgeOf(agent.keyId, project.id),
    backUp: (newestLoss) => backUpBeforeChange(project.id, agent.userId, newestLoss),
  };
}

/**
 * A tool for one project. Adds the `project` argument, and only calls `run`
 * when the key covers that project and the person has the access it needs.
 */
export function defineProjectTool<S extends Shape>(
  def: ToolText<S> & {
    needs: ProjectNeed;
    run(args: Args<S>, scope: ProjectScope): Promise<unknown>;
  },
): McpTool {
  const input = {
    project: z.string().min(1).max(200).describe('Project id or exact name'),
    ...def.input,
  };
  const { needs } = def;
  const heavy = def.heavy as ToolText<typeof input>['heavy'];
  const traits = { projectNeed: needs, allProjectsOnly: false };
  return register({ ...def, input, heavy }, traits, async (args, agent) => {
    const project = await findProject((args as { project: string }).project, agent);
    const access = await assertProjectAccess(project.id, {
      type: needs === 'manage' ? 'manage' : 'read',
    });
    return def.run(args as unknown as Args<S>, projectScope(agent, project, access));
  });
}

function register<S extends Shape>(
  def: ToolText<S>,
  traits: Pick<McpTool, 'projectNeed' | 'allProjectsOnly'>,
  run: (args: Args<S>, agent: AgentContext) => Promise<unknown>,
): McpTool {
  const { name, title, description, permission, heavy = false } = def;
  return {
    name,
    permissions: typeof permission === 'string' ? [permission] : permission,
    ...traits,
    addTo(server, agent) {
      server.registerTool(
        name,
        {
          title,
          description,
          inputSchema: z.strictObject(def.input),
          annotations: ANNOTATIONS[def.effect],
        },
        (args) => {
          const { userId, keyId } = agent;
          const isHeavy = typeof heavy === 'function' ? heavy(args as Args<S>) : heavy;
          const work = async () => {
            // The key may have ended while the call waited for its turn or for its last bytes.
            await checkKeyStillWorks(keyId);
            return run(args as Args<S>, agent);
          };
          return answer(name, () =>
            asOpenCall(userId, () => (isHeavy ? runHeavy(userId, work) : work())),
          );
        },
      );
    },
  };
}
