/**
 * /api/freeway routes — NARN Freeway status, and the key that only Freeway uses.
 *
 * GET  /api/freeway/status                              - which key Freeway uses, and how its models are doing
 * POST /api/freeway/credential-marks/:moduleId/clear     - manually clear the bad-credential mark of a candidate's key
 * PUT  /api/freeway/own-key/:baseModuleId                - have Freeway use this further key and no other one
 * DELETE /api/freeway/own-key/:baseModuleId              - back to Automatic, without the instance made for it
 *
 * The status names keys the way the vault does and never contains a key. With a
 * locked vault it knows none, and that is an answer, not an error. The clear
 * route is a mutation, but only of mark rows in the Freeway quota ledger. It
 * works with a locked vault too, but then can't tell who else runs on that key.
 * The routes for the own key only write settings, which hold the name of the key
 * and no secret, so they don't ask for an open vault either.
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  freeTierProvider,
  freewayMayUse,
  getFreeTierSnapshot,
  type FreewayPriority,
  type FreewayStatusProvider,
  type KeyInfoMap,
} from '@zercade-dev/narn-shared';
import { asyncHandler } from '../http/index.js';
import { validateBody } from '../middleware/validate.js';
import { logger } from '../modules/M15-console-logger.js';
import { badVaultKey, defaultKeyOf, isKeyOfProvider } from '../modules/instance-keys.js';
import { removeFreewayOwnKey, setFreewayOwnKey } from '../modules/M32/own-key.js';
import { getSessionId } from '../middleware/session.js';
import { credentialStore } from '../modules/M16-credential-store.js';
import {
  defaultInstanceIdsFor,
  freewayCandidateIds,
  freewayCredentialKey,
  freewayModuleStatusOf,
  isFreewayProviderListed,
  loadBucketViews,
  loadFreewayPicks,
  modulesOnSameKey,
  rejectedModulesIn,
  type FreewayProviderPick,
} from '../modules/M32/bucket-source.js';
import { effectiveRemainingRequests } from '../modules/M32/selector.js';
import {
  effectiveSpeedMsPerString,
  overallScore,
  speedBand,
  speedScore,
  translationScore,
} from '../modules/M32/scoring.js';
import type { BucketView, FreewayModuleStatus } from '../modules/M32/types.js';
import { moduleRegistry, type ModuleMetadata } from '../modules/M6-module-registry.js';
import { getFreewayLedgerStore, getGlobalConfigStore } from '../storage/registry.js';
import { isCloudMode } from '../identity/registry.js';

export const freewayRouter: Router = Router();

type BucketStatusState = 'ready' | 'cooling' | 'exhausted' | 'disabled' | 'uncredentialed';

interface FreewayStatusBucket {
  bucketKey: string;
  providerKey: string;
  moduleId: string;
  modelId: string;
  qualityTier: 1 | 2 | 3 | 4;
  remainingRequests: number;
  remainingChars?: number;
  nextResetAt: number;
  state: BucketStatusState;
  disabledReason?: string;
  gatePassByLanguage?: Record<string, number>;
  /** Set when this bucket shares a day-scale pool with sibling buckets; equals providerKey. */
  poolKey?: string;
  /** The module/instance id actually serving this LIVE bucket. */
  dispatchModuleId?: string;
  /** Rounded 0-100 quality average; absent when nothing measured it. */
  translationScore?: number;
  /** Rounded 0-100 speed score; absent when speed is unmeasured. */
  speedScore?: number;
  /** Rounded 0-100 blend under the workspace priority; absent unless both halves are measured. */
  overallScore?: number;
  /** Present (true) when the model is slower than the "Too slow" cut-off. */
  tooSlow?: true;
}

/**
 * The informational scores for one bucket. Measured values are rounded here and
 * nowhere earlier, and an unmeasured score is left out rather than invented.
 */
function scoreFields(
  view: BucketView,
  priority: FreewayPriority,
): Pick<FreewayStatusBucket, 'translationScore' | 'speedScore' | 'overallScore' | 'tooSlow'> {
  const translation = translationScore(view);
  const ms = effectiveSpeedMsPerString(view);
  const speed = speedScore(ms);
  const overall = overallScore(translation, speed, priority);
  return {
    ...(translation !== undefined ? { translationScore: Math.round(translation) } : {}),
    ...(speed !== undefined ? { speedScore: Math.round(speed) } : {}),
    ...(overall !== undefined ? { overallScore: Math.round(overall) } : {}),
    ...(speedBand(ms) === 'too-slow' ? { tooSlow: true as const } : {}),
  };
}

/** disabledReason of a provider that is switched off in the Freeway panel. */
const FREEWAY_DISABLED_REASON = 'freeway-disabled';

/**
 * An active cooldown first, then exhaustion. Exhaustion is judged on whichever
 * counter this bucket's day-scale window actually governs: char-scale
 * (DeepL-style) buckets carry a real `remainingChars` (their
 * `remainingRequests` is the MAX_SAFE_INTEGER sentinel — see bucket-source.ts's
 * loadBucketViews — so it never signals exhaustion), request-scale buckets have
 * no `remainingChars` and are judged on the pool-clamped request stock instead
 * — the same figure the selector spends against, so a drained account-wide pool
 * doesn't render every sibling ready.
 */
function quotaState(view: BucketView, now: number): BucketStatusState {
  if (view.cooldownUntil !== undefined && view.cooldownUntil > now) return 'cooling';
  const exhausted =
    view.remainingChars !== undefined
      ? view.remainingChars === 0
      : effectiveRemainingRequests(view) === 0;
  return exhausted ? 'exhausted' : 'ready';
}

/** What is going on with a model: first with its provider, then with its own quota. */
function bucketState(
  view: BucketView,
  { disabled, pick }: FreewayProviderPick,
  now: number,
): Pick<FreewayStatusBucket, 'state' | 'disabledReason'> {
  if (disabled) return { state: 'disabled', disabledReason: FREEWAY_DISABLED_REASON };
  switch (pick.leftOut) {
    case undefined:
      return { state: quotaState(view, now) };
    case 'locked':
    case 'no-key':
    case 'instance-no-key':
      return { state: 'uncredentialed' };
    default:
      return { state: 'disabled', disabledReason: pick.leftOut };
  }
}

function toStatusBucket(
  view: BucketView,
  provider: FreewayProviderPick,
  now: number,
  priority: FreewayPriority,
): FreewayStatusBucket {
  return {
    bucketKey: view.bucketKey,
    providerKey: view.providerKey,
    moduleId: view.moduleId,
    modelId: view.modelId,
    qualityTier: view.qualityTier,
    remainingRequests: effectiveRemainingRequests(view),
    remainingChars: view.remainingChars,
    nextResetAt: view.nextResetAt,
    ...bucketState(view, provider, now),
    ...scoreFields(view, priority),
    ...(isFreewayProviderListed(provider)
      ? {
          gatePassByLanguage: view.stats.gatePassByLanguage,
          poolKey: view.poolKey,
          dispatchModuleId: provider.pick.moduleId,
        }
      : {}),
  };
}

function toStatusProvider(
  { providerKey, moduleId, chosenId, disabled, pick }: FreewayProviderPick,
  metadataOf: (moduleId: string) => ModuleMetadata | undefined,
  isRejected: (moduleId: string) => boolean,
  keyInfo: KeyInfoMap,
): FreewayStatusProvider {
  const provider = freeTierProvider(moduleId);
  const about = metadataOf(pick.moduleId ?? chosenId ?? moduleId);
  const { vaultKey, keySource, keyTier } = about ?? {};
  const candidates = freewayCandidateIds(moduleId, defaultInstanceIdsFor(moduleId));
  const keysOf = (ids: string[]): string[] => ids.flatMap((id) => metadataOf(id)?.vaultKey ?? []);
  return {
    providerKey,
    moduleId,
    chosenId,
    disabled,
    pickedModuleId: pick.moduleId,
    leftOut: pick.leftOut,
    key:
      vaultKey && keySource
        ? { source: keySource, name: keyInfo[vaultKey]?.name, tier: keyTier }
        : undefined,
    // Without a key it is the one to add: an instance's own, else the global one.
    keyName: vaultKey ?? about?.requiredEnvVars[0],
    hasAnyKey: keysOf(candidates).length > 0,
    needsMark:
      !disabled &&
      pick.leftOut === undefined &&
      keyTier === undefined &&
      provider !== undefined &&
      !freewayMayUse(provider, 'billed'),
    rejectedKeys: [...new Set(keysOf(candidates.filter(isRejected)))],
    freeKeySuffix: provider?.freeKeySuffix,
  };
}

/**
 * What is known about the modules in a session. The panel belongs to the
 * workspace, so no project's switches count here.
 */
async function modulesIn(sessionId: string | undefined): Promise<{
  metadataOf: (moduleId: string) => ModuleMetadata | undefined;
  moduleStatus: (moduleId: string) => FreewayModuleStatus | undefined;
}> {
  const global = await getGlobalConfigStore().load();
  const metadataOf = (moduleId: string): ModuleMetadata | undefined =>
    moduleRegistry.getMetadata(moduleId, sessionId, true, global);
  return {
    metadataOf,
    moduleStatus: (moduleId) => {
      const meta = metadataOf(moduleId);
      return meta && freewayModuleStatusOf(meta, meta.enabled && meta.active);
    },
  };
}

// GET /api/freeway/status — what the panel shows.
freewayRouter.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const now = Date.now();
    const sessionId = getSessionId(res);
    const { metadataOf, moduleStatus } = await modulesIn(sessionId);
    const { freewayPriority } = await getGlobalConfigStore().getSettings();
    const ledger = getFreewayLedgerStore();
    const bucketStates = await ledger.listBuckets();
    const deps = { ledger, bucketStates, cloudMode: isCloudMode() };

    const picks = await loadFreewayPicks({ ...deps, moduleStatus });
    // The providers a run can use come first.
    picks.sort((a, b) => Number(isFreewayProviderListed(b)) - Number(isFreewayProviderListed(a)));

    // Every model gets a row, also those of a provider that is left out. So the
    // quotas are read as if Freeway could use them all, and `picks` says the rest.
    const views = await loadBucketViews(now, {
      ...deps,
      moduleStatus: () => ({ credentialed: true, enabled: true }),
      freewayInstanceOverrides: {},
      freewayDisabledProviders: new Set(),
    });

    const buckets = picks.flatMap((provider) =>
      views
        .filter((view) => view.providerKey === provider.providerKey)
        .map((view) => toStatusBucket(view, provider, now, freewayPriority ?? 'balanced')),
    );
    const keyInfo = sessionId ? credentialStore.keyInfo(sessionId) : {};
    const isRejected = rejectedModulesIn(bucketStates);
    const providers = picks.map((p) => toStatusProvider(p, metadataOf, isRejected, keyInfo));

    res.json({ buckets, providers, generatedAt: now });
  }),
);

/**
 * Every module id the ledger's bad-credential mark could legitimately be
 * keyed on right now: each free-tier provider's own candidate set
 * ({@link freewayCandidateIds}), unioned across providers. Computed fresh per
 * request — instance registration can change between requests, and this is
 * only ever a handful of providers/instances, not worth caching.
 */
function validCredentialMarkIds(): Set<string> {
  const snapshot = getFreeTierSnapshot();
  const ids = new Set<string>();
  for (const provider of Object.values(snapshot.providers)) {
    for (const id of freewayCandidateIds(
      provider.moduleId,
      defaultInstanceIdsFor(provider.moduleId),
    )) {
      ids.add(id);
    }
  }
  return ids;
}

// POST /api/freeway/credential-marks/:moduleId/clear — manual recovery path
// alongside clearFreewayCredentialMarks' automatic one (fired when the vault
// writes a matching credential). Lets a user unstick a bucket stuck reporting
// bad credentials without having to re-save (or already know) the exact
// vault key that would trigger the automatic clear. It goes for every module on
// the same key. With a mark left on one of them the panel would still call the
// key rejected that Freeway uses again.
freewayRouter.post(
  '/credential-marks/:moduleId/clear',
  asyncHandler(async (req, res) => {
    const { moduleId } = req.params;
    // moduleId is a path param, so it must be checked against the real
    // candidate set before it ever reaches the ledger — otherwise a caller
    // could write an arbitrary `credential::<anything>` row.
    if (!validCredentialMarkIds().has(moduleId)) {
      res.status(400).json({
        error: 'not-freeway-candidate',
        message: `Not a Freeway candidate module id: ${moduleId}`,
      });
      return;
    }
    const { moduleStatus } = await modulesIn(getSessionId(res));
    const ledger = getFreewayLedgerStore();
    for (const id of modulesOnSameKey(moduleId, { moduleStatus })) {
      await ledger.setDisabled(freewayCredentialKey(id), null);
    }
    res.json({ cleared: true, moduleId });
  }),
);

const ownKeyBodySchema = z.object({ vaultKey: z.string().max(200) });

// PUT /api/freeway/own-key/:baseModuleId — asked for after the key was saved.
// Doing it twice changes nothing, and completes a first time that broke off.
freewayRouter.put(
  '/own-key/:baseModuleId',
  validateBody(ownKeyBodySchema),
  asyncHandler(async (req, res) => {
    const baseModuleId = req.params.baseModuleId as string;
    const { vaultKey } = req.body as z.infer<typeof ownKeyBodySchema>;
    const module = moduleRegistry.getMetadata(baseModuleId);
    if (!module || freeTierProvider(baseModuleId)?.moduleId !== baseModuleId) {
      res.status(400).json({
        error: 'not-freeway-provider',
        message: `Freeway has no free models of this module: ${baseModuleId}`,
      });
      return;
    }
    if (!module.instanceable) {
      res.status(400).json({
        error: 'module-not-instanceable',
        message: `Module does not support named instances: ${baseModuleId}`,
      });
      return;
    }
    // Everything else runs on the default key, so it can't be Freeway's own.
    if (!isKeyOfProvider(baseModuleId, vaultKey) || vaultKey === defaultKeyOf(baseModuleId)) {
      res.status(400).json(badVaultKey(baseModuleId));
      return;
    }
    const instanceId = await setFreewayOwnKey(baseModuleId, vaultKey);
    if (instanceId === undefined) {
      res.status(409).json({
        error: 'own-choice',
        message: `Somebody chose an instance for Freeway: ${baseModuleId}`,
      });
      return;
    }
    logger.info('freeway:own-key-set', { instanceId });
    res.json({ instanceId });
  }),
);

// DELETE /api/freeway/own-key/:baseModuleId — the key itself stays in the vault.
freewayRouter.delete(
  '/own-key/:baseModuleId',
  asyncHandler(async (req, res) => {
    await removeFreewayOwnKey(req.params.baseModuleId as string);
    res.status(204).end();
  }),
);
