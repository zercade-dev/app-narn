import type { CallToolResult, McpServer, ToolAnnotations } from '@modelcontextprotocol/server';
import type { ApiKeyPermission, Project, ProjectAccess } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { assertProjectAccess } from '../middleware/authz.js';
import { logger } from '../modules/M15-console-logger.js';
import { ForbiddenError } from '../types/errors.js';
import type { AgentContext } from './agent.js';
import { findProject } from './projects.js';
import { ToolError } from './tool-error.js';

type Shape = z.ZodRawShape;
type Args<S extends Shape> = z.infer<z.ZodObject<S>>;
type ToolPermission = 'read' | ApiKeyPermission;

/**
 * What the person behind the key must be allowed to do in the project. With
 * `by-language` the tool itself calls `assertLanguagesWritable`, because only it
 * knows which languages a call touches.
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
  delete: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

export function mayUse(tool: McpTool, agent: AgentContext): boolean {
  return tool.permissions.some((one) => one === 'read' || agent.permissions.has(one));
}

function explain(tool: string, err: unknown): string {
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
  return register(def, 'none', def.run);
}

export interface ProjectScope {
  agent: AgentContext;
  project: Project;
  access: ProjectAccess;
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
  return register({ ...def, input }, def.needs, async (args, agent) => {
    const project = await findProject((args as { project: string }).project, agent);
    const access = await assertProjectAccess(project.id, {
      type: def.needs === 'manage' ? 'manage' : 'read',
    });
    return def.run(args as unknown as Args<S>, { agent, project, access });
  });
}

function register<S extends Shape>(
  def: ToolText<S>,
  projectNeed: McpTool['projectNeed'],
  run: (args: Args<S>, agent: AgentContext) => Promise<unknown>,
): McpTool {
  const { name, title, description, permission } = def;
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
        (args) => answer(name, () => run(args as Args<S>, agent)),
      );
    },
  };
}
