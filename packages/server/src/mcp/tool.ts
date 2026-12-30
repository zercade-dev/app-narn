import type { CallToolResult, McpServer, ToolAnnotations } from '@modelcontextprotocol/server';
import type {
  AgentChange,
  ApiKeyPermission,
  Project,
  ProjectAccess,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { assertProjectAccess } from '../middleware/authz.js';
import { logger } from '../modules/M15-console-logger.js';
import { noteAgentChange } from '../services/agent-runs.js';
import { ForbiddenError } from '../types/errors.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import type { AgentContext } from './agent.js';
import { backUpBeforeChange } from './backup.js';
import { knowledgeOf, type Knowledge } from './knowledge.js';
import { findProject } from './projects.js';
import { ToolError } from './tool-error.js';

type Shape = z.ZodRawShape;
type Args<S extends Shape> = z.infer<z.ZodObject<S>>;
type ToolPermission = 'read' | ApiKeyPermission;

/**
 * What the person whose agent calls must be allowed to do in the project. With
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
  /** What the agent must be allowed to do. In a list, one of them is enough. */
  permission: ToolPermission | readonly ApiKeyPermission[];
  /**
   * `replace` if what a person wrote may be gone afterwards and only a backup brings it back.
   * Programs may ask the person before every such call. Translations have a history, and
   * Activity can revert what an agent did to them, so `write` is enough for these.
   */
  effect: 'read' | 'write' | 'replace';
  /** Reads or rewrites a whole project. Each person gets one such call at a time. */
  heavy?: boolean | ((args: Args<S>) => boolean);
  /** Arguments that are wrong or not in here are an error for the agent. */
  input: S;
}

export interface McpTool {
  name: string;
  permissions: readonly ToolPermission[];
  /** `none` for tools that work on no particular project. */
  projectNeed: ProjectNeed | 'none';
  addTo(server: McpServer, agent: AgentContext): void;
}

const ANNOTATIONS: Record<ToolText<Shape>['effect'], ToolAnnotations> = {
  read: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  write: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  replace: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

const heavyWork = new KeyedAsyncLock();

/** Heavy work of one person, one piece after another. */
export const runHeavy = <T>(userId: string, work: () => Promise<T>): Promise<T> =>
  heavyWork.withLock(userId, work);

/** What an agent is told about a failure. Anything unexpected only goes to the log. */
export function explain(tool: string, err: unknown): string {
  if (err instanceof ToolError) return err.message;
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
  def: ToolText<S> & { run(args: Args<S>, agent: AgentContext): Promise<unknown> },
): McpTool {
  const run = (args: Args<S>, agent: AgentContext) => def.run(args, agent);
  return register(def, 'none', run);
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
  /**
   * Shows in Activity what the tool has changed besides translations. Call it once that
   * is saved. Texts and approvals are noted by `agent-runs.ts` itself.
   */
  note(what: AgentChange, count: number): Promise<void>;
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
    known: knowledgeOf(agent.id, project.id),
    backUp: (newestLoss) => backUpBeforeChange(project.id, agent.userId, newestLoss),
    note: (what, count) => noteAgentChange(project.id, agent, what, count),
  };
}

/**
 * A tool for one project. Adds the `project` argument, and only calls `run` when
 * the agent may open that project and the person has the access it needs.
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
  const capability = { type: needs === 'manage' ? 'manage' : 'read' } as const;
  return register({ ...def, input, heavy }, needs, async (args, agent) => {
    const { project: wanted, ...others } = args as { project: string };
    const project = await findProject(wanted);
    const access = await assertProjectAccess(project.id, capability);
    return def.run(others as Args<S>, projectScope(agent, project, access));
  });
}

function register<S extends Shape>(
  def: ToolText<S>,
  projectNeed: McpTool['projectNeed'],
  run: (args: Args<S>, agent: AgentContext) => Promise<unknown>,
): McpTool {
  const { name, title, description, permission, heavy = false } = def;
  return {
    name,
    permissions: typeof permission === 'string' ? [permission] : permission,
    projectNeed,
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
          const isHeavy = typeof heavy === 'function' ? heavy(args as Args<S>) : heavy;
          const work = () => run(args as Args<S>, agent);
          return answer(name, () => (isHeavy ? runHeavy(agent.userId, work) : work()));
        },
      );
    },
  };
}
