import { promises as fsp } from 'node:fs';
import { resolve } from 'node:path';
import { getModelsCacheBase } from '../config/env.js';
import { resolveProjectPath } from './project-path.js';

// Caches live under <cwd>/.cache so the permission sandbox (start:secure) can
// allowlist a single directory instead of individual files in the server root.
// CWD is packages/server/ for both `pnpm dev` and `start:secure`.
// Honors MODELS_CACHE_DIR so the read-only cloud container can point the cache at
// a writable tmpfs (/tmp/...); defaults to <cwd>/.cache locally so the start:secure
// single-dir allowlist (see note above) is unchanged.
const MODELS_CACHE_DIR = resolve(getModelsCacheBase(), '.cache');

/**
 * The model-cache is written using one tenant's BYOK token (it embeds the
 * provider model list + token-derived state), so it MUST be tenant-scoped —
 * otherwise tenant B serves (and can poison) tenant A's cache on a shared
 * filesystem. Files live at `<cwd>/.cache/<tenantId>/<id>-models-cache.json`.
 * In local mode the tenant is 'local', so this is `<cwd>/.cache/local`.
 */
export function modelsCacheDirOf(tenantId: string): string {
  // Validate `tenantId` as a single safe path segment (defense-in-depth).
  return resolveProjectPath(MODELS_CACHE_DIR, tenantId);
}

/** The file with the list of models of a module or an instance. */
export function modelsCachePathOf(tenantId: string, id: string): string {
  return resolveProjectPath(modelsCacheDirOf(tenantId), `${id}-models-cache.json`);
}

/** The next request asks the provider again. */
export async function forgetModels(tenantId: string, id: string): Promise<void> {
  await fsp.rm(modelsCachePathOf(tenantId, id), { force: true });
}
