import { Router, type Response } from 'express';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { findModuleKey, moduleRegistry, neededModuleKey } from '../modules/M6-module-registry.js';
import { getGlobalConfigStore, getProjectStore } from '../storage/registry.js';
import { validateBody } from '../middleware/validate.js';
import { logger } from '../modules/M15-console-logger.js';
import { ModuleNotFoundError, MissingCredentialError, VaultLockedError } from '../types/errors.js';
import { getSessionId } from '../middleware/session.js';
import { credentialStore } from '../modules/M16-credential-store.js';
import { metricsCollector } from '../modules/metrics-collector.js';
import { getCopilotClient } from '@zercade-dev/narn-module-copilot';
import {
  inspectOllamaFootprint,
  resolveEndpointType,
  toErrorMessage,
} from '@zercade-dev/narn-shared';
import { atomicWrite } from '../utils/fs.js';
import { getVaultStore, isCloudMode } from '../identity/registry.js';
import { asyncHandler } from '../http/index.js';
import { projectIdParam } from '../middleware/path-params.js';
import { assertSafeBaseURL, assertNoPasswordFields } from '../utils/validate-module-config.js';
import { COPILOT_MODULE_ID, normalizeCopilotConfig } from '../utils/copilot-config.js';
import { requireUnlockedVault } from '../middleware/require-vault.js';
import { getCurrentTenant, requireTenant } from '../storage/pg/tenant-context.js';
import { PathTraversalError } from '../errors/PathTraversalError.js';
import { modelsCacheDirOf, modelsCachePathOf } from '../utils/models-cache-dir.js';
import { assertProjectAccess } from '../middleware/authz.js';

const MODELS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// Every modules route runs inside the HTTP tenant context, so requireTenant() is
// always satisfied here (fail-closed off a request).
const getTenantModelsCacheDir = (): string => modelsCacheDirOf(requireTenant().userId);

/** The cache file for an id already known to be a real module id. */
function modelsCachePathFor(id: string): string {
  return modelsCachePathOf(requireTenant().userId, id);
}

/**
 * Resolves a caller-supplied module id to the registry's own spelling of it,
 * so what ends up in a filename is the registry's string rather than the
 * request's.
 *
 * `listModuleIds()` enumerates exactly the ids `getModule()` resolves — both
 * read the same two maps — and every route here already 404s an id
 * `getModule()` doesn't know, so this rejects nothing that reaches it today.
 * It only makes the constraint explicit instead of leaving it implied by a
 * dynamic map read further down the file.
 */
function requireRegisteredModuleId(id: string): string {
  const registeredId = moduleRegistry.listModuleIds().find((known) => known === id);
  if (registeredId === undefined) {
    throw new PathTraversalError(`Unknown module id: ${id}`);
  }
  return registeredId;
}

async function writeCacheAt(cachePath: string, cache: ModelsCache): Promise<void> {
  await fsp.mkdir(getTenantModelsCacheDir(), { recursive: true });
  await atomicWrite(cachePath, cache);
}

async function writeModuleModelsCache(id: string, cache: ModelsCache): Promise<void> {
  await writeCacheAt(modelsCachePathFor(requireRegisteredModuleId(id)), cache);
}

interface ModelsCache {
  updatedAt: string;
  models: unknown[];
}

async function readCacheAt(cachePath: string): Promise<ModelsCache | null> {
  try {
    const raw = await fsp.readFile(cachePath, 'utf-8');
    return JSON.parse(raw) as ModelsCache;
  } catch {
    return null;
  }
}

/** The vault key of a GitHub token that Copilot itself runs on. */
const COPILOT_KEY = 'GITHUB_TOKEN';

/**
 * The token that Copilot or an instance of it runs on, if there is one, and the
 * cache with the models of that token. Without a token it is the cache of the
 * one that would have to be there. Everything on the same key shares a cache.
 * It skips the registry check above: whether Copilot happens to be registered
 * has never determined whether its cache file can be read. The name of a further
 * key goes into the path as a hash, because it can hold any character.
 */
function copilotSource(
  id: string,
  sessionId: string | undefined,
): { token?: string; cachePath: string } {
  const own = moduleRegistry.instanceKeyOf(id, COPILOT_KEY);
  const found = findModuleKey(COPILOT_KEY, own, (key) =>
    credentialStore.getOptional(key, sessionId),
  );
  const vaultKey = found?.vaultKey ?? neededModuleKey(COPILOT_KEY, own);
  const suffix =
    vaultKey === COPILOT_KEY
      ? ''
      : `-${createHash('sha256').update(vaultKey).digest('hex').slice(0, 16)}`;
  return {
    token: found?.value,
    cachePath: modelsCachePathFor(`${COPILOT_MODULE_ID}${suffix}`),
  };
}

async function readModuleModelsCache(id: string): Promise<ModelsCache | null> {
  let cachePath: string;
  try {
    cachePath = modelsCachePathFor(requireRegisteredModuleId(id));
  } catch {
    return null;
  }
  return readCacheAt(cachePath);
}

// Age of a model cache vs. the TTL — the single "fresh?" predicate shared by the
// cache-status and serve-from-cache paths.
function cacheAge(cache: ModelsCache): { ageMs: number; fresh: boolean } {
  const ageMs = Date.now() - new Date(cache.updatedAt).getTime();
  return { ageMs, fresh: ageMs < MODELS_CACHE_TTL_MS };
}

// Shared shape for the two /models/cache-status endpoints (copilot + per-module).
function respondCacheStatus(res: Response, cache: ModelsCache | null): void {
  if (!cache) {
    res.json({ updatedAt: null, ageMs: null, ttlMs: MODELS_CACHE_TTL_MS, fresh: false });
    return;
  }
  const { ageMs, fresh } = cacheAge(cache);
  res.json({
    updatedAt: cache.updatedAt,
    ageMs,
    ttlMs: MODELS_CACHE_TTL_MS,
    fresh,
  });
}

// The browser asks every time: it can't know that the list was dropped here, as
// happens when an instance gets another key.
const MODELS_CACHE_CONTROL = 'private, no-cache';

// Serve a fresh cache hit for the two /models endpoints. Returns true when the
// response was sent from cache.
function serveFreshModelsCache(res: Response, cache: ModelsCache | null): boolean {
  if (!cache || !cacheAge(cache).fresh) return false;
  res.setHeader('Cache-Control', MODELS_CACHE_CONTROL);
  res.json(cache.models);
  return true;
}

// Persist freshly-fetched models (best-effort) and respond.
function persistAndRespondModels(
  res: Response,
  id: string,
  models: unknown[],
  write = (cache: ModelsCache): Promise<void> => writeModuleModelsCache(id, cache),
): void {
  write({
    updatedAt: new Date().toISOString(),
    models,
  }).catch((err: unknown) => logger.warn(`Failed to write models cache for ${id}: ${String(err)}`));
  res.setHeader('Cache-Control', MODELS_CACHE_CONTROL);
  res.json(models);
}

// True for the base Copilot module id and any of its named instances
// (`copilot:<slug>`). Instance ids are always `<base>:<slug>` and base module
// ids never contain a colon, so this string check resolves both forms.
function isCopilotId(id: string): boolean {
  return id === COPILOT_MODULE_ID || id.startsWith(`${COPILOT_MODULE_ID}:`);
}

// Serve Copilot's live model list from the Copilot SDK client. Copilot discovers
// models via the client (keyed only by the GitHub token), not the
// TranslationModule.listModels() contract — the copilot module doesn't implement
// it — so the base module and every named instance share this path.
async function serveCopilotModels(res: Response, id: string, forceRefresh: boolean): Promise<void> {
  const sessionId = getSessionId(res);
  const { token, cachePath } = copilotSource(id, sessionId);
  if (!forceRefresh && serveFreshModelsCache(res, await readCacheAt(cachePath))) {
    return;
  }

  let client: Awaited<ReturnType<typeof getCopilotClient>> | undefined;
  try {
    if (!token) {
      if (
        forceRefresh &&
        (await getVaultStore().exists()) &&
        !credentialStore.isUnlocked(sessionId)
      ) {
        res.status(423).json({ error: 'Vault is locked' });
        return;
      }
      res.status(401).json({ error: 'No GitHub token configured' });
      return;
    }
    client = await getCopilotClient(token);
    if (typeof client.listModels !== 'function') {
      res.status(503).json({ error: 'Copilot client does not support listModels' });
      return;
    }
    const models = await client.listModels();
    persistAndRespondModels(res, id, models, (cache) => writeCacheAt(cachePath, cache));
  } finally {
    if (client?.destroy) {
      try {
        await client.destroy();
      } catch {
        // best-effort cleanup
      }
    }
  }
}

export const modulesRouter: Router = Router();

// GET /api/modules — list discovered modules with metadata
modulesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const sessionId = getSessionId(res);
    // Needed for the tri-state credentialStatus: a vault file that exists but
    // is not unlocked reports 'vault-locked' instead of 'missing'.
    const hasVault = await getVaultStore().exists();
    // Global config supplies each id's enabled/active gate so AI-feature pickers
    // can filter to instances that are actually enabled+active in global config.
    const global = await getGlobalConfigStore().load();
    res.json({ modules: moduleRegistry.listModules(sessionId, hasVault, global) });
  }),
);

// GET /api/modules/health — in-process per-module reliability metrics collected by M9.
// In-memory only: counters reset on server restart. Must be registered BEFORE the
// dynamic /:id route so Express matches the static segment first.
modulesRouter.get('/health', requireUnlockedVault, (_req, res) => {
  // requireUnlockedVault proves only that the CALLER unlocked their OWN vault,
  // so in the shared cloud process the unfiltered snapshot handed every tenant
  // every other tenant's named-instance ids, model strings and activity
  // volumes. Serve each cloud tenant only their own partitions; local
  // open-core is single-user, where the process-wide view IS the user's.
  res.json(
    isCloudMode()
      ? metricsCollector.snapshotForTenant(getCurrentTenant()?.userId)
      : metricsCollector.snapshot(),
  );
});

// GET /api/modules/copilot/models/cache-status — returns metadata about the server-side model cache.
// Useful for diagnostic dashboards and tests without triggering a live Copilot SDK call.
modulesRouter.get(
  '/copilot/models/cache-status',
  asyncHandler(async (_req, res) => {
    const { cachePath } = copilotSource(COPILOT_MODULE_ID, getSessionId(res));
    respondCacheStatus(res, await readCacheAt(cachePath));
  }),
);

// GET /api/modules/copilot/models — list live models from the Copilot SDK.
// Must be registered BEFORE the dynamic /:id route so Express matches the static segment first.
// Pass ?refresh=true to bypass the 1-hour file cache.
modulesRouter.get(
  '/copilot/models',
  asyncHandler(async (req, res) => {
    await serveCopilotModels(res, COPILOT_MODULE_ID, req.query['refresh'] === 'true');
  }),
);

// GET /api/modules/:id/models/cache-status — per-module model cache metadata.
// Must be registered BEFORE /:id so Express matches the longer static path first.
modulesRouter.get(
  '/:id/models/cache-status',
  asyncHandler(async (req, res) => {
    const id = req.params.id;

    // A Copilot instance has the cache of the key it runs on. The bare id is
    // served by the static /copilot/models/cache-status route; instances fall
    // through to here.
    if (isCopilotId(id)) {
      const { cachePath } = copilotSource(id, getSessionId(res));
      respondCacheStatus(res, await readCacheAt(cachePath));
      return;
    }

    // Validate id against the registry before using it in a file path (prevents path traversal).
    if (!moduleRegistry.getModule(id)) {
      res.status(404).json({ error: 'Module not found' });
      return;
    }

    respondCacheStatus(res, await readModuleModelsCache(id));
  }),
);

// GET /api/modules/:id/models — list live models for any module that exposes listModels().
// Must be registered BEFORE the dynamic /:id route so Express matches the longer path first.
// Pass ?refresh=true to bypass the 1-hour file cache.
// Copilot is handled by its own static /copilot/models route above; this handles all other modules.
modulesRouter.get(
  '/:id/models',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const forceRefresh = req.query['refresh'] === 'true';

    // Copilot discovers via the SDK client, not the listModels() contract (the
    // copilot module doesn't implement it). The bare `copilot` id is served by
    // the dedicated static route above; named instances (`copilot:<slug>`) reach
    // this generic route, so dispatch them to the shared Copilot path here —
    // otherwise they 404 with "Module does not support listModels".
    if (isCopilotId(id)) {
      await serveCopilotModels(res, id, forceRefresh);
      return;
    }

    const mod = moduleRegistry.getModule(id);
    if (!mod || typeof mod.listModels !== 'function') {
      res.status(404).json({ error: 'Module does not support listModels' });
      return;
    }

    if (!forceRefresh && serveFreshModelsCache(res, await readModuleModelsCache(id))) {
      return;
    }

    const sessionId = getSessionId(res);
    if (
      forceRefresh &&
      (await getVaultStore().exists()) &&
      !credentialStore.isUnlocked(sessionId)
    ) {
      res.status(423).json({ error: 'Vault is locked' });
      return;
    }

    try {
      // Load the module's configuration from the global config store so listModels()
      // has access to settings like baseURL for Ollama/vLLM endpoints.
      const globalConfig = await getGlobalConfigStore().load();
      const moduleConfig = globalConfig.moduleConfigs[id]?.config ?? {};

      // Reject an unsafe baseURL with the same 400 'invalid-base-url' contract the
      // other baseURL-bearing routes use, instead of letting module construction
      // throw the SSRF error into the generic 503 catch below.
      if (!assertSafeBaseURL(res, moduleConfig)) return;

      // Create a new module instance with the configuration and sessionId.
      // This allows the module to retrieve actual credentials from an unlocked vault,
      // while also supporting self-contained config (like generic-ai with Ollama) if sessionId is not unlocked.
      const linkedKey = moduleRegistry.getMetadata(id)?.linkedKey;
      const sessionMod = moduleRegistry.createWithConfig(id, moduleConfig, sessionId) ?? mod;
      const models = await sessionMod.listModels!();
      // The instance can have got another key meanwhile. Then the list isn't kept.
      if (moduleRegistry.getMetadata(id)?.linkedKey === linkedKey) {
        persistAndRespondModels(res, id, models);
      } else {
        res.json(models);
      }
    } catch (err) {
      logger.error(
        `modules:/:id/models error for ${id}: ${String(err)} (name=${err && typeof err === 'object' ? (err as { name?: string }).name : 'unknown'})`,
      );
      if (err instanceof MissingCredentialError) {
        res.status(401).json({ error: 'Missing required credentials' });
        return;
      }
      // VaultLockedError can occur when trying to resolve credentials without a valid session
      if (err instanceof VaultLockedError) {
        res.status(401).json({ error: 'Vault is locked' });
        return;
      }
      // Redact before returning to the client: the resolver error can embed a raw
      // provider response body / URL / key (see throwIfAuthOrRateLimitStatus), so
      // route it through toErrorMessage exactly as the footprint route below does.
      res.status(503).json({ error: toErrorMessage(err) });
    }
  }),
);

// POST /api/modules/:id/footprint — measure one local model's runtime VRAM footprint.
// Loads the model at its configured context via the module's Ollama endpoint,
// reads /api/ps, then unloads it. Local (Ollama) endpoints only.
modulesRouter.post(
  '/:id/footprint',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = (req.body ?? {}) as { modelId?: unknown; numCtx?: unknown };
    const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : '';
    if (!modelId) {
      res.status(400).json({ error: 'modelId is required' });
      return;
    }
    const numCtx =
      typeof body.numCtx === 'number' && Number.isFinite(body.numCtx) && body.numCtx > 0
        ? Math.floor(body.numCtx)
        : undefined;

    const globalConfig = await getGlobalConfigStore().load();
    const moduleConfig = (globalConfig.moduleConfigs[id]?.config ?? {}) as {
      baseURL?: string;
      endpointType?: string;
    };
    const baseURL = moduleConfig.baseURL;
    if (!baseURL) {
      res
        .status(400)
        .json({ error: 'Footprint inspection requires a local module with a baseURL' });
      return;
    }
    // VRAM footprint probing is Ollama-only: LM Studio's REST API reports no
    // VRAM/size bytes, and a generic endpoint has no ps/unload concept. Gate on
    // the explicit endpoint type (falling back to the baseURL heuristic).
    if (resolveEndpointType({ endpointType: moduleConfig.endpointType, baseURL }) !== 'ollama') {
      res
        .status(400)
        .json({ error: 'Footprint inspection is only supported for Ollama endpoints' });
      return;
    }

    // SSRF guard: the stored baseURL is fetched server-side below, so a
    // link-local/metadata or otherwise-unsafe endpoint must be rejected here —
    // the same guard validateBaseURL applies on every credential-carrying path.
    if (!assertSafeBaseURL(res, moduleConfig)) return;

    try {
      const footprint = await inspectOllamaFootprint({ baseURL, modelId, numCtx });
      res.json(footprint);
    } catch (err) {
      const message = toErrorMessage(err);
      logger.error(`modules:/:id/footprint error for ${id}/${modelId}: ${message}`);
      res.status(503).json({ error: message });
    }
  }),
);

// GET /api/modules/:id — get metadata for a single module
modulesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const sessionId = getSessionId(res);
    const hasVault = await getVaultStore().exists();
    const global = await getGlobalConfigStore().load();
    const meta = moduleRegistry.getMetadata(req.params.id, sessionId, hasVault, global);
    if (!meta) throw new ModuleNotFoundError(req.params.id);
    res.json(meta);
  }),
);

const moduleConfigSchema = z.object({
  config: z.record(z.string(), z.unknown()),
  active: z.boolean().optional(),
  inheritGlobal: z.boolean().optional(),
});

// PUT /api/projects/:projectId/module-config/:moduleId — persist per-project module config
export const projectModuleConfigRouter: Router = Router({ mergeParams: true });

// Validate `:projectId` against path traversal (400 centrally on a hostile id);
// the handler then reads the pre-validated value directly.
projectModuleConfigRouter.param('projectId', projectIdParam);

projectModuleConfigRouter.put(
  '/:projectId/module-config/:moduleId',
  requireUnlockedVault,
  validateBody(moduleConfigSchema),
  asyncHandler(async (req, res) => {
    const { moduleId, projectId } = req.params as Record<string, string>;
    await assertProjectAccess(projectId, { type: 'manage' });
    const meta = moduleRegistry.getMetadata(moduleId);
    if (!meta) throw new ModuleNotFoundError(moduleId);

    const body = req.body as z.infer<typeof moduleConfigSchema>;
    if (!assertNoPasswordFields(res, body.config, meta.configSchema, 'project config')) return;

    // SSRF guard: reject an unsafe baseURL before it is persisted to project config.
    if (!assertSafeBaseURL(res, body.config)) return;

    const project = await getProjectStore().loadProject(projectId);
    const config =
      moduleId === COPILOT_MODULE_ID ? normalizeCopilotConfig(body.config) : body.config;
    const entry = {
      config,
      active: body.active,
      inheritGlobal: body.inheritGlobal ?? true,
    };
    const moduleConfigs = { ...project.moduleConfigs, [moduleId]: entry };
    const updated = await getProjectStore().updateProject(projectId, { moduleConfigs });
    logger.info('module:config-updated', { projectId, moduleId });
    res.json(updated);
  }),
);
