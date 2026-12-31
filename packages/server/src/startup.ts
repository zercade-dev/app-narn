import type { ModuleInstance } from '@zercade-dev/narn-shared';
import { logger } from './modules/M15-console-logger.js';
import { moduleRegistry } from './modules/M6-module-registry.js';
import type { StaticModuleEntry } from './modules/M6-module-registry.js';
import { STATIC_MODULES } from './modules/module-index.js';
import { isCloudMode } from './identity/registry.js';
import { runInstanceMigration } from './modules/M27-instance-migration.js';
import { runEndpointTypeMigration } from './modules/M27b-endpoint-type-migration.js';
import { getGlobalConfigStore, getMigrationPool, runMigrations } from './storage/index.js';
import { NoTenantContextError, runWithTenant } from './storage/pg/tenant-context.js';
import { hasLegacyTrustCfClientIp } from './config/env.js';
import { startSync } from './sync/local/engine.js';
import { InstancesUnavailableError } from './types/errors.js';

/** The single tenant this local app runs as (mirrors the test harness default). */
const LOCAL_TENANT = 'local';

/**
 * The modules to load for this deployment. In multi-tenant cloud mode, any
 * module whose manifest sets `cloudDisabled` is excluded; the local single-user
 * app loads everything. Copilot is the first opt-out: its bundled CLI keeps one
 * process-global `COPILOT_HOME` (session/cache state + a keytar plaintext-token
 * fallback on a headless host) that would be shared across tenants in the single
 * cloud process. Pure + exported for unit testing.
 */
export function selectActiveModules(
  modules: StaticModuleEntry[],
  cloud: boolean,
): StaticModuleEntry[] {
  return cloud ? modules.filter((m) => !m.manifest.cloudDisabled) : modules;
}

/** Needs no database: it only builds the modules that are compiled in. */
export function loadModules(): void {
  const activeModules = selectActiveModules(STATIC_MODULES, isCloudMode());
  moduleRegistry.loadStatic(activeModules);
  logger.info('module:static-load-complete', {
    loaded: activeModules.map((m) => m.manifest.id),
  });
}

// Runs the post-migration module load + the non-fatal idempotent migrations of a
// local NARN. The web version has no use for the tenant 'local' and skips this.
// Instance/endpoint-migration failures stay warn-only (behavior preserved); a
// missing tenant context, however, is a boot-time programming/config bug, so it
// is re-thrown to become fatal in index.ts (defense-in-depth — after the
// runWithTenant wrap below this path no longer throws it).
export async function loadModulesAndInstances(): Promise<void> {
  // The server listens already, and no later request reads the local tenant's
  // instances again. Without modules there is nothing a run could pick meanwhile.
  await waitForLocalInstances();
  loadModules();
  // This local, single-user app runs as exactly one tenant ('local' — the same
  // RLS GUC the request middleware and the test harness establish), so the boot
  // path provisions that one tenant. (For cloud mode, where the tenant is the
  // authenticated user, this same `initTenant` runs lazily per user via
  // `ensureTenantProvisioned` instead — see ./storage/ensure-provisioned.ts.)
  await initTenant(LOCAL_TENANT);
}

/** How long the boot waits between its tries to read the instances, in ms. */
const BOOT_RETRY_WAITS_MS = [1000, 2000, 4000, 8000];

/** Waits until the local tenant's instances can be read, if the database is away for a moment. */
async function waitForLocalInstances(): Promise<void> {
  const read = () => runWithTenant({ userId: LOCAL_TENANT }, readInstances);
  for (const waitMs of BOOT_RETRY_WAITS_MS) {
    try {
      await read();
      return;
    } catch (err) {
      if (!(err instanceof InstancesUnavailableError)) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  await read();
}

async function readInstances(): Promise<ModuleInstance[]> {
  try {
    return await getGlobalConfigStore().listModuleInstances();
  } catch (err) {
    if (err instanceof NoTenantContextError) throw err;
    logger.warn(`Failed to load module instances: ${String(err)}`);
    throw new InstancesUnavailableError(err);
  }
}

/**
 * Provision a single tenant: run the (idempotent) M27 instance migration + the
 * M27b endpoint-type backfill, then register the resulting `<base>:default`
 * module instances in M6 — all inside that tenant's RLS context.
 *
 * Everything here touches the TenantDb-wrapped registry stores (the M27/M27b
 * migrations + listModuleInstances), so it needs an ambient tenant or every
 * .query() fails closed with NoTenantContextError; the `runWithTenant({ userId })`
 * wrap supplies it. Instance/endpoint-migration failures stay warn-only
 * (behavior preserved); a missing tenant context, however, is a programming bug
 * and is re-thrown to become fatal in the caller (defense-in-depth — after the
 * wrap this path no longer throws it). While the instances can't be read or the
 * modules aren't loaded, it throws an {@link InstancesUnavailableError}: the
 * tenant isn't provisioned then. An instance whose base module no longer exists
 * is only logged, so it doesn't lock its owner out.
 *
 * Idempotent: a re-run is a no-op once M27 has stamped the tenant's
 * `schemaVersion`. Boot calls `initTenant('local')`; cloud calls it per user.
 */
export async function initTenant(userId: string): Promise<void> {
  if (!moduleRegistry.isLoaded) {
    throw new InstancesUnavailableError(new Error('the modules are not loaded yet'));
  }
  await runWithTenant({ userId }, async () => {
    const activeModules = selectActiveModules(STATIC_MODULES, isCloudMode());
    const instanceableBaseIds = new Set(
      activeModules.filter((m) => m.manifest.instanceable !== false).map((m) => m.manifest.id),
    );
    await runInstanceMigration(instanceableBaseIds, (baseId) => {
      const name = activeModules.find((m) => m.manifest.id === baseId)?.manifest.name ?? baseId;
      return name;
    }).catch(rethrowMissingTenant('Instance migration failed'));
    await runEndpointTypeMigration().catch(rethrowMissingTenant('Endpoint-type migration failed'));
    for (const instance of await readInstances()) {
      try {
        moduleRegistry.registerInstance(instance);
      } catch (err) {
        logger.warn('module:instance-register-failed', {
          instanceId: instance.instanceId,
          error: String(err),
        });
      }
    }
  });
}

/**
 * Warn-and-swallow handler for the non-fatal boot migrations, EXCEPT a
 * NoTenantContextError: that signals a missing ambient tenant at boot (a
 * programming/config bug, not a tolerable data hiccup), so it is logged at
 * ERROR and re-thrown to fire the fatal process.exit(1) in index.ts.
 */
function rethrowMissingTenant(label: string): (err: unknown) => void {
  return (err: unknown) => {
    if (err instanceof NoTenantContextError) {
      logger.error(`${label}: missing tenant context at startup`, { error: String(err) });
      throw err;
    }
    logger.warn(`${label}: ${String(err)}`);
  };
}

// Schema migrations are mandatory: a failure here means the server cannot serve
// any store correctly, so it is FATAL (not a warn). So is, for a local NARN, a
// database that goes on refusing to say which instances there are. Everything else
// after migrations is best-effort and stays non-fatal inside loadModulesAndInstances.
export async function startupSequence(): Promise<void> {
  if (hasLegacyTrustCfClientIp()) {
    console.error(
      '[narn] TRUST_CF_CLIENT_IP is set but is no longer read — it was renamed to ' +
        'TRUST_PROXY_CLIENT_IP. Proxy client-IP headers are currently NOT trusted. ' +
        'Rename the variable to restore the previous behavior.',
    );
  }
  // The server listens already. In the web version requests provision their tenant,
  // which takes the modules, so they come before anything that waits.
  const isWeb = isCloudMode();
  if (isWeb) loadModules();
  await runMigrations(getMigrationPool()); // superuser DDL connection; falls back to DATABASE_URL if MIGRATION_DATABASE_URL unset
  if (isWeb) return;
  await loadModulesAndInstances();
  await runWithTenant({ userId: LOCAL_TENANT }, startSync).catch(
    rethrowMissingTenant('Copies of web projects are not synced'),
  );
}
