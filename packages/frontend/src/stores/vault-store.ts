/**
 * Vault store — tracks whether the encrypted credential vault is unlocked for
 * the current browser session. Backed by `/api/vault/status`. The actual
 * password and derived key never leave the server, so this store only mirrors
 * server-side state plus transient UI flags.
 */
import { create } from 'zustand';
import type { KeyInfoMap, KeyInfoPatch } from '@zercade-dev/narn-shared';
import { apiRequest, ApiError } from '../hooks/use-api.js';
import { getPasswordPolicyMessages } from '../lib/password-policy.js';
import { getErrorMessage } from '../lib/utils.js';
import { vaultLockedEvent } from '../lib/vault-events.js';
import { runAction } from './store-helpers.js';

export interface VaultStatus {
  unlocked: boolean;
  hasVault: boolean;
  keys: string[];
  /** Names and marks of the keys, by vault key. Empty while the vault is locked. */
  keyInfo: KeyInfoMap;
  /**
   * Cloud mode: the current device has no enrolled vault row, so the user must
   * complete device enrollment on /vault instead of the open-core unlock UI.
   * Absent/false in open-core (the field is fail-soft from /api/vault/status).
   */
  setupRequired?: boolean;
  /**
   * Cloud mode: the server manages the device-bound vault, so credential
   * management / passphrase change happen on the /vault page, not via the
   * open-core /api/vault/* routes. False in open-core, and undefined until
   * /api/vault/status has answered. No client cloud-mode flag — purely
   * server-derived.
   */
  cloudManaged?: boolean;
  /**
   * Optional user-chosen display name for this vault. Plaintext, non-secret
   * metadata surfaced by `/api/vault/status` even while the vault is locked
   * (set at creation time; absent for vaults created before this field existed).
   */
  name?: string;
}

interface UnlockResponse {
  unlocked: boolean;
  keys: string[];
  keyInfo: KeyInfoMap;
  name?: string;
}

interface SavedKeys {
  /** `false` if the vault was locked while it was saved. Then the rest is empty. */
  unlocked?: false;
  keys: string[];
  keyInfo: KeyInfoMap;
}

interface VaultStore extends VaultStatus {
  /** Increments after every successful credential write, including replacements. */
  credentialVersion: number;
  loading: boolean;
  error: string | null;
  /** Password-policy requirement messages from a rejected unlock, if any. */
  errorDetails: string[] | null;
  lockoutMs: number | null;
  remainingAttempts: number | null;
  /** True once the initial vault-status fetch has been kicked off this session. */
  statusFetched: boolean;

  /**
   * Asks the server for the vault status. In the `background` it leaves `loading`
   * and `error` alone, so a form that is on screen already stays as it is.
   */
  refresh: (options?: { background?: boolean }) => Promise<VaultStatus>;
  /**
   * Fetches vault status exactly once per store lifetime (the first caller wins).
   * Convenience for mount-time hooks; the flag lives in the store so it is
   * observable and resets with the store rather than per JS-module load.
   */
  refreshStatusOnce: () => void;
  unlock: (password: string, name?: string) => Promise<{ unlocked: boolean }>;
  /**
   * Proactively re-reads `/vault/status` and, if the server now reports the
   * vault locked while this client still believed it was unlocked, dispatches
   * the same `vault:locked` event a live 423 would — surfacing the unlock
   * prompt instead of leaving the app parked with a silently-dead session.
   * A no-op (skips the network call) when the client already believes the
   * vault is locked — there is nothing to detect an eviction against.
   */
  checkEviction: () => Promise<void>;
  lock: () => Promise<void>;
  /** An entry in `keyInfo` replaces the saved name and mark of its key as a whole. */
  updateCredentials: (
    updates: Record<string, string | null>,
    password: string,
    keyInfo?: KeyInfoPatch,
  ) => Promise<SavedKeys>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  clearError: () => void;
}

/**
 * How often the vault was unlocked, locked or saved here. That can happen while the
 * status is still being asked for, and the answer would then bring back the keys and
 * marks from before, or tell the app that an open vault is locked.
 */
let changeCount = 0;

/** Asks for the status. Says as well whether something has overtaken the answer. */
async function askForStatus(): Promise<{ status: VaultStatus; isOvertaken: boolean }> {
  const before = changeCount;
  const status = await apiRequest<VaultStatus>('/vault/status');
  return { status, isOvertaken: changeCount !== before };
}

export const useVaultStore = create<VaultStore>()((set, get) => ({
  unlocked: false,
  credentialVersion: 0,
  hasVault: false,
  keys: [],
  keyInfo: {},
  setupRequired: false,
  cloudManaged: undefined,
  name: undefined,
  loading: false,
  error: null,
  errorDetails: null,
  lockoutMs: null,
  remainingAttempts: null,
  statusFetched: false,

  refresh: async ({ background = false } = {}) => {
    const ask = async () => {
      const { status, isOvertaken } = await askForStatus();
      if (!isOvertaken) set(status);
      return status;
    };
    if (background) return ask();
    set({ errorDetails: null });
    return (await runAction<VaultStore, VaultStatus>(set, ask, { loading: true, rethrow: true }))!;
  },

  refreshStatusOnce: () => {
    if (get().statusFetched) return;
    set({ statusFetched: true });
    void get()
      .refresh()
      .catch(() => {
        // Surfaced via the store's `error`; the one-shot guard stays set so the
        // mount effect doesn't loop. Callers can still `refresh()` to retry.
      });
  },

  unlock: async (password: string, name?: string) => {
    set({ loading: true, error: null, errorDetails: null, lockoutMs: null });
    try {
      const res = await apiRequest<UnlockResponse>('/vault/unlock', {
        method: 'POST',
        // `name` only matters on first unlock (vault creation); the server
        // ignores it once a vault already exists.
        body: JSON.stringify(name ? { password, name } : { password }),
      });
      changeCount += 1;
      set({
        unlocked: res.unlocked,
        keys: res.keys,
        keyInfo: res.keyInfo,
        hasVault: true,
        ...(res.name !== undefined ? { name: res.name } : {}),
        loading: false,
      });
      return { unlocked: res.unlocked };
    } catch (err) {
      const data =
        err instanceof ApiError
          ? (err.data as { lockoutMs?: number; remaining?: number } | undefined)
          : undefined;
      const isLockout =
        (err instanceof ApiError && err.status === 429) || (data?.lockoutMs ?? 0) > 0;
      if (isLockout) {
        set({
          loading: false,
          error: 'too-many-attempts',
          errorDetails: null,
          lockoutMs: data?.lockoutMs ?? 0,
          remainingAttempts: null,
        });
      } else {
        set({
          loading: false,
          error: getErrorMessage(err),
          errorDetails: getPasswordPolicyMessages(err),
          remainingAttempts: data?.remaining ?? null,
          lockoutMs: null,
        });
      }
      throw err;
    }
  },

  checkEviction: async () => {
    if (!get().unlocked) return;
    try {
      const { status, isOvertaken } = await askForStatus();
      if (isOvertaken) return;
      set(status);
      if (!status.unlocked) {
        globalThis.dispatchEvent(vaultLockedEvent({}));
      }
    } catch {
      // Network hiccup or transient failure — leave state as-is; the caller
      // (SSE backoff and/or the next periodic check) will retry later.
    }
  },

  lock: async () => {
    await runAction<VaultStore, void>(
      set,
      async () => {
        await apiRequest('/vault/lock', { method: 'POST' });
        // Only reflect a locked vault when the server confirmed the lock; a
        // failed request must not mask itself as success (credentials may still
        // be live).
        changeCount += 1;
        set({ unlocked: false, keys: [], keyInfo: {} });
      },
      { loading: true, rethrow: true },
    );
  },

  // Leaves `loading` and `error` alone. The unlock form reads them, and a save on a
  // locked vault waits for just that form.
  updateCredentials: async (updates, password, keyInfo) => {
    // Half an emoji can't be encoded. The vault was made with this character in its place.
    const encodable = password.replace(/\p{Surrogate}/gu, '\ufffd');
    const res = await apiRequest<SavedKeys>('/vault/credentials', {
      method: 'PUT',
      // A header takes no letters outside Latin-1 and loses spaces at both ends.
      headers: {
        'x-vault-password': encodeURIComponent(encodable),
        'x-vault-password-encoding': 'uri',
      },
      body: JSON.stringify({ updates, keyInfo }),
      // Waits out a locked vault: only the answer to the save that goes out
      // again after unlocking says what the vault holds now.
      onVaultLockedRetry: () => {},
    });
    changeCount += 1;
    set((state) => ({
      ...(res.unlocked === false ? { unlocked: false } : {}),
      keys: res.keys,
      keyInfo: res.keyInfo,
      credentialVersion: state.credentialVersion + 1,
    }));
    return res;
  },

  changePassword: async (currentPassword, newPassword) => {
    await runAction<VaultStore, void>(
      set,
      async () => {
        await apiRequest('/vault/change-password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
      },
      { loading: true, rethrow: true },
    );
  },

  clearError: () =>
    set({ error: null, errorDetails: null, lockoutMs: null, remainingAttempts: null }),
}));
