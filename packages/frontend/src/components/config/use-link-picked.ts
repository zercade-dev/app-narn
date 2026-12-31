import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { apiRequest } from '../../hooks/use-api.js';
import { forgetModuleModels } from '../../hooks/use-module-models.js';
import { keysOf, namesOf, type KeyInstance } from '../../lib/key-names.js';
import { isUnmarked, markFirstForFreeway } from '../../lib/mark-first.js';
import { takePicked } from '../../lib/picked-key.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { useVaultStore } from '../../stores/vault-store.js';

/**
 * Has an instance run on another key. `false` if it stays on the one it has: Freeway would
 * leave that and go on with one without a mark, and nobody chose what that is.
 */
export async function linkInstanceKey(
  { id: instanceId, baseModuleId = instanceId }: KeyInstance,
  vaultKey: string,
): Promise<boolean> {
  const mayLink = await markFirstForFreeway(baseModuleId, ({ modules, ...now }) => ({
    ...now,
    modules: modules.map((one) => (one.id === instanceId ? { ...one, linkedKey: vaultKey } : one)),
  }));
  if (!mayLink) return false;
  try {
    await apiRequest(`/global-config/instances/${encodeURIComponent(instanceId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ vaultKey }),
    });
    return true;
  } finally {
    // With another key it can have other models.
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
    if (!keys.includes(vaultKey) || isUnmarked(vaultKey, { keys, keyInfo })) return;
    const provider = { id: base.id, name: base.name, vaultKey: defaultKey };
    const names = namesOf(provider, keysOf(provider, { keys, keyInfo }, modules));
    linkInstanceKey(instance, vaultKey)
      .then(
        (isLinked) =>
          isLinked && toast.success(t('instanceKey.changed', { name: names.get(vaultKey) })),
      )
      .catch((err: Error) => toast.error(t('instanceKey.changeFailed', { message: err.message })))
      .finally(onChanged);
  }, [isKnown, modules, keys, keyInfo, onChanged, t]);
}
