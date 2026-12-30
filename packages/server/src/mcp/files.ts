import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import { assertProjectAccess } from '../middleware/authz.js';
import { runWithTenant } from '../storage/pg/tenant-context.js';
import { getProjectStore } from '../storage/registry.js';
import type { AgentContext } from './agent.js';
import { explain, runHeavy, projectScope, type ProjectScope } from './tool.js';
import { ToolError } from './tool-error.js';

const PATH = '/mcp/files';
const LIFETIME_MS = 10 * 60_000;
const MAX_FILE = '25 MB';
/** The person's other heavy work waits for a file, so a sender must not go quiet for longer. */
const MAX_PAUSE_MS = 10_000;

/** What a link does, and what the person must be allowed to do for it. */
export type FilePurpose =
  | {
      method: 'PUT';
      /** Reading is enough if the web version takes the file and checks the rest itself. */
      needs: 'read' | 'manage';
      receive(file: Buffer, scope: ProjectScope): Promise<unknown>;
    }
  | {
      method: 'GET';
      needs: 'read';
      build(scope: ProjectScope): Promise<{ name: string; csv: string }>;
    };

type FileLink = FilePurpose & { agent: AgentContext; projectId: string; endsAt: number };

/** Links nobody has used yet, by their token. Lost on a restart. */
const links = new Map<string, FileLink>();

/**
 * Makes a link for a file that is too big to pass through an agent. It only works
 * for `purpose`, once and within ten minutes.
 */
export function createFileLink({ agent, project }: ProjectScope, purpose: FilePurpose): string {
  const now = Date.now();
  for (const [token, { endsAt }] of links) if (endsAt <= now) links.delete(token);
  const token = randomBytes(32).toString('base64url');
  links.set(token, { ...purpose, agent, projectId: project.id, endsAt: now + LIFETIME_MS });
  return `${agent.origin}${PATH}/${token}`;
}

function refuse(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

const refuseAsGone = (res: Response) =>
  refuse(res, 404, 'This link no longer works. Ask for a new one.');

/** Finds the link of a request and uses it up, whatever comes of it. */
function takeLink(req: Request, res: Response, next: NextFunction): void {
  res.set('Cache-Control', 'no-store');
  const token = req.params.token as string;
  const link = links.get(token);
  if (!link || link.endsAt <= Date.now()) {
    refuseAsGone(res);
  } else if (req.method !== link.method) {
    res.set('Allow', link.method);
    refuse(res, 405, `This link only works with ${link.method}.`);
  } else {
    links.delete(token);
    res.locals.link = link;
    next();
  }
}

/** Reads the file of a request into its body. A packed one could be far bigger than it looks. */
const readFile = promisify(express.raw({ type: () => true, limit: MAX_FILE, inflate: false }));

/**
 * Does what a link is for once the person's other heavy work is done. Until then
 * a file stays with its sender. The access is looked up after the wait, because it
 * may have changed.
 */
async function useLink(req: Request, res: Response): Promise<void> {
  const link = res.locals.link as FileLink;
  const { agent, projectId, needs } = link;
  await runHeavy(agent.userId, () =>
    runWithTenant({ userId: agent.userId }, async () => {
      const access = await assertProjectAccess(projectId, { type: needs });
      const project = await getProjectStore().loadProject(projectId);
      const scope = projectScope(agent, project, access);
      if (link.method === 'PUT') {
        req.setTimeout(MAX_PAUSE_MS, () => req.destroy());
        await readFile(req, res);
        req.setTimeout(0);
        const file = req.body as Buffer | undefined;
        // Nothing was sent, or the sender hung up during the wait.
        if (file === undefined) {
          throw new ToolError('No file arrived. Ask for a new link and send one.');
        }
        res.json(await link.receive(file, scope));
      } else {
        const { name, csv } = await link.build(scope);
        res.attachment(name).send(csv);
      }
    }),
  );
}

/** Express recognises an error handler by its four parameters. */
function answerError(
  err: Error & { statusCode?: number; type?: string },
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof URIError) {
    refuseAsGone(res);
  } else if (err.type === 'entity.too.large') {
    refuse(res, 413, `The file is too big. At most ${MAX_FILE}.`);
  } else if (err.type === 'encoding.unsupported') {
    refuse(res, 415, 'Send the file as it is, not packed.');
  } else {
    const status = err instanceof ToolError ? 400 : (err.statusCode ?? 500);
    refuse(res, status, explain('file link', err));
  }
}

/** Serves the links of {@link createFileLink}. `guards` run before a link is looked at. */
export function mountFileLinks(app: Application, ...guards: RequestHandler[]): void {
  app.all(`${PATH}/:token`, ...guards, takeLink, useLink);
  // Not part of the route, which an address with broken percent signs never gets into.
  app.use(PATH, answerError);
}
