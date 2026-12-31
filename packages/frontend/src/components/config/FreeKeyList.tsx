import { startsUnmarked } from '../../lib/mark-first.js';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useFocusLost } from '../../hooks/use-focus-lost.js';
import type { FreewayStatus } from '../../hooks/use-freeway-usable.js';
import { useLinkedKeys } from '../../hooks/use-linked-keys.js';
import { providersWithKeys } from '../../hooks/use-provider-setup.js';
import { leftOutReason, openKey, type FreewayStatusProvider } from '../../lib/freeway-left-out.js';
import { navigateOrOffer } from '../../lib/mode-gating.js';
import {
  FREE_KEY_PROVIDERS,
  freewayKey,
  isBilledKey,
  providerInstanceId,
  providerName,
  usableFreeKeys,
} from '../../lib/simple-provider.js';
import { useGuideStore } from '../../stores/guide-store.js';
import { useModuleNamesStore } from '../../stores/module-names-store.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { useViewStore } from '../../stores/view-store.js';

/** Only the Freeway panel, in Advanced, has the choice of an instance and its switches. */
const FIXED_IN_ADVANCED: ReadonlySet<FreewayStatusProvider['leftOut']> = new Set([
  'own-key-elsewhere',
  'instance-gone',
  'instance-off',
  'instance-no-key',
] as const);

function RowButton({
  label,
  name,
  onPress,
  onFocusLost,
}: Readonly<{ label: string; name: string; onPress: () => void; onFocusLost: () => void }>) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusLost(ref, onFocusLost);
  return (
    <Button
      ref={ref}
      variant="outline"
      size="xs"
      aria-label={`${label} — ${name}`}
      onClick={onPress}
    >
      {label}
    </Button>
  );
}

/**
 * The providers with free keys on the provider card: a tick for each one that NARN
 * Freeway uses, and why it doesn't use a key that is there. Until the status is
 * known, a saved key gets its tick unless it is marked as billed.
 */
export function FreeKeyList({
  freeway,
  cloud,
  guided,
  onFocusLost,
}: Readonly<{
  freeway: FreewayStatus;
  /** Keys are looked after on the vault page, not in a dialog. */
  cloud: boolean;
  guided: boolean;
  /** A button of the list goes away while the keyboard is on it. */
  onFocusLost: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation('config');
  const unlocked = useVaultStore((s) => s.unlocked);
  const keys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);
  const linkedKeys = useLinkedKeys();
  const freewayChoices = useModuleNamesStore((s) => s.freewayChoices);
  const {
    simpleProvider,
    pendingProviders,
    enabledProviders,
    switchedOffNoticed,
    stayedOff,
    askedForMark,
  } = useGuideStore();

  // Simple mode turns on the module of a new key by itself. Until that is done or has
  // failed the server says that it is off, which would only frighten somebody.
  const isLeftOff = (id: string) => switchedOffNoticed.includes(id) || stayedOff.includes(id);
  const isBeingSetUp = (base: string) => {
    const id = providerInstanceId(base);
    return (
      providersWithKeys(keys, keyInfo, simpleProvider, pendingProviders, linkedKeys).includes(
        base,
      ) &&
      !enabledProviders.includes(id) &&
      !isLeftOff(id)
    );
  };

  // Until it is known what was chosen for Freeway, none of the keys is called a used one.
  const usable = freewayChoices ? usableFreeKeys(keys, keyInfo, linkedKeys, freewayChoices) : [];
  const rows = FREE_KEY_PROVIDERS.map(({ key, base }) => {
    // If the vault was locked on the server without a word here, it knows of no key.
    const isAnswered = freeway.loaded && !freeway.locked;
    const status = isAnswered ? freeway.providers.find((p) => p.moduleId === base) : undefined;
    if (status === undefined) {
      const inUse = freewayKey(base, keys, keyInfo, linkedKeys, freewayChoices);
      const hasKey = unlocked && inUse !== undefined && keys.includes(inUse);
      const billed = inUse !== undefined && isBilledKey(inUse, keyInfo);
      const used = hasKey && usable.some((one) => one.base === base);
      return { key, base, hasKey, used, onlyBilled: billed };
    }
    const hasKey = status.hasAnyKey;
    const reason = hasKey ? leftOutReason(t, status) : undefined;
    let note = reason && t('freeway.leftOut.line', { reason });
    let inAdvanced = reason !== undefined && FIXED_IN_ADVANCED.has(status.leftOut);
    if (hasKey && status.disabled) {
      note = t('freeway.state.freewayDisabled');
      inAdvanced = true;
    } else if (hasKey && status.leftOut === 'off' && !isBeingSetUp(base)) {
      note = t('freeway.enableModuleHint');
      inAdvanced = true;
    }
    // Simple mode turns its module on once somebody has said what kind of key it is. One
    // that somebody turned off stays off, so there the way to Advanced is what helps.
    const id = providerInstanceId(base);
    const waitsForMark =
      !status.disabled &&
      status.leftOut === 'off' &&
      startsUnmarked(base, status.keyName) &&
      (isBeingSetUp(base) || (askedForMark.includes(id) && !isLeftOff(id)));
    if (waitsForMark) inAdvanced = false;
    const asksTier = waitsForMark || (status.needsMark && note === undefined);
    return {
      key,
      base,
      hasKey,
      used: hasKey && !status.disabled && status.leftOut === undefined,
      onlyBilled: status.leftOut === 'billed',
      note: asksTier ? t('freeway.askTier') : note,
      inAdvanced,
      asksTier,
      isRejected: hasKey && !status.disabled && status.leftOut === 'rejected',
      keyName: status.keyName ?? key,
    };
  });
  const hasNoFreeKey = rows.every((row) => !row.used && (!row.hasKey || row.onlyBilled));

  return (
    <>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {rows.map(
          ({ key, base, hasKey, used, note, inAdvanced, asksTier, isRejected, keyName }) => (
            <li
              key={key}
              className={note ? 'w-full' : undefined}
              data-testid={`provider-card-free-key-${key}`}
              data-saved={used}
            >
              <span className="flex items-center gap-1">
                {used ? (
                  <Check className="size-3 text-status-pass" aria-hidden="true" />
                ) : (
                  <X className="size-3 text-muted-foreground" aria-hidden="true" />
                )}
                <span className={used ? undefined : 'text-muted-foreground'}>
                  {providerName(base)}
                </span>
                <span className="sr-only">
                  {hasKey ? t('providerCard.keySaved') : t('providerCard.noKey')}
                </span>
              </span>
              {/* Always there, since a screen reader only reads out what changes inside. */}
              <div
                role="status"
                className={cn('pl-4', asksTier ? 'text-muted-foreground' : 'text-status-warn')}
              >
                {note && <p>{note}</p>}
              </div>
              {inAdvanced && (
                <div className="mt-1 pl-4">
                  <RowButton
                    label={t('providerCard.openAdvanced')}
                    name={providerName(base)}
                    onFocusLost={onFocusLost}
                    onPress={() =>
                      navigateOrOffer({ kind: 'view', view: 'global-config' }, () =>
                        useViewStore.getState().openFreeway('global-config'),
                      )
                    }
                  />
                </div>
              )}
              {asksTier && (
                <div className="mt-1 pl-4">
                  <RowButton
                    label={t('freeway.openVault')}
                    name={providerName(base)}
                    onFocusLost={onFocusLost}
                    onPress={() => openKey(keyName, cloud, { guided, showSaved: true })}
                  />
                </div>
              )}
              {isRejected && (
                <div className="mt-1 pl-4">
                  <RowButton
                    label={t('freeway.replaceKey')}
                    name={providerName(base)}
                    onFocusLost={onFocusLost}
                    onPress={() => openKey(keyName, cloud, { guided })}
                  />
                </div>
              )}
            </li>
          ),
        )}
      </ul>
      <div role="status">
        {hasNoFreeKey && <p className="text-xs text-status-warn">{t('providerCard.noFreeKey')}</p>}
      </div>
    </>
  );
}
