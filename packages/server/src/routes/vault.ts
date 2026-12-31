import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { validateBody } from '../middleware/validate.js';
import { credentialStore } from '../modules/M16-credential-store.js';
import { clearFreewayCredentialMarks, loadEnvVarLookup } from '../modules/M32/bucket-source.js';
import {
  applyKeyInfo,
  getFreeTierSnapshot,
  maskSecret,
  parseKeyInfoPatch,
  readKeyInfo,
  tierOfKey,
  toErrorMessage,
  type KeyInfoMap,
  type KeyInfoPatch,
} from '@zercade-dev/narn-shared';
import { validatePasswordStrength } from '../utils/password-validation.js';
import {
  createEmptyVaultFile,
  decryptVault,
  encryptVault,
  type VaultPayload,
} from '../modules/M18-vault.js';
import { CHANGE_WAIT, pinInstanceKeys } from '../modules/instance-keys.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import { getSessionId, getIdentity } from '../middleware/session.js';
import { auditLogger } from '../services/audit-logger.js';
import { logger } from '../modules/M15-console-logger.js';
import { asyncHandler } from '../http/index.js';
import { getVaultStore, isCloudMode } from '../identity/registry.js';
import { DeviceNotEnrolledError } from '../types/errors.js';
import { rateLimiter } from '../middleware/rate-limiter.js';
import { sessionCookie, clearSessionCookie } from '../identity/session-cookie.js';
import { clientIp } from '../middleware/client-ip.js';
import { getCurrentTenant } from '../storage/pg/tenant-context.js';
import { isRateLimitDisabled } from '../config/env.js';

export const vaultRouter: Router = Router();

/**
 * Key for the M16 failed-unlock lockout bucket. Mirrors the rate-limiter's
 * `rateLimitKey`: in cloud mode the tenant id, so tenants behind the
 * shared cloud proxy each get their own lockout instead of collapsing onto the
 * proxy IP (one tenant's failed unlocks would otherwise lock out everyone).
 * Open-core / pre-auth: `getCurrentTenant()` is undefined → plain client IP →
 * unchanged single-user behavior. The identity middleware has already resolved
 * the tenant before this route in cloud mode.
 */
export function lockoutKey(req: Request): string {
  if (isCloudMode()) {
    const tenant = getCurrentTenant();
    if (tenant?.userId) return tenant.userId;
  }
  return clientIp(req);
}

/** Sensible default when the create-vault form's name field is left blank. */
const DEFAULT_VAULT_NAME = 'My Vault';

const unlockSchema = z.object({
  password: z.string().min(12, 'Password must be at least 12 characters'),
  // Only meaningful on FIRST unlock (vault creation) — see the `!vault` branch
  // below. Ignored (never overwrites an existing vault's name) once a vault
  // already exists.
  name: z.string().trim().max(100).optional(),
});
const credentialUpdateSchema = z.object({
  updates: z.record(z.string(), z.string().nullable()),
  // Checked by `parseKeyInfoPatch`, and only once the password has been.
  keyInfo: z.unknown().optional(),
});

/**
 * The session's names and marks as a client sees them: where a key says itself
 * what kind it is, that overrules whatever was marked.
 */
async function shownKeyInfo(sid: string): Promise<KeyInfoMap> {
  // The status is asked for often, also while locked.
  if (credentialStore.listKeys(sid).length === 0) return {};
  const info = credentialStore.keyInfo(sid);
  const envVarFor = await loadEnvVarLookup();
  for (const provider of Object.values(getFreeTierSnapshot().providers)) {
    if (provider.freeKeySuffix === undefined) continue;
    const key = envVarFor(provider.moduleId);
    const value = key ? credentialStore.getOptional(key, sid) : undefined;
    if (!key || value === undefined) continue;
    info[key] = { ...info[key], tier: tierOfKey(provider, value, info[key]) };
  }
  return info;
}

// Anti-password-brute-force guard shared by /unlock and /change-password. The
// vault's own failed-unlock lockout (M16's LOCKOUT_THRESHOLD / LOCKOUT_WINDOW_MS)
// engages independently of this window.
const vaultUnlockRateLimiter = rateLimiter({ maxRequests: 20, windowMs: 60_000 });

/** True for the cloud "device not enrolled" failure (DeviceNotEnrolledError). */
function isDeviceNotEnrolled(err: unknown): boolean {
  return (
    err instanceof DeviceNotEnrolledError ||
    (err as { code?: string } | null)?.code === 'device-not-enrolled'
  );
}

// TEST-ONLY lockout reset for the e2e harness. Specs that exercise the lockout UX
// (e.g. vault-unlock-wrong-password / vault-unlock-lockout) deliberately trip the
// per-IP failed-unlock lockout; because every e2e request shares 127.0.0.1 and
// the lockout is keyed per-IP, a tripped lockout would 429 the Before-hook unlock
// of every subsequent spec on that worker. This route lets the harness clear
// the *caller's own* lockout bucket between specs. It is registered ONLY when
// RATE_LIMIT_DISABLED=1 — the same flag that no-ops the unlock rate limiter above
// (an e2e/test server). In production the flag is unset, so this route is never
// registered and returns 404: no added attack surface, and it can only ever clear
// the requester's own anti-brute-force counter, never read or bypass the vault.
//
// ALSO require !isCloudMode(), so this unauthenticated lockout-reset is
// NEVER registered on a multi-tenant cloud host even if RATE_LIMIT_DISABLED
// leaks into that environment — mirroring how the on-disk audit-file routes 404
// in cloud (routes/logs.ts blockAuditFilesInCloud). Evaluated at module load,
// which is after the cloud composition root has wired its adapter.
if (isRateLimitDisabled() && !isCloudMode()) {
  vaultRouter.post('/test-reset-lockout', (req, res) => {
    credentialStore.resetFailedUnlock(clientIp(req));
    res.json({ reset: true });
  });
}

vaultRouter.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const sid = getSessionId(res);
    let vault;
    try {
      vault = await getVaultStore().read();
    } catch (err) {
      // In cloud mode, a not-yet-enrolled device has no per-device vault row.
      // Fail soft so the client can render "set up this device" instead of an
      // error. Inert in open-core mode (LocalVaultStore never throws this).
      if (isDeviceNotEnrolled(err)) {
        // A DEAD/EXPIRED session lands here too: with no identity there is no
        // tenant context, so the cloud store throws the same DeviceNotEnrolledError
        // as an authenticated-but-unenrolled device. These need OPPOSITE outcomes —
        // an unenrolled device → "set up this device" (/vault), but an expired
        // session → re-authenticate (/login). Distinguish by identity: no identity
        // → 401 unauthenticated, which the SPA interceptor turns into a silent
        // /auth/refresh and, failing that, a /login redirect. Inert in open-core
        // (LocalIdentityProvider always resolves an identity, so this never fires).
        if (!getIdentity(res)) {
          res.status(401).json({ error: 'unauthenticated' });
          return;
        }
        res.json({
          hasVault: false,
          setupRequired: true,
          unlocked: false,
          keys: [],
          keyInfo: {},
          // DeviceNotEnrolledError is cloud-only, so this branch is always cloud:
          // surface cloudManaged here too, keeping the SPA's cloud signal
          // consistent across every /status shape (gates the sign-out button).
          cloudManaged: true,
        });
        return;
      }
      throw err;
    }
    res.json({
      unlocked: sid ? credentialStore.isUnlocked(sid) : false,
      hasVault: vault !== undefined,
      keys: sid ? credentialStore.listKeys(sid) : [],
      keyInfo: sid ? await shownKeyInfo(sid) : {},
      // In cloud mode, the SPA delegates credential-management / change-passphrase
      // to the /vault page (the open-core /api/vault/* writes target a pbkdf2
      // vault, incompatible with the device-bound argon2id envelope). A SERVER
      // discriminator (not a client flag) — false under the local defaults.
      cloudManaged: isCloudMode(),
      // Plaintext vault metadata (never secret) — surfaced even while locked so
      // the SPA can label the vault before the password is entered.
      name: vault?.name,
    });
  }),
);

vaultRouter.post(
  '/unlock',
  vaultUnlockRateLimiter,
  validateBody(unlockSchema),
  asyncHandler(async (req, res) => {
    const { password, name } = req.body as z.infer<typeof unlockSchema>;

    // Validate password strength
    const validation = validatePasswordStrength(password);
    if (!validation.isValid) {
      res.status(400).json({ error: 'weak-password', details: validation.errors });
      return;
    }
    // Per-tenant (cloud) / per-IP (open-core) lockout bucket: one client's
    // failed attempts must not lock out others once the server is public.
    // Behind the cloud proxy all tenants share the proxy IP, so the bucket
    // keys on the tenant id there (see lockoutKey). Local: getCurrentTenant()
    // is undefined → clientIp → unchanged single-user path.
    const origin = lockoutKey(req);
    const lockoutMs = credentialStore.getLockoutMs(origin);
    if (lockoutMs !== undefined) {
      res.status(429).json({ error: 'too-many-attempts', lockoutMs });
      return;
    }

    let vault = await getVaultStore().read();
    if (!vault) {
      // Open-core: auto-create the encrypted vault on first unlock. In CLOUD
      // mode this branch must NOT run: it writes an M18 pbkdf2 VaultFile, but
      // the cloud vault is an argon2id+hkdf VaultEnvelope sealed by the
      // device key, provisioned during device enrollment. Auto-creating a
      // pbkdf2 file in cloud mode would corrupt/diverge the device's real
      // vault, so signal device-not-enrolled (428) and let the cloud setup
      // flow own enrollment.
      if (isCloudMode()) {
        throw new DeviceNotEnrolledError();
      }
      vault = await createEmptyVaultFile(password, name || DEFAULT_VAULT_NAME);
      await getVaultStore().write(vault);
    }

    let payload: VaultPayload;
    try {
      payload = await decryptVault(vault, password);
    } catch {
      const status = credentialStore.recordFailedUnlock(origin);
      res.status(401).json({
        error: 'invalid-password',
        remaining: status.remaining,
        lockoutMs: status.lockoutMs,
      });
      return;
    }
    credentialStore.resetFailedUnlock(origin);

    const sid = randomUUID();
    credentialStore.unlock(sid, payload.credentials, payload.keyInfo);
    res.setHeader('Set-Cookie', sessionCookie(req, sid));
    res.json({
      unlocked: true,
      keys: credentialStore.listKeys(sid),
      keyInfo: await shownKeyInfo(sid),
      name: vault.name,
    });
    // In local mode `sid` IS the `translator_session` bearer token — mask it in
    // both log sinks (neither redaction layer catches the key `sessionId`), the
    // same `maskSecret` M16 applies to this value on eviction.
    logger.info('vault:unlocked', { sessionId: maskSecret(sid) });
    auditLogger.log('vault.unlocked', { sessionId: maskSecret(sid) }, req);
    // A restart drops every run's captured session, and Freeway bucket
    // visibility is session-scoped — so a run parked on free quota is adopted
    // by the sweep but can see no bucket, and would stay parked (stamping a
    // skip reason forever) until someone resumed it by hand. The first
    // unlocked session is the natural recovery point: nudge ONE forced sweep
    // pass with this session standing in for the ones the restart lost, scoped
    // by the sweep to this caller's OWN tenant. Detached deliberately — the
    // response is already sent, and a background resume must never surface as
    // an unlock failure.
    //
    // Imported LAZILY: a static import would pull the whole M9 engine graph
    // (and its process-wide singleton, timer included) into every module that
    // merely mounts this router — the vault router is imported by a lot of
    // suites, and this repo has been bitten before by a new static edge into
    // the engine/module registry.
    void import('../modules/quota-resume-nudge.js')
      .then(({ nudgeQuotaResumes }) => {
        nudgeQuotaResumes(sid);
      })
      .catch((err: unknown) => {
        logger.warn('vault:quota-resume-nudge-failed', { error: toErrorMessage(err) });
      });
  }),
);

vaultRouter.post(
  '/lock',
  asyncHandler(async (req, res) => {
    const sid = getSessionId(res);
    if (sid) {
      // credentialStore.lock() scopes the copilot-client teardown to this
      // session's token(s) via destroyByToken — see M16-credential-store.ts.
      // Do NOT tear down the whole shared copilot client pool here: that
      // would kill every OTHER tenant's live client on one tenant's
      // lock/logout.
      credentialStore.lock(sid);
    }
    res.setHeader('Set-Cookie', clearSessionCookie(req));
    res.json({ unlocked: false });
    // `sid` is the local-mode bearer token — mask it (see /unlock above).
    auditLogger.log('vault.locked', { sessionId: sid ? maskSecret(sid) : sid }, req);
  }),
);

const vaultChanges = new KeyedAsyncLock(undefined, CHANGE_WAIT);

/**
 * One change of a vault at a time. Each reads it first and then writes all of it,
 * so the later of two would lose what the other one saved.
 */
const oneVaultChange = (handler: (req: Request, res: Response) => Promise<void>) =>
  asyncHandler((req, res) =>
    vaultChanges.withLock(getCurrentTenant()?.userId ?? '', () => handler(req, res)),
  );

/** What is in the vault file: the keys that hold a value, and what is noted about them. */
interface SavedKeys {
  values: ReadonlyMap<string, string>;
  info: KeyInfoMap;
}

/**
 * Whether another session has changed one of the keys that this save is about since
 * `sid` last heard of them. The save would replace that without a word: a new name
 * comes with the old mark, and could turn a billed key into a free one.
 *
 * Name and mark only count where the save has an entry for them. Without one they
 * stay as they are, or go with the old value.
 */
function changedElsewhere(
  sid: string,
  saved: SavedKeys,
  updates: Record<string, string | null>,
  patch: KeyInfoPatch,
): boolean {
  const known = credentialStore.keyInfo(sid);
  const isOtherValue = (key: string) =>
    credentialStore.getOptional(key, sid) !== saved.values.get(key);
  return (
    [...Object.keys(updates), ...Object.keys(patch)].some(isOtherValue) ||
    Object.keys(patch).some((key) => !isDeepStrictEqual(known[key], saved.info[key]))
  );
}

/**
 * Has the session know what is saved, and nothing else. It stays locked if somebody
 * has locked it meanwhile.
 */
function tellSession(sid: string, { values, info }: SavedKeys): void {
  if (!credentialStore.isUnlocked(sid)) return;
  const gone = credentialStore.listKeys(sid).filter((key) => !values.has(key));
  credentialStore.setCredentials(
    sid,
    Object.fromEntries([...gone.map((key) => [key, null] as const), ...values]),
    info,
  );
}

/**
 * A header can only hold Latin-1 and loses the spaces around its value, so the app sends the
 * vault password percent-encoded and says so. Scripts and older tabs send it as it is, and
 * there `%41` is three characters of the password.
 */
const isEncodedPassword = (req: Request): boolean =>
  req.header('x-vault-password-encoding') === 'uri';

vaultRouter.put(
  '/credentials',
  validateBody(credentialUpdateSchema),
  oneVaultChange(async (req, res) => {
    const sid = getSessionId(res);
    if (!sid || !credentialStore.isUnlocked(sid)) {
      res.status(423).json({ error: 'vault-locked' });
      return;
    }

    // Re-encrypt with the existing password supplied in header
    const sent = req.header('x-vault-password');
    if (!sent) {
      res.status(400).json({ error: 'password-required' });
      return;
    }

    // Verify the supplied password against the existing vault before
    // re-encrypting — otherwise a wrong value would silently become the new
    // vault password.
    // In cloud mode getVaultStore().read() throws DeviceNotEnrolledError for an
    // un-enrolled device → 428 via the central error handler (not a 500).
    const existingVault = await getVaultStore().read();
    if (!existingVault) {
      res.status(400).json({ error: 'no-vault' });
      return;
    }
    let password: string;
    let saved: VaultPayload;
    try {
      // What can't be decoded is a wrong password as well.
      password = isEncodedPassword(req) ? decodeURIComponent(sent) : sent;
      saved = await decryptVault(existingVault, password);
    } catch {
      res.status(401).json({ error: 'invalid-password' });
      return;
    }
    // Locked meanwhile, the session has no keys any more to save with the new ones.
    if (!credentialStore.isUnlocked(sid)) {
      res.status(423).json({ error: 'vault-locked' });
      return;
    }

    const { updates, keyInfo } = req.body as z.infer<typeof credentialUpdateSchema>;
    // The update is for what is saved, not for what this session knows: another
    // one can have saved or removed a key since this one was opened.
    const before = new Map(Object.entries(saved.credentials).filter(([, value]) => value));
    // Refuse before anything changes. An entry is for a key that is there after
    // this update; an empty value removes one.
    const after = new Map(before);
    for (const [key, value] of Object.entries(updates)) {
      if (value) after.set(key, value);
      else after.delete(key);
    }
    const keysAfter = [...after.keys()];
    const replaced = Object.keys(updates).filter((key) => updates[key] !== before.get(key));
    const patch = parseKeyInfoPatch(keyInfo);
    const known = credentialStore.listKeys(sid);
    const savedNow = { values: before, info: readKeyInfo(saved.keyInfo, [...before.keys()]) };
    if (patch && changedElsewhere(sid, savedNow, updates, patch)) {
      // The client then asks for the status, shows what has changed, and can save again.
      // This session won't know any more which keys it had, so its instances name them first.
      await pinInstanceKeys(known.filter((key) => !before.has(key)));
      tellSession(sid, savedNow);
      res.status(400).json({ error: 'bad-key-info' });
      return;
    }
    const nextKeyInfo =
      patch && applyKeyInfo(readKeyInfo(saved.keyInfo, keysAfter), patch, keysAfter, replaced);
    if (!nextKeyInfo) {
      res.status(400).json({ error: 'bad-key-info' });
      return;
    }

    // Also for a key that another session has removed: the instances of this one
    // ran on it until now. If this fails, nothing is saved.
    await pinInstanceKeys([...new Set([...known, ...before.keys()])].filter((k) => !after.has(k)));

    // Preserve the vault's existing name across re-encryption — this route
    // never changes it.
    const newVault = await encryptVault(
      { credentials: Object.fromEntries(after), keyInfo: readKeyInfo(nextKeyInfo, keysAfter) },
      password,
      existingVault.name,
    );
    await getVaultStore().write(newVault);
    // Only now, or an instance would be without its key after a save that failed.
    tellSession(sid, { values: after, info: nextKeyInfo });

    // Replacing a key is how a user recovers a Freeway candidate that was
    // marked bad. A ledger failure must never fail the credential write.
    // `existingVaultKeys` is the post-write key list, so an instance with no
    // derived key of its own is recognized as recovered by a base-only write too.
    try {
      await clearFreewayCredentialMarks(Object.keys(updates), { existingVaultKeys: keysAfter });
    } catch (err) {
      logger.warn('vault:freeway-mark-clear-failed', { error: toErrorMessage(err) });
    }

    const shown = await shownKeyInfo(sid);
    // A locked session may not know what is in the vault. The keys are saved all the same.
    const isLocked = !credentialStore.isUnlocked(sid);
    res.json({
      ...(isLocked ? { unlocked: false } : {}),
      keys: credentialStore.listKeys(sid),
      keyInfo: isLocked ? {} : shown,
    });
  }),
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(12, 'Password must be at least 12 characters'),
  newPassword: z.string().min(12, 'Password must be at least 12 characters'),
});

vaultRouter.post(
  '/change-password',
  vaultUnlockRateLimiter,
  validateBody(changePasswordSchema),
  oneVaultChange(async (req, res) => {
    const sid = getSessionId(res);
    if (!sid || !credentialStore.isUnlocked(sid)) {
      res.status(423).json({ error: 'vault-locked' });
      return;
    }

    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;

    // Validate new password strength
    const newPasswordValidation = validatePasswordStrength(newPassword);
    if (!newPasswordValidation.isValid) {
      res.status(400).json({ error: 'weak-new-password', details: newPasswordValidation.errors });
      return;
    }

    // Verify current password against the vault file
    // In cloud mode getVaultStore().read() throws DeviceNotEnrolledError for an
    // un-enrolled device → 428 via the central error handler (not a 500).
    const vault = await getVaultStore().read();
    if (!vault) {
      res.status(400).json({ error: 'no-vault' });
      return;
    }
    let saved: VaultPayload;
    try {
      saved = await decryptVault(vault, currentPassword);
    } catch {
      res.status(401).json({ error: 'invalid-current-password' });
      return;
    }

    // Re-encrypt what is saved, and not what this session knows of it: another one
    // can have saved a key since, and an instance would lose it. The vault's
    // existing name stays (this route never changes it).
    const newVault = await encryptVault(saved, newPassword, vault.name);
    await getVaultStore().write(newVault);
    // `sid` is the local-mode bearer token — mask it (see /unlock above).
    logger.info('vault:password-changed', { sessionId: maskSecret(sid) });
    auditLogger.log('vault.password.changed', { sessionId: maskSecret(sid) }, req);
    res.json({ ok: true });
  }),
);
