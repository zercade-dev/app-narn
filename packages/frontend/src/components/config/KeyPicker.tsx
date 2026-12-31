import { useId, type Ref } from 'react';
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
import { isUnmarked, markFirst, savedKeyName } from '../../lib/mark-first.js';
import { mayNeedNoKey } from '../../lib/provider-keys.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { vaultLockedEvent } from '../../lib/vault-events.js';
import { useVaultStore } from '../../stores/vault-store.js';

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
  /** The key that the instance runs on already. It may go on with that one without a mark. */
  inUse?: string;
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
  inUse,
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

  const pick = async ({ vaultKey, isSaved, label }: ListedKey) => {
    if (isSaved && vaultKey !== inUse && isUnmarked(vaultKey)) {
      onNeedsMark?.();
      const leave = onLeave && (() => onLeave(vaultKey));
      if (!(await markFirst(vaultKey, { modules, onLeave: leave, goesOn: !!leave }))) return;
      // It can have got another name there.
      return onChange(vaultKey, savedKeyName(vaultKey, modules));
    }
    onChange(vaultKey, label);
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
          if (next === ADD_KEY) onAddKey();
          const key = shown.find(({ vaultKey }) => vaultKey === next);
          if (key) void pick(key);
        }}
      >
        <SelectTrigger
          ref={triggerRef}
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
    </div>
  );
}
