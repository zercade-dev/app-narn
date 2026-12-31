import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { apiRequest } from '../../hooks/use-api.js';
import { forgetModuleModels } from '../../hooks/use-module-models.js';
import { couldCostMoney } from '../../lib/freeway-automatic.js';
import { keysOf, namesOf, type KeyInstance } from '../../lib/key-names.js';
import { takePicked } from '../../lib/picked-key.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { useVaultStore } from '../../stores/vault-store.js';

/** Has an instance run on another key. Its list of models can be another one then. */
export async function linkInstanceKey(instanceId: string, vaultKey: string): Promise<void> {
  try {
    await apiRequest(`/global-config/instances/${encodeURIComponent(instanceId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ vaultKey }),
    });
  } finally {
    forgetModuleModels(instanceId);
  }
}

interface ListedModule extends KeyInstance {
  name: string;
  requiredEnvVars: readonly string[];
}

/**
 * Whoever comes back from the vault page of the web version, where they were sent for the
 * mark of a key they had picked, finds the instance on that key. Without a mark it stays
 * on the one it had.
 */
export function useLinkPicked(modules: readonly ListedModule[], onChanged: () => void): void {
  const { t } = useTranslation('config');
  const isKnown = useVaultStore(areKeysKnown);
  const keys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);

  useEffect(() => {
    if (!isKnown || modules.length === 0) return;
    const picked = takePicked();
    if (!picked) return;
    const { instanceId, vaultKey, before } = picked;
    const instance = modules.find(({ id }) => id === instanceId);
    const base = modules.find(({ id }) => id === instance?.baseModuleId);
    const [defaultKey] = base?.requiredEnvVars ?? [];
    if (!instance || !base || !defaultKey || instance.linkedKey !== before) return;
    // Nor has it one if it was removed.
    if (couldCostMoney(vaultKey, keyInfo[vaultKey]?.tier)) return;
    const provider = { id: base.id, name: base.name, vaultKey: defaultKey };
    const names = namesOf(provider, keysOf(provider, { keys, keyInfo }, modules));
    linkInstanceKey(instanceId, vaultKey)
      .then(() => toast.success(t('instanceKey.changed', { name: names.get(vaultKey) })))
      .catch((err: Error) => toast.error(t('instanceKey.changeFailed', { message: err.message })))
      .finally(onChanged);
  }, [isKnown, modules, keys, keyInfo, onChanged, t]);
}
