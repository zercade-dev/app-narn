import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { newVaultKey } from '@zercade-dev/narn-shared';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { apiRequest } from '../../hooks/use-api.js';
import { keysOf, namesOf, type KeyInstance, type KeyProvider } from '../../lib/key-names.js';
import { keyOfModule } from '../../lib/provider-keys.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { KeyPicker } from './KeyPicker.js';

interface InstanceKeyEditorProps {
  instance: KeyInstance;
  provider: KeyProvider;
  /** The module list: other instances can name a key that isn't on this device. */
  modules: readonly KeyInstance[];
  /** Another key is linked now. */
  onChanged: () => void;
  /** Opens the fields of a key in the vault. */
  onEditVaultKey?: (key: string) => void;
  onUnlockVault?: () => void;
}

/** Shows the key that an instance runs on, and links it to another one. */
export function InstanceKeyEditor({
  instance,
  provider,
  modules,
  onChanged,
  onEditVaultKey,
  onUnlockVault,
}: Readonly<InstanceKeyEditorProps>): React.JSX.Element {
  const { t } = useTranslation('config');
  const keys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);
  const isKnown = useVaultStore(areKeysKnown);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [wantsNewKey, setWantsNewKey] = useState(false);
  const [saving, setSaving] = useState(false);
  // Shown until the module list says something else than when it was picked.
  const [picked, setPicked] = useState<{ before?: string; vaultKey: string }>();
  if (picked && picked.before !== instance.linkedKey) setPicked(undefined);
  const linkedKey = picked?.vaultKey ?? instance.linkedKey;
  const vaultKey = keyOfModule({ id: instance.id, linkedKey }, provider.vaultKey, keys);
  const isMissing = isKnown && !keys.includes(vaultKey);

  const nameOf = (one: string) => {
    const known = keysOf(provider, { keys, keyInfo }, modules);
    const isListed = known.some((key) => key.vaultKey === one);
    const missing = { vaultKey: one, isSaved: false, forFreeway: false };
    return namesOf(provider, isListed ? known : [...known, missing]).get(one) ?? '';
  };

  const link = async (next: string): Promise<boolean> => {
    setSaving(true);
    setPicked({ before: instance.linkedKey, vaultKey: next });
    try {
      await apiRequest(`/global-config/instances/${encodeURIComponent(instance.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ vaultKey: next }),
      });
      onChanged();
      return true;
    } catch (err) {
      setPicked(undefined);
      toast.error(t('instanceKey.changeFailed', { message: (err as Error).message }));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const pick = async (next: string) => {
    setWantsNewKey(false);
    if (await link(next)) toast.success(t('instanceKey.changed', { name: nameOf(next) }));
  };

  const addKey = async () => {
    const next = newVaultKey(provider.vaultKey);
    if (!(await link(next))) return;
    setWantsNewKey(false);
    onEditVaultKey?.(next);
  };

  return (
    <div className="space-y-2" data-testid={`instance-key-${instance.id}`}>
      <KeyPicker
        provider={provider}
        modules={modules}
        value={wantsNewKey ? null : vaultKey}
        onChange={(next) => void pick(next)}
        onAddKey={() => setWantsNewKey(true)}
        forFreeway={instance.madeFor === 'freeway'}
        isBusy={saving}
        lockedText={t('keyPicker.locked')}
        onUnlock={onUnlockVault}
        triggerRef={triggerRef}
      />
      {wantsNewKey && isKnown && (
        <div
          className="space-y-2 rounded-md border bg-muted/30 px-3 py-2 text-sm"
          data-testid={`instance-new-key-${instance.id}`}
        >
          <p role="status">{t('instanceKey.newKeyQuestion')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={saving} onClick={() => void addKey()}>
              {t('freeway.addKey')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => {
                setWantsNewKey(false);
                triggerRef.current?.focus();
              }}
            >
              {t('instances.cancelButton')}
            </Button>
          </div>
        </div>
      )}
      {isMissing && !wantsNewKey && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          data-testid={`module-credentials-warning-${instance.id}`}
        >
          <p>{t('instanceKey.missing', { name: nameOf(vaultKey) })}</p>
          {onEditVaultKey && (
            <Button size="sm" variant="outline" onClick={() => onEditVaultKey(vaultKey)}>
              {t('freeway.addKey')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
