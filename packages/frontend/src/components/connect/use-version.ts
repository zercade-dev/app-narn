import { useVaultStore } from '../../stores/vault-store.js';

/** Which NARN this is. It comes with the vault status, so it is `null` until that is there. */
export function useVersion(): 'local' | 'web' | null {
  const cloudManaged = useVaultStore((s) => s.cloudManaged);
  if (cloudManaged === undefined) return null;
  return cloudManaged ? 'web' : 'local';
}
