/**
 * Shared module/model selection for the background AI-review engines (M25
 * JudgeEngine, M26 SourceReviewEngine). Both pick a capable module with the
 * same precedence — an explicit requested id, else the cheapest enabled module
 * that implements the wanted capability — and apply the same per-run overrides
 * (model, reasoning-effort, verbose log sink, global requests-per-second). Only
 * the capability predicate and the thrown error type differ, so they are passed
 * in by the caller.
 */
import {
  type AiRunModuleSelection,
  type CostTier,
  type GlobalConfig,
  type Project,
  type ProjectModuleConfigEntry,
  type TranslationModule,
  toErrorMessage,
} from '@zercade-dev/narn-shared';
import { sanitizeLogObject } from '../M16-credential-store.js';
import type { ModuleRegistry } from '../M6-module-registry.js';
import { resolveEffectiveModuleConfig } from '../M19-global-config-store.js';
import { pickableUnasked, savedModuleNow } from '../unchosen-module.js';
import { selectBackgroundBucket } from '../M32/background-select.js';
import {
  freewayKeyReader,
  freewayModuleOverrides,
  freewayModuleStatusOf,
  loadBucketViews,
  type BucketSourceDeps,
} from '../M32/bucket-source.js';
import { offInProjectMessage } from '../M32/left-out.js';
import { badCredentialModule, offInProjectModule } from '../M32/resolve.js';
import type { BucketView, DifficultyBand, FreewayModuleStatus } from '../M32/types.js';

/** Cheapest-first ordering used to rank enabled modules when none is requested. */
export const COST_TIER_ORDER: Record<CostTier, number> = { free: 0, low: 1, medium: 2, high: 3 };

/** Matches the AI SDK provider module's `log` config option (see core.ts). */
export type ModuleLogFn = (
  level: 'info' | 'warn' | 'error',
  message: string,
  meta?: Record<string, unknown>,
) => void;

export interface SelectCapableModuleOptions {
  /** Explicit module id; when set, only that module is considered. */
  requestedId?: string;
  /** Per-run model override (module config key `model`). */
  requestedModel?: string;
  /** Per-run reasoning-effort override (module config key `reasoningEffort`). */
  requestedEffort?: string;
  /** When true, force the module's verbose logging on for this run. */
  verbose?: boolean;
  /** Sink for the module's verbose output (server console + UI capture). */
  logSink?: ModuleLogFn;
  /** Predicate that decides whether a built module can perform the wanted work. */
  capability: (module: TranslationModule) => boolean;
  /** Builds the error thrown when no candidate is capable. */
  notPossible: (message: string) => Error;
  /**
   * Message used when a specific module was requested but cannot do the work
   * (e.g. `module "x" cannot judge translations`); the requested id is prefixed.
   * Optional: callers that never surface a requested-module failure (the
   * free-tier resolver skips such a bucket instead of throwing) omit it.
   */
  requestedFailLabel?: string;
  /** Message used when no module is requested and none is capable. */
  noneAvailableMessage: string;
  /**
   * Config values applied LAST, after the effective global/project config and
   * every per-run override — so they win over user configuration in both
   * directions. Freeway uses this for the dispatch settings it manages itself
   * from snapshot facts about the chosen model; ordinary selection leaves it
   * unset.
   */
  configOverrides?: Record<string, unknown>;
  /**
   * Counts the instances made for Freeway as well. Only for asking whether there
   * is anything to choose from, never for a run.
   */
  alsoMadeForFreeway?: boolean;
}

/**
 * The part of a saved module selection that still applies to this run. A saved
 * model and effort belong to the saved module, so they are dropped when the run
 * asks for a different module: that module's own configured model applies instead.
 */
export function savedTuningForRequest(
  requestedModuleId: string | undefined,
  saved: AiRunModuleSelection | undefined,
): { model?: string; reasoningEffort?: string } {
  if (requestedModuleId !== undefined && requestedModuleId !== saved?.moduleId) return {};
  return saved ?? {};
}

/**
 * The module of a run: the one asked for, else the saved one. The app also sends
 * the saved one along, so asking for that counts as saved ({@link savedModuleNow}).
 */
export function requestedOrSavedModule(
  requestedId: string | undefined,
  saved: AiRunModuleSelection | undefined,
  registry: Pick<ModuleRegistry, 'listModules'>,
  sessionId: string | undefined,
): string | undefined {
  const savedId = saved?.moduleId;
  if (savedId === undefined || (requestedId ?? savedId) !== savedId) return requestedId;
  const modules = registry.listModules(sessionId);
  return savedModuleNow(savedId, (id) =>
    modules.some((m) => m.id === id && m.linkedKey !== undefined),
  );
}

/**
 * Picks a capable module/model. Precedence: an explicit `requestedId`, else the
 * cheapest enabled+active module whose built instance satisfies `capability`,
 * out of those that {@link pickableUnasked} leaves.
 * Throws `notPossible(...)` when nothing qualifies.
 */
export function selectCapableModule(
  registry: Pick<ModuleRegistry, 'listModules' | 'createWithConfig'>,
  project: Project,
  global: GlobalConfig,
  sessionId: string | undefined,
  options: SelectCapableModuleOptions,
): { module: TranslationModule; moduleId: string } {
  const projectEntries = project.moduleConfigs as Record<
    string,
    ProjectModuleConfigEntry | undefined
  >;
  const { requestedId, requestedModel, requestedEffort, verbose, logSink, capability } = options;
  const configOverrides = options.configOverrides ?? {};
  const modules = registry.listModules(sessionId);
  const candidates = requestedId
    ? modules.filter((m) => m.id === requestedId)
    : (options.alsoMadeForFreeway
        ? modules
        : pickableUnasked(modules, (id) => modules.find((m) => m.id === id))
      )
        .filter((m) => {
          const effective = resolveEffectiveModuleConfig(m.id, global, projectEntries[m.id]);
          return effective.enabled && effective.active !== false;
        })
        .sort((a, b) => COST_TIER_ORDER[a.costTier] - COST_TIER_ORDER[b.costTier]);

  for (const candidate of candidates) {
    const effective = resolveEffectiveModuleConfig(
      candidate.id,
      global,
      projectEntries[candidate.id],
    );
    const overrides: Record<string, unknown> = {};
    if (requestedModel) overrides.model = requestedModel;
    if (requestedEffort) overrides.reasoningEffort = requestedEffort;
    if (verbose) overrides.verbose = true;
    // Always route the module's log output to the run's log sink (server
    // console + UI capture): a module whose CONFIG sets verbose:true is then
    // captured to the run sidecar too, not just per-run verbose overrides.
    if (logSink) overrides.log = logSink;
    const rps = global.settings?.requestsPerSecond;
    const module = registry.createWithConfig(
      candidate.id,
      {
        ...effective.config,
        ...(typeof rps === 'number' && rps > 0 ? { requestsPerSecond: rps } : {}),
        ...overrides,
        ...configOverrides,
      },
      sessionId,
    );
    if (module && capability(module)) {
      return { module, moduleId: candidate.id };
    }
  }
  throw options.notPossible(
    requestedId
      ? (options.requestedFailLabel ?? options.noneAvailableMessage)
      : options.noneAvailableMessage,
  );
}

/** A background run bound to one free-tier bucket for its whole duration. */
export interface FreewayBackgroundSelection {
  module: TranslationModule;
  /** The concrete module/instance id the bucket dispatches to. */
  moduleId: string;
  /** The bucket's model id — the quota being spent. */
  modelId: string;
  /** Ledger key of the bucket this run spends against. */
  bucketKey: string;
  /**
   * The selected bucket's view, as it stood at selection. Carried so a caller
   * can size its batches to the bucket it actually landed on (maxBatch /
   * charBudget / batchCeiling / remaining stock) instead of a flat constant.
   * A point-in-time snapshot like every other BucketView — a mid-run re-route
   * replaces it, it is never refreshed in place.
   */
  bucket: BucketView;
  /**
   * The bucket-source deps this resolution actually ran with — the caller's
   * own overrides plus the session-scoped `moduleStatus` built below. Carried
   * so that everything the run does against the ledger LATER (per-call debits,
   * cools, and the pre-dispatch minute gate, which re-reads the live bucket
   * views) asks the question the way selection asked it. Passing the bare
   * overrides instead would fall back to `defaultModuleStatus`, which knows
   * nothing of this session's credentials or the workspace's enablement and
   * reports every module disabled — leaving the caller with an EMPTY bucket
   * list and no way to notice, since nothing throws.
   */
  deps: BucketSourceDeps;
}

export interface SelectFreewayBackgroundOptions extends SelectCapableModuleOptions {
  /** Difficulty band the run is scored at; defaults to the background band. */
  band?: DifficultyBand;
  /** Bucket-source overrides (ledger / module status / cloud mode) for tests. */
  deps?: BucketSourceDeps;
  /** Evaluation instant; defaults to now. */
  now?: number;
  /** Reserve forwarded to {@link selectBackgroundBucket}; defaults there. */
  reserveRequests?: number;
  /**
   * Target languages the run will work in, forwarded to the selector's
   * exclude-only language filter. Only the judge engine knows these at
   * selection time; every other background caller omits it.
   */
  languages?: readonly string[];
}

/**
 * Session-scoped `moduleStatus` for the bucket source: enablement from the
 * effective (workspace + project) module config, credentials from the
 * registry's per-session metadata. Mirrors the equivalent closure the
 * translation engine threads into its own bucket loads, but built from
 * `listModules` so it works with the narrowed registry the background engines
 * hold.
 */
function backgroundModuleStatus(
  registry: Pick<ModuleRegistry, 'listModules'>,
  project: Project,
  global: GlobalConfig,
  sessionId: string | undefined,
): (moduleId: string) => FreewayModuleStatus | undefined {
  const projectEntries = project.moduleConfigs as Record<
    string,
    ProjectModuleConfigEntry | undefined
  >;
  // One registry sweep for the whole resolution rather than one per candidate.
  const metadata = new Map(registry.listModules(sessionId, true).map((m) => [m.id, m]));
  return (moduleId: string) => {
    const meta = metadata.get(moduleId);
    if (!meta) return undefined;
    const effective = resolveEffectiveModuleConfig(moduleId, global, projectEntries[moduleId]);
    return freewayModuleStatusOf(meta, effective.enabled && effective.active !== false);
  };
}

/**
 * What Freeway goes by in a background run: the keys of the session, their marks
 * and the switches in `project` and `global`. The keys are looked up here, so a
 * run that wants to know how things are now builds this again.
 */
export function freewayBackgroundDeps(
  registry: Pick<ModuleRegistry, 'listModules'>,
  project: Project,
  global: GlobalConfig,
  sessionId: string | undefined,
  overrides: BucketSourceDeps = {},
): BucketSourceDeps {
  return {
    ...overrides,
    moduleStatus:
      overrides.moduleStatus ?? backgroundModuleStatus(registry, project, global, sessionId),
    keyOf:
      overrides.keyOf ??
      freewayKeyReader(
        (moduleId) =>
          registry.listModules(sessionId, true).find((m) => m.id === moduleId)?.vaultKey,
        sessionId,
      ),
  };
}

/**
 * Resolves the free-tier target for a background run: the adequate bucket the
 * selector hands back once it has minimized the share of a bucket's own
 * remaining free stock the run would consume AND applied the background
 * reserve (which can deflect a top-ranked tier-4 bucket to a lower-tier
 * fallback), whose module can actually do this kind of work, built with the
 * run's per-run overrides exactly as {@link selectCapableModule} would have
 * built an explicitly requested module. Called ONCE at run start — the run
 * keeps the returned binding for its whole duration.
 *
 * Buckets are tried in the selector's order and one is skipped when its module
 * cannot be built or fails the capability predicate (classical MT can't judge,
 * for instance). Throws `options.notPossible(...)` when nothing is eligible, so
 * the caller reports its ordinary module-unavailable failure instead of
 * silently spending a paid module's quota.
 */
export async function selectFreewayBackgroundModule(
  registry: Pick<ModuleRegistry, 'listModules' | 'createWithConfig'>,
  project: Project,
  global: GlobalConfig,
  sessionId: string | undefined,
  options: SelectFreewayBackgroundOptions,
): Promise<FreewayBackgroundSelection> {
  const now = options.now ?? Date.now();
  const deps = freewayBackgroundDeps(registry, project, global, sessionId, options.deps);
  const buckets = await loadBucketViews(now, deps);
  const remaining = [...buckets];
  const selectOpts = {
    ...(options.band !== undefined ? { band: options.band } : {}),
    ...(options.reserveRequests !== undefined ? { reserveRequests: options.reserveRequests } : {}),
    ...(options.languages !== undefined ? { languages: options.languages } : {}),
    onFallback: (reason: 'languages') => {
      options.logSink?.('warn', 'freeway: language filter left no candidates', {
        reason,
        languages: options.languages?.join(','),
        candidates: remaining.length,
      });
    },
  };
  // The bucket's module as this run would use it. Throws if it can't do the work.
  const build = (bucket: BucketView, inProject: Project) =>
    selectCapableModule(registry, inProject, global, sessionId, {
      ...options,
      // Dispatch through the resolved instance, not the bare base — see
      // BucketView.dispatchModuleId.
      requestedId: bucket.dispatchModuleId ?? bucket.moduleId,
      // The bucket's model is the quota being spent, so it wins over any
      // per-run model override (which named a different provider's model).
      requestedModel: bucket.modelId,
      // Same Freeway-managed dispatch settings the translate path applies:
      // a per-model upstream fact outranks the workspace's own config.
      configOverrides: {
        ...options.configOverrides,
        ...freewayModuleOverrides(bucket.moduleId, bucket.modelId),
      },
    });
  /** The name of the instance that only its switch in the project keeps away. */
  const offInProject = async (): Promise<string | undefined> => {
    const capable = (views: readonly BucketView[], inProject: Project): BucketView[] =>
      views.filter((bucket) => {
        try {
          build(bucket, inProject);
          return true;
        } catch {
          return false;
        }
      });
    // As for translations: the panel names a rejected key, and that is what to fix then.
    if (badCredentialModule(capable(buckets, project), []) !== undefined) return undefined;
    const inWorkspace = { ...project, moduleConfigs: {} };
    const workspace = capable(
      await loadBucketViews(
        now,
        freewayBackgroundDeps(registry, inWorkspace, global, sessionId, options.deps),
      ),
      inWorkspace,
    );
    // Languages only decide which bucket is better, so without a better one any will do.
    const moduleId =
      offInProjectModule(buckets, workspace, options.languages ?? []) ??
      offInProjectModule(buckets, workspace, []);
    if (moduleId === undefined) return undefined;
    return registry.listModules(sessionId, true).find((m) => m.id === moduleId)?.name ?? moduleId;
  };
  while (remaining.length > 0) {
    const selection = selectBackgroundBucket(remaining, now, selectOpts);
    if (!selection) break;
    const { bucket } = selection;
    remaining.splice(remaining.indexOf(bucket), 1);
    try {
      const built = build(bucket, project);
      return { ...built, modelId: bucket.modelId, bucketKey: bucket.bucketKey, bucket, deps };
    } catch (err) {
      // This bucket's module can't be built or can't do this work — try the
      // next one the selector offers rather than failing the whole run on it.
      // Leave a breadcrumb so a resolution that walked past several buckets
      // is explainable; the reason is value-scrubbed like every other logged
      // provider error.
      options.logSink?.('warn', 'freeway: skipping bucket', {
        bucketKey: bucket.bucketKey,
        reason: sanitizeLogObject({ m: toErrorMessage(err) }).m,
      });
      continue;
    }
  }

  // Only words the failure better, so nothing that goes wrong here may replace it.
  const off = await offInProject().catch(() => undefined);
  throw options.notPossible(
    off === undefined ? options.noneAvailableMessage : offInProjectMessage(off),
  );
}
