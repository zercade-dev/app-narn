import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SettleConflictsRequest, WebConflict } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { asyncHandler } from '../http/index.js';
import { projectIdParam } from '../middleware/path-params.js';
import { validateBody } from '../middleware/validate.js';
import { logger } from '../modules/M15-console-logger.js';
import { drainProjectRuns, STOP_RUNS_MS } from '../modules/run-drain.js';
import { getProjectStore, getWebCopyStore } from '../storage/registry.js';
import { WebError } from '../sync/local/client.js';
import { listConflicts, settleConflicts, type Conflict } from '../sync/local/conflicts.js';
import { connectToWeb, LinkError, readWebState } from '../sync/local/connection.js';
import { makeCopy, releaseCopy, syncCopy } from '../sync/local/engine.js';
import { ProjectNotFoundError } from '../types/errors.js';

/**
 * How a NARN on somebody's computer is connected to the web version, and the copies it
 * keeps of projects there. Only the local version has this.
 */
export const webConnectionRouter: Router = Router();

webConnectionRouter.param('projectId', projectIdParam);

async function requireCopy(projectId: string): Promise<void> {
  if (!(await getWebCopyStore().getCopy(projectId))) throw new ProjectNotFoundError(projectId);
}

/** GET /api/web-connection. With `?ask` the web version is asked about the key first. */
webConnectionRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await readWebState({ ask: req.query.ask !== undefined }));
  }),
);

const linkSchema = z.object({ link: z.string().max(2_000) });

/** PUT /api/web-connection. Takes the link the web version shows with a new API key. */
webConnectionRouter.put(
  '/',
  validateBody(linkSchema),
  asyncHandler(async (req, res) => {
    const { link } = req.body as z.infer<typeof linkSchema>;
    await connectToWeb(link);
    res.json(await readWebState({ ask: false }));
  }),
);

/** DELETE /api/web-connection. The copies stay and wait for the next connection. */
webConnectionRouter.delete(
  '/',
  asyncHandler(async (_req, res) => {
    await getWebCopyStore().removeConnection();
    res.status(204).send();
  }),
);

const copySchema = z.object({ webId: z.string().min(1).max(200) });

/** POST /api/web-connection/copies. Fetches a project of the web version. */
webConnectionRouter.post(
  '/copies',
  validateBody(copySchema),
  asyncHandler(async (req, res) => {
    const connection = await getWebCopyStore().getConnection();
    if (!connection) throw new WebError('not-connected');
    const { webId } = req.body as z.infer<typeof copySchema>;
    const { projectId } = await makeCopy(connection.address, webId);
    res.status(201).json({ projectId });
  }),
);

/** POST /api/web-connection/copies/:projectId/sync */
webConnectionRouter.post(
  '/copies/:projectId/sync',
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId as string;
    await requireCopy(projectId);
    await syncCopy(projectId);
    res.json(await readWebState({ ask: false }));
  }),
);

/**
 * DELETE /api/web-connection/copies/:projectId
 * Deletes a copy from this computer. With `?keep` it only stops syncing, and becomes a
 * project like any other. The one in the web version stays in both cases.
 */
webConnectionRouter.delete(
  '/copies/:projectId',
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId as string;
    await requireCopy(projectId);
    await releaseCopy(projectId);
    if (req.query.keep === undefined) {
      await drainProjectRuns([projectId], { timeoutMs: STOP_RUNS_MS, logger });
      await getProjectStore().deleteProject(projectId);
    }
    res.status(204).send();
  }),
);

const shown = ({ text, status, needsReview }: Conflict['mine']): WebConflict['mine'] => ({
  text,
  status,
  ...(needsReview && { needsReview }),
});

/** GET /api/web-connection/copies/:projectId/conflicts, the oldest first. */
webConnectionRouter.get(
  '/copies/:projectId/conflicts',
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId as string;
    await requireCopy(projectId);
    const conflicts = (await listConflicts(projectId)).map(
      ({ mine, theirs, ...rest }): WebConflict => ({
        ...rest,
        mine: shown(mine),
        ...(theirs?.text && { theirs: shown(theirs) }),
      }),
    );
    res.json({ conflicts });
  }),
);

const settleSchema = z.object({
  decisions: z
    .array(
      z.object({
        entryId: z.string(),
        language: z.string(),
        keep: z.enum(['mine', 'theirs']),
        theirs: z.string().nullable(),
      }),
    )
    .max(10_000),
}) satisfies z.ZodType<SettleConflictsRequest>;

/**
 * POST /api/web-connection/copies/:projectId/conflicts
 * Settles conflicts. Answers how many: the others have another text by now.
 */
webConnectionRouter.post(
  '/copies/:projectId/conflicts',
  validateBody(settleSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.projectId as string;
    await requireCopy(projectId);
    const { decisions } = req.body as SettleConflictsRequest;
    const settled = await settleConflicts(
      projectId,
      decisions,
      (decision, theirs) => (theirs?.text || null) === decision.theirs,
    );
    res.json({ settled: settled.length });
  }),
);

/** The app has words of its own for each of these. */
webConnectionRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (!(err instanceof WebError || err instanceof LinkError)) return next(err);
  res.status(err.statusCode).json({ error: err.problem });
});
