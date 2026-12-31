import { useId, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  defaultKeyNow,
  keysOf,
  namesOf,
  oldDefaultKey,
  type KeyInstance,
  type KeyProvider,
  type ProviderKey,
} from '../../lib/key-names.js';
import { couldCostMoney } from '../../lib/freeway-automatic.js';
import { openKey } from '../../lib/freeway-left-out.js';
import { mayNeedNoKey } from '../../lib/provider-keys.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { vaultLockedEvent } from '../../lib/vault-events.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { sentence } from '../vault/sentence.js';

/** Can't be where a key is saved. */
const ADD_KEY = '+';

interface ListedKey extends ProviderKey {
  label: string;
  /** Nobody picked it, and an instance may be fine without it. */
  isOptional?: boolean;
  isDefault: boolean;
}

interface KeyPickerProps {
  provider: KeyProvider;
  /** The module list: an instance can name a key that isn't on this device. */
  modules: readonly KeyInstance[];
  /** Where the picked key is saved. `null` while a new one is wanted. */
  value: string | null;
  /**
   * Also called for the key that is picked already. One that could cost money although
   * nobody said so needs its mark first, and is only picked once it has one: NARN Freeway
   * could go on with it otherwise.
   */
  onChange: (vaultKey: string, name: string) => void;
  onAddKey: () => void;
  /** The picked key needs its mark first, so the one before stays for now. */
  onNeedsMark?: () => void;
  /** In the web version: somebody leaves the app for the mark of this key. */
  onLeave?: (vaultKey: string) => void;
  /** For the instance made for NARN Freeway, which must not use the default key. */
  forFreeway?: boolean;
  /** Nothing can be picked for now. The keyboard stays where it is. */
  isBusy?: boolean;
  help?: string;
  /** What to say while the vault is locked: then nobody knows the keys. */
  lockedText: string;
  onUnlock?: () => void;
  triggerRef?: Ref<HTMLButtonElement>;
}

/**
 * The keys to pick from with their names, in the order of the vault page. A key that
 * isn't offered counts for the names too, or the others would have different ones here.
 */
function keysToPick(
  provider: KeyProvider,
  keys: readonly ProviderKey[],
  {
    value,
    defaultKey,
    forFreeway,
  }: { value: string | null; defaultKey: string; forFreeway: boolean },
): ListedKey[] {
  const isListed = (vaultKey: string) => keys.some((key) => key.vaultKey === vaultKey);
  const unlisted = [...new Set([defaultKey, ...(value === null ? [] : [value])])]
    .filter((vaultKey) => !isListed(vaultKey))
    .map((vaultKey) => ({
      vaultKey,
      isSaved: false,
      forFreeway: false,
      isOptional: mayNeedNoKey({ id: provider.id }),
    }));
  const all = [...keys, ...unlisted];
  const names = namesOf(provider, all);
  const place = ({ vaultKey, isSaved }: ProviderKey) => {
    if (vaultKey === defaultKey) return 0;
    if (!isSaved) return 3;
    return vaultKey === oldDefaultKey(provider) ? 2 : 1;
  };
  const isRefused = (vaultKey: string) =>
    forFreeway && [defaultKey, provider.vaultKey].includes(vaultKey) && vaultKey !== value;
  return all
    .filter(({ vaultKey }) => !isRefused(vaultKey))
    .sort((a, b) => place(a) - place(b))
    .map((key) => ({
      ...key,
      label: names.get(key.vaultKey) ?? '',
      isDefault: key.vaultKey === defaultKey,
    }));
}

function KeyLabel({ keyShown }: Readonly<{ keyShown: ListedKey }>) {
  const { t } = useTranslation('config');
  const { label, isSaved, isOptional, isDefault, tier } = keyShown;
  return (
    <>
      {/* In a narrow card the mark gives way first. The name of a missing key is short. */}
      <span className={isSaved ? 'min-w-0 truncate' : 'shrink-0'}>{label}</span>
      {!isSaved && !isOptional && (
        <span
          className={cn(
            'ml-auto min-w-0 truncate text-xs',
            isDefault ? 'text-muted-foreground' : 'text-status-warn',
          )}
        >
          {/* Whoever never had a default key misses nothing. */}
          {t(isDefault ? 'keyPicker.notAdded' : 'keyPicker.missing')}
        </span>
      )}
      {isSaved && tier && (
        <Badge variant={tier === 'free' ? 'secondary' : 'outline'} className="ml-auto">
          {tier === 'free' ? t('freeway.tierFree') : t('freeway.tierBilled')}
        </Badge>
      )}
    </>
  );
}

/** The keys of a provider in the vault, to pick the one that an instance runs on. */
export function KeyPicker({
  provider,
  modules,
  value,
  onChange,
  onAddKey,
  onNeedsMark,
  onLeave,
  forFreeway = false,
  isBusy,
  help,
  lockedText,
  onUnlock,
  triggerRef,
}: Readonly<KeyPickerProps>): React.JSX.Element {
  const { t } = useTranslation('config');
  const id = useId();
  const isKnown = useVaultStore(areKeysKnown);
  const keys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);
  const isWeb = useVaultStore((s) => s.cloudManaged) === true;
  const trigger = useRef<HTMLButtonElement>(null);
  useImperativeHandle(triggerRef, () => trigger.current!);
  const [unmarked, setUnmarked] = useState<ListedKey>();

  /** Asks for the mark. If nobody chooses one, everything stays as it was. */
  const askForMark = ({ vaultKey, label }: ListedKey) =>
    openKey(vaultKey, false, {
      showSaved: true,
      why: sentence('tier.beforeInstance', { key: label }),
      onClosed: () => {
        const vault = useVaultStore.getState();
        // Nor has it one if somebody removed it there.
        if (couldCostMoney(vaultKey, vault.keyInfo[vaultKey]?.tier)) return;
        onChange(vaultKey, namesOf(provider, keysOf(provider, vault, modules)).get(vaultKey)!);
      },
    });

  const pick = (key: ListedKey) => {
    const needsMark =
      key.isSaved && key.vaultKey !== value && couldCostMoney(key.vaultKey, key.tier);
    // The vault page is outside of the app, so whoever goes there has to know why before.
    setUnmarked(needsMark && isWeb ? key : undefined);
    if (!needsMark) return onChange(key.vaultKey, key.label);
    onNeedsMark?.();
    if (!isWeb) askForMark(key);
  };

  if (!isKnown) {
    return (
      <div className="space-y-1" data-testid="key-picker">
        <p className="text-sm font-medium">{t('keyPicker.label')}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <p className="min-w-0">{lockedText}</p>
          <Button
            size="xs"
            variant="outline"
            onClick={() => (onUnlock ? onUnlock() : globalThis.dispatchEvent(vaultLockedEvent({})))}
            data-testid="key-picker-unlock"
          >
            {t('credentialsUnlockButton')}
          </Button>
        </div>
      </div>
    );
  }

  const shown = keysToPick(provider, keysOf(provider, { keys, keyInfo }, modules), {
    value,
    defaultKey: defaultKeyNow(provider, keys),
    forFreeway,
  });
  const picked = shown.find(({ vaultKey }) => vaultKey === value);

  return (
    <div className="space-y-1" data-testid="key-picker">
      <Label htmlFor={id}>{t('keyPicker.label')}</Label>
      <Select
        value={value ?? ADD_KEY}
        readOnly={isBusy}
        onValueChange={(next: string | null, details) => {
          // The closed list also picks by the first letter of a name. Nobody may link a
          // key, maybe a billed one, without having seen the list.
          if (details.reason !== 'item-press') {
            details.cancel();
            return;
          }
          if (next === ADD_KEY) {
            setUnmarked(undefined);
            onAddKey();
          }
          const key = shown.find(({ vaultKey }) => vaultKey === next);
          if (key) pick(key);
        }}
      >
        <SelectTrigger
          ref={trigger}
          id={id}
          className="w-full max-w-sm"
          aria-describedby={help ? `${id}-help` : undefined}
          data-testid="key-picker-trigger"
        >
          <SelectValue>
            {() =>
              picked ? (
                <KeyLabel keyShown={picked} />
              ) : (
                <span className="truncate">{t('keyPicker.addNew')}</span>
              )
            }
          </SelectValue>
        </SelectTrigger>
        {/* As wide as its longest line, also if the card is narrow. */}
        <SelectContent className="w-max min-w-(--anchor-width) max-w-[24rem]">
          {shown.map((key) => (
            <SelectItem key={key.vaultKey} value={key.vaultKey} label={key.label}>
              <KeyLabel keyShown={key} />
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={ADD_KEY} data-testid="key-picker-add">
            <Plus aria-hidden="true" />
            {t('keyPicker.addNew')}
          </SelectItem>
        </SelectContent>
      </Select>
      {help && (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {help}
        </p>
      )}
      {unmarked && (
        <div
          className="space-y-2 rounded-md border bg-muted/30 px-3 py-2 text-sm"
          data-testid="key-picker-needs-mark"
        >
          <p role="status">{t('vault:tier.beforeInstance', { key: unmarked.label })}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="h-auto min-h-7 max-w-full shrink py-1 whitespace-normal"
              onClick={() => {
                onLeave?.(unmarked.vaultKey);
                openKey(unmarked.vaultKey, true);
              }}
            >
              {t('vault:goToVault')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setUnmarked(undefined);
                trigger.current?.focus();
              }}
            >
              {t('vault:cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
