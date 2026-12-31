import type { VaultStatus } from '../stores/vault-store.js';

/** Whether there is a vault to unlock. In the web version a device can still be without one. */
export function isVaultLocked({
  unlocked,
  hasVault,
  cloudManaged,
  setupRequired,
}: Pick<VaultStatus, 'unlocked' | 'hasVault' | 'cloudManaged' | 'setupRequired'>): boolean {
  if (unlocked) return false;
  return cloudManaged || setupRequired ? !setupRequired : hasVault;
}

/** Whether the app knows which keys there are. Before that, none of them may be called missing. */
export function areKeysKnown(vault: VaultStatus): boolean {
  if (vault.unlocked) return true;
  // The server hasn't said anything about the vault yet.
  if (vault.cloudManaged === undefined && !vault.setupRequired) return false;
  return !isVaultLocked(vault);
}
