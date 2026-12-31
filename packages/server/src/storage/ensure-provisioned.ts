// Lazy per-tenant provisioning guard.
//
// A cloud composition root's CloudIdentityProvider.resolve() calls
// `ensureTenantProvisioned(userId)` on the first authenticated request (after
// verifying the JWT, before returning the identity) so the tenant's
// GlobalConfig defaults + `<base>:default` module instances exist before any
// store is touched under that tenant. Local mode never calls it (the boot
// path provisions 'local' directly via initTenant).
import { rmSync } from 'node:fs';
import { moduleRegistry } from '../modules/M6-module-registry.js';
import { initTenant } from '../startup.js';
import { modelsCacheDirOf } from '../utils/models-cache-dir.js';
import { runWithTenant } from './pg/tenant-context.js';
import { getGlobalConfigStore } from './registry.js';

// Per-process "already provisioned" set. A second request for a known tenant
// skips re-entering initTenant — an OPTIMIZATION, not the correctness boundary:
// initTenant is itself idempotent (M27's schemaVersion no-op), so a fresh process
// / restart (with an empty set) safely re-checks rather than re-provisioning.
const provisioned = new Set<string>();

// First requests that come at the same moment share one loading. A slower second
// one could register the instances again as they were before a change, and one of
// them would run on the key it had then.
const underWay = new Map<string, Promise<void>>();

/**
 * Provision `userId`'s tenant exactly once per process. Establishes the tenant's
 * RLS context and runs the idempotent {@link initTenant}. `resolve()` runs OUTSIDE
 * any tenant context, so this opens its own via `runWithTenant`.
 */
export async function ensureTenantProvisioned(userId: string): Promise<void> {
  if (provisioned.has(userId)) return;
  const shared = underWay.get(userId);
  if (shared) return shared;
  const provisioning = runWithTenant({ userId }, () => initTenant(userId));
  underWay.set(userId, provisioning);
  const isLatest = () => underWay.get(userId) === provisioning;
  try {
    await provisioning;
    // Add only AFTER a successful provision, so a transient failure (e.g. a DB
    // hiccup) leaves the tenant un-marked and the next request retries. One that
    // was erased meanwhile stays un-marked too.
    if (isLatest()) provisioned.add(userId);
  } finally {
    if (isLatest()) underWay.delete(userId);
  }
}

/**
 * The other half of erasing a tenant: `teardownTenant` empties the database, this
 * empties what the process still holds in memory about them and the stored lists of
 * models, so none of it is served again.
 */
export function forgetTenant(userId: string): void {
  provisioned.delete(userId);
  underWay.delete(userId);
  getGlobalConfigStore().forget(userId);
  moduleRegistry.forgetTenant(userId);
  rmSync(modelsCacheDirOf(userId), { recursive: true, force: true });
}

/** Test seam — clear the per-process guard so each test starts unprovisioned. */
export function __resetProvisionedForTests(): void {
  provisioned.clear();
  underWay.clear();
}
