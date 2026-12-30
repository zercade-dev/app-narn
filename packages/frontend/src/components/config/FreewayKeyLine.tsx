import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  freewayProviderName,
  leftOutReason,
  openKey,
  type FreewayStatusProvider,
} from '../../lib/freeway-left-out.js';

/** A button of one row. Every row has the same ones, so a screen reader hears the provider too. */
function LineButton({
  testId,
  label,
  name,
  disabled = false,
  onPress,
}: Readonly<{
  testId: string;
  label: string;
  name: string;
  disabled?: boolean;
  onPress: (trigger: HTMLButtonElement) => void;
}>): React.JSX.Element {
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`${label} — ${name}`}
      disabled={disabled}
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
  cloud,
  retrying,
  enabling = false,
  onEnable,
  onRetry,
  onAddInstance,
  children,
}: Readonly<{
  provider: FreewayStatusProvider;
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
  const name = freewayProviderName(providerKey);
  // The choice next to it says "Disabled" already, and nothing else matters then.
  const key = provider.disabled ? undefined : provider.key;
  const leftOut = provider.disabled ? undefined : provider.leftOut;
  const reason = leftOutReason(t, provider);
  const asksTier = !provider.disabled && provider.needsMark;

  const via =
    leftOut !== undefined || chosenId !== undefined || provider.disabled
      ? undefined
      : pickedModuleId === moduleId
        ? // A provider that can't have instances always goes by its own id.
          onAddInstance && t('freeway.viaLegacyBase', { module: moduleId })
        : pickedModuleId !== undefined && pickedModuleId !== `${moduleId}:default`
          ? t('freeway.viaInstance', { instance: pickedModuleId })
          : undefined;

  return (
    <li
      className="space-y-2 rounded-md border px-3 py-2"
      data-testid={`freeway-provider-row-${providerKey}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">{name}</span>
          {key && (
            <span
              className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
              data-testid={`freeway-key-${providerKey}`}
            >
              <span className="min-w-0 wrap-anywhere">
                {key.name ?? t(key.source === 'own' ? 'freeway.ownKey' : 'freeway.globalKey')}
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
          {children}
          {(leftOut === 'no-key' || leftOut === 'instance-no-key') && (
            <LineButton
              testId={`freeway-add-key-${providerKey}`}
              label={t('freeway.addKey')}
              name={name}
              onPress={() => openKey(keyName, cloud)}
            />
          )}
          {(leftOut === 'off' || leftOut === 'instance-off') && pickedModuleId !== undefined && (
            <LineButton
              testId={`freeway-enable-module-${providerKey}`}
              label={t('freeway.enableModuleButton')}
              name={name}
              disabled={enabling}
              onPress={() => onEnable(pickedModuleId)}
            />
          )}
          {(leftOut === 'billed' || asksTier) && (
            <LineButton
              testId={`freeway-open-vault-${providerKey}`}
              label={t('freeway.openVault')}
              name={name}
              onPress={() => openKey(keyName, cloud, { showSaved: true })}
            />
          )}
          {leftOut === 'billed' && onAddInstance && (
            <LineButton
              testId={`freeway-add-instance-${providerKey}`}
              label={t('instances.addButton')}
              name={name}
              onPress={(trigger) => onAddInstance(moduleId, trigger)}
            />
          )}
          {leftOut === 'rejected' && (
            <LineButton
              testId={`freeway-replace-key-${providerKey}`}
              label={t('freeway.replaceKey')}
              name={name}
              onPress={() => openKey(keyName, cloud)}
            />
          )}
          {leftOut === 'rejected' && pickedModuleId !== undefined && (
            <LineButton
              testId={`freeway-credential-retry-${providerKey}`}
              label={t('freeway.credentialRetryButton')}
              name={name}
              disabled={retrying}
              onPress={() => onRetry(pickedModuleId)}
            />
          )}
        </div>
      </div>
      {reason && (
        <p className="text-sm" data-testid={`freeway-left-out-${providerKey}`}>
          {t('freeway.leftOut.line', { reason })}
        </p>
      )}
      {leftOut === 'off' && (
        <p className="text-sm" data-testid={`freeway-off-${providerKey}`}>
          {t('freeway.enableModuleHint')}
        </p>
      )}
      {asksTier && (
        <p className="text-sm" data-testid={`freeway-ask-tier-${providerKey}`}>
          {t('freeway.askTier')}
        </p>
      )}
    </li>
  );
}
