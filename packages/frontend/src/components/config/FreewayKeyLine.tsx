import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useFocusLost } from '../../hooks/use-focus-lost.js';
import { leftOutReason, openKey, type FreewayStatusProvider } from '../../lib/freeway-left-out.js';
import { keysOf, namesOf } from '../../lib/key-names.js';
import { providerKeyFor, providerName } from '../../lib/provider-keys.js';
import { useVaultStore } from '../../stores/vault-store.js';

/** A button of one row. Every row has the same ones, so a screen reader hears the provider too. */
function LineButton({
  testId,
  label,
  name,
  disabled = false,
  onPress,
  onFocusLost,
}: Readonly<{
  testId: string;
  label: string;
  name: string;
  disabled?: boolean;
  onPress: (trigger: HTMLButtonElement) => void;
  /** The button goes away while the keyboard is on it. */
  onFocusLost: () => void;
}>): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusLost(ref, onFocusLost);
  return (
    <Button
      ref={ref}
      size="sm"
      variant="outline"
      aria-label={`${label} — ${name}`}
      disabled={disabled}
      // A browser takes the focus away from a `:disabled` button. This one keeps it
      // while it waits, so it has to look disabled by itself.
      focusableWhenDisabled
      className={cn(
        disabled &&
          'cursor-not-allowed opacity-50 hover:bg-background hover:text-inherit active:not-aria-[haspopup]:translate-y-0 dark:hover:bg-input/30',
      )}
      onClick={(event) => onPress(event.currentTarget)}
      data-testid={testId}
    >
      {label}
    </Button>
  );
}

/**
 * One provider in the Freeway panel: the key that Freeway uses, or why it leaves
 * the provider out and what helps. `children` is the choice of the instance.
 */
export function FreewayKeyLine({
  provider,
  outdated = false,
  instanceName,
  cloud,
  retrying,
  enabling = false,
  onEnable,
  onRetry,
  onAddInstance,
  children,
}: Readonly<{
  provider: FreewayStatusProvider;
  /** `provider` may be about another choice or an older key, so nothing of it is shown. */
  outdated?: boolean;
  /** What the instance is called that `provider` is about. */
  instanceName?: string;
  /** Keys are looked after on the vault page, not in a dialog. */
  cloud: boolean;
  retrying: boolean;
  enabling?: boolean;
  onEnable: (moduleId: string) => void;
  onRetry: (moduleId: string) => void;
  /** Given where the provider can have instances. */
  onAddInstance?: (moduleId: string, trigger: HTMLButtonElement) => void;
  children?: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation('config');
  const { providerKey, moduleId, chosenId, pickedModuleId, keyName } = provider;
  const name = providerName(providerKey);
  // A provider that is disabled here has nothing else to say, and the choice next
  // to it says that already.
  const isSilent = provider.disabled || outdated;
  const key = isSilent ? undefined : provider.key;
  // Names of saved keys don't depend on the instances, so there is no need for those here.
  const savedKeys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);
  const titleOf = (used: string): string | undefined => {
    const vaultKey = providerKeyFor(moduleId);
    if (vaultKey === undefined) return undefined;
    const known = { id: moduleId, name, vaultKey };
    // The status can be ahead of the vault store.
    const keys = [...new Set([...savedKeys, used])];
    return namesOf(known, keysOf(known, { keys, keyInfo }, [])).get(used);
  };
  const leftOut = isSilent ? undefined : provider.leftOut;
  const reason = isSilent ? undefined : leftOutReason(t, provider);
  const asksTier = !isSilent && provider.needsMark;

  const viaInstance = (): string | undefined => {
    if (isSilent || chosenId !== undefined || pickedModuleId === undefined) return undefined;
    const isProviderItself = pickedModuleId === moduleId;
    const named = t('freeway.viaInstance', { instance: instanceName ?? pickedModuleId });
    switch (leftOut) {
      case undefined:
        // A provider that can't have instances always goes by its own id.
        if (isProviderItself) {
          return onAddInstance && t('freeway.viaLegacyBase', { module: moduleId });
        }
        return pickedModuleId === `${moduleId}:default` ? undefined : named;
      // Somebody has to choose this one, or switches it on with the button.
      case 'own-key-elsewhere':
      case 'off':
        return isProviderItself ? undefined : named;
      default:
        return undefined;
    }
  };
  const via = viaInstance();

  const choiceRef = useRef<HTMLDivElement>(null);
  const isFocusLost = useRef(false);
  const noteFocusLost = () => {
    isFocusLost.current = true;
  };
  // What is done makes its button go away. The dropdown of the row stays.
  useLayoutEffect(() => {
    if (!isFocusLost.current) return;
    isFocusLost.current = false;
    choiceRef.current?.querySelector('button')?.focus();
  });

  return (
    <li className="rounded-md border px-3 py-2" data-testid={`freeway-provider-row-${providerKey}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">{name}</span>
          {key && (
            <span
              className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
              data-testid={`freeway-key-${providerKey}`}
            >
              <span className="min-w-0 wrap-anywhere">
                {key.name ?? (keyName && titleOf(keyName))}
              </span>
              {key.tier && (
                <Badge variant={key.tier === 'free' ? 'secondary' : 'outline'}>
                  {t(key.tier === 'free' ? 'freeway.tierFree' : 'freeway.tierBilled')}
                </Badge>
              )}
            </span>
          )}
          {(leftOut === 'no-key' || leftOut === 'locked') && (
            <Badge variant="outline" data-testid={`freeway-key-status-${providerKey}`}>
              {t('freeway.keyMissing')}
            </Badge>
          )}
          {via && (
            <span
              className="text-xs text-muted-foreground"
              data-testid={`freeway-via-${providerKey}`}
            >
              {via}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div ref={choiceRef} className="contents">
            {children}
          </div>
          {(leftOut === 'no-key' || leftOut === 'instance-no-key') && (
            <LineButton
              testId={`freeway-add-key-${providerKey}`}
              label={t('freeway.addKey')}
              name={name}
              onFocusLost={noteFocusLost}
              onPress={() => openKey(keyName, cloud)}
            />
          )}
          {(leftOut === 'off' || leftOut === 'instance-off') && pickedModuleId !== undefined && (
            <LineButton
              testId={`freeway-enable-module-${providerKey}`}
              label={t('freeway.enableModuleButton')}
              name={name}
              onFocusLost={noteFocusLost}
              disabled={enabling}
              onPress={() => onEnable(pickedModuleId)}
            />
          )}
          {(leftOut === 'billed' || asksTier) && (
            <LineButton
              testId={`freeway-open-vault-${providerKey}`}
              label={t('freeway.openVault')}
              name={name}
              onFocusLost={noteFocusLost}
              onPress={() => openKey(keyName, cloud, { showSaved: true })}
            />
          )}
          {leftOut === 'billed' && onAddInstance && (
            <LineButton
              testId={`freeway-add-instance-${providerKey}`}
              label={t('instances.addButton')}
              name={name}
              onFocusLost={noteFocusLost}
              onPress={(trigger) => onAddInstance(moduleId, trigger)}
            />
          )}
          {leftOut === 'rejected' && (
            <LineButton
              testId={`freeway-replace-key-${providerKey}`}
              label={t('freeway.replaceKey')}
              name={name}
              onFocusLost={noteFocusLost}
              onPress={() => openKey(keyName, cloud)}
            />
          )}
          {leftOut === 'rejected' && pickedModuleId !== undefined && (
            <LineButton
              testId={`freeway-credential-retry-${providerKey}`}
              label={t('freeway.credentialRetryButton')}
              name={name}
              onFocusLost={noteFocusLost}
              disabled={retrying}
              onPress={() => onRetry(pickedModuleId)}
            />
          )}
        </div>
      </div>
      {/* Always there, because a screen reader only reads out what changes in a place it knows. */}
      <div role="status" className="text-sm">
        {reason && (
          <p className="mt-2" data-testid={`freeway-left-out-${providerKey}`}>
            {t('freeway.leftOut.line', { reason })}
          </p>
        )}
        {leftOut === 'off' && (
          <p className="mt-2" data-testid={`freeway-off-${providerKey}`}>
            {t('freeway.enableModuleHint')}
          </p>
        )}
        {asksTier && (
          <p className="mt-2" data-testid={`freeway-ask-tier-${providerKey}`}>
            {t('freeway.askTier')}
          </p>
        )}
      </div>
    </li>
  );
}
