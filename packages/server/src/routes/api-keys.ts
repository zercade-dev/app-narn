import { Router } from 'express';
import { z } from 'zod';
import {
  API_KEY_MAX_HOURS,
  API_KEY_MIN_HOURS,
  API_KEY_NAME_MAX_LENGTH,
  API_KEY_PERMISSIONS,
  KEY_NAME_PATTERN,
  type ApiKeyCreatedData,
  type ApiKeySummary,
  type CreateApiKeyRequest,
  type CreateApiKeyResponse,
  type ExtendApiKeyRequest,
} from '@zercade-dev/narn-shared';
import { asyncHandler } from '../http/index.js';
import { createNarnKey } from '../identity/narn-key-secret.js';
import { rateLimiter } from '../middleware/rate-limiter.js';
import { validateBody } from '../middleware/validate.js';
import { logger } from '../modules/M15-console-logger.js';
import { ApiKeyLimitError } from '../storage/pg-api-key-store.js';
import { insertNotificationForUser } from '../storage/pg-notification-store.js';
import { getPool } from '../storage/pg/pool.js';
import { requireTenant } from '../storage/pg/tenant-context.js';
import { getApiKeyStore, getMemberStore } from '../storage/registry.js';

/**
 * The API keys a person makes for their agents. Ambient-tenant only, like
 * notifications.ts. Not vault-gated: people who bring their own agent often
 * have no vault, and an API key never opens one.
 */
export const apiKeysRouter: Router = Router();

const HOUR_MS = 60 * 60 * 1000;

const newKeyRateLimiter = rateLimiter({ maxRequests: 30, windowMs: 60_000 });

const expiresInHours = z.number().int().min(API_KEY_MIN_HOURS).max(API_KEY_MAX_HOURS);

const createApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(API_KEY_NAME_MAX_LENGTH)
    .regex(KEY_NAME_PATTERN, 'Use visible characters on one line'),
  permissions: z
    .array(z.enum(API_KEY_PERMISSIONS))
    .max(API_KEY_PERMISSIONS.length)
    .refine((list) => new Set(list).size === list.length, 'Name each permission once'),
  projectIds: z
    .array(z.string())
    .min(1)
    .max(200)
    .transform((ids) => [...new Set(ids)])
    .nullable(),
  expiresInHours,
}) satisfies z.ZodType<CreateApiKeyRequest>;

const extendApiKeySchema = z.object({
  expiresInHours,
}) satisfies z.ZodType<ExtendApiKeyRequest>;

const hoursFromNow = (hours: number): Date => new Date(Date.now() + hours * HOUR_MS);

async function canOpenAll(projectIds: string[]): Promise<boolean> {
  const memberships = await getMemberStore().listMyMemberships();
  const mine = new Set(memberships.map((membership) => membership.projectId));
  return projectIds.every((id) => mine.has(id));
}

/**
 * Tells people about a new key, so they notice one that somebody else made with
 * their open session. The key is made either way.
 */
async function tellAbout(userId: string, { name, expiresAt }: ApiKeySummary): Promise<void> {
  try {
    await insertNotificationForUser(getPool(), userId, {
      kind: 'api-key-created',
      data: { name, expiresAt } satisfies ApiKeyCreatedData,
    });
  } catch (err) {
    // The error name only: a driver message can quote row data.
    logger.warn('notifications:api-key-write-failed', {
      error: err instanceof Error ? err.name : typeof err,
    });
  }
}

// Not left to the app-wide header, because one of the answers carries a key.
apiKeysRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

/** GET /api/api-keys — the caller's keys, newest first, expired ones included. */
apiKeysRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ keys: await getApiKeyStore().list() });
  }),
);

/**
 * POST /api/api-keys
 * Creates a key. This answer is the only place where the key itself appears.
 */
apiKeysRouter.post(
  '/',
  newKeyRateLimiter,
  validateBody(createApiKeySchema),
  asyncHandler(async (req, res) => {
    const { name, permissions, projectIds, expiresInHours } = req.body as CreateApiKeyRequest;
    if (projectIds && !(await canOpenAll(projectIds))) {
      // Not a 403: someone else's project has to look like one that doesn't exist.
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const { id, text, secretHash, hint } = createNarnKey('api');
    try {
      const apiKey = await getApiKeyStore().create({
        id,
        name,
        secretHash,
        hint,
        permissions,
        projectIds,
        expiresAt: hoursFromNow(expiresInHours),
      });
      logger.info('api-keys:created', { id });
      await tellAbout(requireTenant().userId, apiKey);
      res.status(201).json({ key: text, apiKey } satisfies CreateApiKeyResponse);
    } catch (err) {
      if (!(err instanceof ApiKeyLimitError)) throw err;
      res.status(err.statusCode).json({ error: err.message });
    }
  }),
);

/**
 * PATCH /api/api-keys/:id
 * Moves the end of a key, counted from now, so nobody has to set up an agent
 * again. Also brings back one that has ended.
 */
apiKeysRouter.patch(
  '/:id',
  validateBody(extendApiKeySchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const { expiresInHours } = req.body as ExtendApiKeyRequest;
    try {
      const apiKey = await getApiKeyStore().extend(id, hoursFromNow(expiresInHours));
      if (!apiKey) {
        res.status(404).json({ error: 'API key not found' });
        return;
      }
      logger.info('api-keys:extended', { id });
      res.json({ apiKey });
    } catch (err) {
      if (!(err instanceof ApiKeyLimitError)) throw err;
      res.status(err.statusCode).json({ error: err.message });
    }
  }),
);

/** DELETE /api/api-keys/:id — the key stops working with its next request. */
apiKeysRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    if (!(await getApiKeyStore().revoke(id))) {
      res.status(404).json({ error: 'API key not found' });
      return;
    }
    logger.info('api-keys:deleted', { id });
    res.status(204).send();
  }),
);
