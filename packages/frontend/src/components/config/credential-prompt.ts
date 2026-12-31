import type { KeyInstance } from '../../lib/key-names.js';
import { keyOfModule } from '../../lib/provider-keys.js';
import { useVaultStore } from '../../stores/vault-store.js';

/**
 * Opens the fields of the key that `module` runs on, which was just switched on, if that
 * key isn't in the vault. Only with an unlocked vault: a locked one can't take a key
 * yet, and the card of the module says so already.
 */
export function promptMissingCredential(
  module: KeyInstance,
  defaultKey: string,
  onEditVaultKey: (key: string) => void,
): void {
  const { unlocked, keys } = useVaultStore.getState();
  const vaultKey = keyOfModule(module, defaultKey, keys);
  if (unlocked && !keys.includes(vaultKey)) onEditVaultKey(vaultKey);
}
