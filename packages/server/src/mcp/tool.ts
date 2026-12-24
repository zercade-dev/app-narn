import type { CallToolResult, McpServer, ToolAnnotations } from '@modelcontextprotocol/server';
import {
  can,
  type AgentChange,
  type ApiKeyPermission,
  type Project,
  type ProjectAccess,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { assertProjectAccess } from '../middleware/authz.js';
import { logger } from '../modules/M15-console-logger.js';
import { noteAgentChange } from '../services/agent-runs.js';
import type { WebCopy } from '../storage/types.js';
import { WebError } from '../sync/local/client.js';
import { runToolOnWeb } from '../sync/local/web-tools.js';
import { ForbiddenError } from '../types/errors.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import type { AgentContext } from './agent.js';
import { backUpBeforeChange } from './backup.js';
import { copyOf, newestVersion, noteAbout } from './copies.js';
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
  /** Not for agents that are limited to chosen projects. */
  allProjectsOnly: boolean;
  addTo(server: McpServer, agent: AgentContext): void;
}

/** A tool without a project that the web version also runs for a NARN on somebody's computer. */
export interface PlainTool extends McpTool {
  /** Runs it for `agent`, which must be allowed to use it. `args` aren't checked yet. */
  runFor(args: unknown, agent: AgentContext): Promise<unknown>;
}

/** The same for a tool that works on one project. */
export interface ProjectTool extends McpTool {
  /** Whether the web version runs it for a copy, because it changes more than translations. */
  onWeb: boolean;
  /** Runs it in `scope`. `args` come without the project and aren't checked yet. */
  runIn(args: unknown, scope: ProjectScope): Promise<unknown>;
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

/** Tells an agent what its NARN API key is missing for a tool of the web version. */
export function assertMayUse({ permissions, allProjectsOnly }: McpTool, agent: AgentContext): void {
  const isLimited = allProjectsOnly && agent.projectIds !== null;
  const isAllowed = permissions.some((one) => one === 'read' || agent.permissions.has(one));
  if (isAllowed && !isLimited) return;
  const problem = isLimited
    ? 'only opens chosen projects'
    : `lacks the permission "${permissions.join('" or "')}"`;
  throw new ToolError(
    `The NARN API key ${problem}. The person can create another one in the web version.`,
  );
}

/** What an agent is told about a failure. Anything unexpected only goes to the log. */
export function explain(tool: string, err: unknown): string {
  if (err instanceof ToolError || err instanceof WebError) return err.message;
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

interface Answer {
  result: unknown;
  /** Something the agent has to know besides. */
  note?: string;
}

async function answer(tool: string, work: () => Promise<Answer>): Promise<CallToolResult> {
  try {
    const { result, note } = await work();
    const texts = [
      typeof result === 'string' ? result : JSON.stringify(result),
      ...(note ? [note] : []),
    ];
    return { content: texts.map((text) => ({ type: 'text', text })) };
  } catch (err) {
    return { isError: true, content: [{ type: 'text', text: explain(tool, err) }] };
  }
}

/** Checks arguments that didn't come through the MCP server, which does it by itself. */
function readArgs<S extends Shape>(input: S, args: unknown): Args<S> {
  const { data, error } = z.strictObject(input).safeParse(args);
  if (error) throw new ToolError(z.prettifyError(error));
  return data as Args<S>;
}

/** A tool that works on no particular project. */
export function defineTool<S extends Shape>(
  def: ToolText<S> & {
    allProjectsOnly?: boolean;
    run(args: Args<S>, agent: AgentContext): Promise<unknown>;
  },
): PlainTool {
  const { allProjectsOnly = false } = def;
  const run = async (args: Args<S>, agent: AgentContext) => ({
    result: await def.run(args, agent),
  });
  return {
    ...register(def, { projectNeed: 'none', allProjectsOnly }, run),
    runFor: async (args, agent) => def.run(readArgs(def.input, args), agent),
  };
}

export interface ProjectScope {
  agent: AgentContext;
  project: Project;
  access: ProjectAccess;
  /** Set if the project is a copy of one in the web version. */
  copy?: WebCopy;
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
    /**
     * It changes more than translations, which is all that a copy sends. So for a copy
     * the web version carries it out.
     */
    onWeb?: boolean;
    /** For a copy: it syncs by itself and tells how that went. */
    syncs?: boolean;
    /**
     * For a copy: what only this computer can do, such as taking a file from it. The
     * web version carries out whatever this answers nothing to.
     */
    runHere?(args: Args<S>, scope: ProjectScope): object | undefined;
    run(args: Args<S>, scope: ProjectScope): Promise<unknown>;
  },
): ProjectTool {
  const input = {
    project: z.string().min(1).max(200).describe('Project id or exact name'),
    ...def.input,
  };
  const { name, needs, onWeb = false, syncs = false } = def;
  const heavy = def.heavy as ToolText<typeof input>['heavy'];
  const capability = { type: needs === 'manage' ? 'manage' : 'read' } as const;
  const traits = { projectNeed: needs, allProjectsOnly: false };
  /** Runs the tool in a copy: here with the newest version there is, or in the web version. */
  const runForCopy = async (args: Args<S>, agent: AgentContext, id: string): Promise<Answer> => {
    const { project, copy } = await newestVersion(id, { refresh: !onWeb && !syncs });
    const { role, writable: writableLanguages, permissions } = copy.access;
    const limited = { ...agent, permissions: new Set(permissions) };
    const scope = { ...projectScope(limited, project, { role, writableLanguages }), copy };
    if (onWeb) {
      const result = def.runHere?.(args, scope) ?? (await runToolOnWeb(id, name, args, agent.id));
      return { result, note: await noteAbout(id) };
    }
    assertMayUse(tool, limited);
    if (!can(scope.access, capability)) throw new ForbiddenError(capability.type);
    const result = await def.run(args, scope);
    return syncs ? { result } : { result, note: await noteAbout(id) };
  };
  const tool = register({ ...def, input, heavy }, traits, async (args, agent) => {
    const { project: wanted, ...others } = args as { project: string };
    const project = await findProject(wanted);
    if (await copyOf(project.id)) return runForCopy(others as Args<S>, agent, project.id);
    const access = await assertProjectAccess(project.id, capability);
    return { result: await def.run(others as Args<S>, projectScope(agent, project, access)) };
  });
  return {
    ...tool,
    onWeb,
    async runIn(args, scope) {
      if (!can(scope.access, capability)) throw new ForbiddenError(capability.type);
      return def.run(readArgs(def.input, args), scope);
    },
  };
}

function register<S extends Shape>(
  def: ToolText<S>,
  traits: Pick<McpTool, 'projectNeed' | 'allProjectsOnly'>,
  run: (args: Args<S>, agent: AgentContext) => Promise<Answer>,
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
          const isHeavy = typeof heavy === 'function' ? heavy(args as Args<S>) : heavy;
          const work = () => run(args as Args<S>, agent);
          return answer(name, () => (isHeavy ? runHeavy(agent.userId, work) : work()));
        },
      );
    },
  };
}
