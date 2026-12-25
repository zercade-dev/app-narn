import { Router, type RequestHandler } from 'express';
import { asyncHandler } from '../http/asyncHandler.js';
import { getWebCopyStore } from '../storage/registry.js';
import type { WebCopy } from '../storage/types.js';
import { noteLook } from '../sync/local/engine.js';
import { ForbiddenError } from '../types/errors.js';

/**
 * Stands before every route of a project, only in the local version. In a copy of a
 * project from the web version people have the rights of a collaborator, but not all that
 * a collaborator changes is sent there, and the next sync would undo it here. So whatever
 * isn't listed in this file is refused in a copy, also what somebody adds later.
 */
export const copyGuard: Router = Router({ mergeParams: true });

const pass: RequestHandler = (_req, _res, next) => next('router');

const checkCopy = (check: (copy: WebCopy, body: unknown) => void): RequestHandler =>
  asyncHandler(async (req, _res, next) => {
    const copy = await getWebCopyStore().getCopy(req.params.projectId as string);
    if (copy) check(copy, req.body);
    next('router');
  });

copyGuard.use((req, _res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  noteLook((req.params as { projectId: string }).projectId);
  next('router');
});

// Nothing of the project changes, or only a run, and those stay on this computer. The
// texts a run writes are sent.
copyGuard.post('/activate', pass);
copyGuard.post('/parse-tags', pass);
copyGuard.post('/analyze', pass);
copyGuard.post('/stage-details/chat', pass);
copyGuard.all('/translate{/:any}', pass);
copyGuard.all('/runs/{*any}', pass);

interface Changes {
  translations?: Record<string, { status?: string } | undefined>;
}

/** Texts are sent, but not every key may approve them. */
const checkApproval = checkCopy(({ access }, body) => {
  const { partial, ...changes } = body as Changes & { partial?: Changes };
  const texts = Object.values((partial ?? changes).translations ?? {});
  const isApproval = 'pairs' in changes || texts.some((text) => text?.status === 'reviewed');
  if (isApproval && !access.permissions.includes('review')) throw new ForbiddenError('review');
});
copyGuard.post('/approve', checkApproval);
copyGuard.patch('/strings', checkApproval);
copyGuard.put('/strings/:entryId', checkApproval);

copyGuard.use(
  checkCopy(() => {
    throw new ForbiddenError('copy');
  }),
);
