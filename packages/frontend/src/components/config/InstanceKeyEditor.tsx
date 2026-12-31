import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { newVaultKey } from '@zercade-dev/narn-shared';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import type { KeyInstance, KeyProvider } from '../../lib/key-names.js';
import { keyOfModule, mayNeedNoKey } from '../../lib/provider-keys.js';
import { keepPicked } from '../../lib/picked-key.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { KeyPicker } from './KeyPicker.js';
import { linkInstanceKey } from './use-link-picked.js';

interface InstanceKeyEditorProps {
  instance: KeyInstance;
  provider: KeyProvider;
  /** The module list: other instances can name a key that isn't on this device. */
  modules: readonly KeyInstance[];
  /** Another key is linked now, or could be: a failed request may have done it. */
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
  const isKnown = useVaultStore(areKeysKnown);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [wantsNewKey, setWantsNewKey] = useState(false);
  const [saving, setSaving] = useState(false);
  // Shown until the module list says something else than when it was picked.
  const [picked, setPicked] = useState<{ before?: string; vaultKey: string }>();
  if (picked && picked.before !== instance.linkedKey) setPicked(undefined);
  const linkedKey = picked?.vaultKey ?? instance.linkedKey;
  const vaultKey = keyOfModule({ id: instance.id, linkedKey }, provider.vaultKey, keys);
  const isMissing =
    isKnown && !keys.includes(vaultKey) && !mayNeedNoKey({ id: instance.id, linkedKey });

  const link = async (next: string): Promise<boolean> => {
    setSaving(true);
    setPicked({ before: instance.linkedKey, vaultKey: next });
    try {
      const isLinked = await linkInstanceKey(instance, next);
      if (!isLinked) setPicked(undefined);
      return isLinked;
    } catch (err) {
      setPicked(undefined);
      toast.error(t('instanceKey.changeFailed', { message: (err as Error).message }));
      return false;
    } finally {
      setSaving(false);
      onChanged();
    }
  };

  const pick = async (next: string, name: string) => {
    setWantsNewKey(false);
    if (await link(next)) toast.success(t('instanceKey.changed', { name }));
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
        inUse={vaultKey}
        onChange={(next, name) => void pick(next, name)}
        onAddKey={() => setWantsNewKey(true)}
        onNeedsMark={() => setWantsNewKey(false)}
        onLeave={(next) =>
          keepPicked({ instanceId: instance.id, vaultKey: next, before: instance.linkedKey })
        }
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
          <p>{t('instanceKey.missing')}</p>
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
