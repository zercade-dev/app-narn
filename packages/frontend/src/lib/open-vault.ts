import { useVaultStore } from '../stores/vault-store.js';
import { areKeysKnown } from './vault-state.js';
import { vaultLockedEvent } from './vault-events.js';

/**
 * Sees to it that the vault is open before something is begun that needs it. `false` if
 * somebody closes the password form instead. In the web version that form leads to the
 * page of the vault, outside of the app: nobody comes back to a caller that waits then.
 *
 * With `ifThereIsOne` nobody is asked to make a vault: without one there are no keys.
 */
export async function openVault({ ifThereIsOne = false } = {}): Promise<boolean> {
  // It can have been opened or locked in another tab. Without an answer the request
  // that needs the vault says what is wrong.
  await useVaultStore
    .getState()
    .refresh({ background: true })
    .catch(() => {});
  const vault = useVaultStore.getState();
  if (vault.unlocked || (ifThereIsOne && areKeysKnown(vault))) return true;
  return new Promise((resolve) => {
    globalThis.dispatchEvent(
      vaultLockedEvent({
        retry: async () => resolve(true),
        cancel: () => resolve(false),
        reportsItself: true,
      }),
    );
  });
}
