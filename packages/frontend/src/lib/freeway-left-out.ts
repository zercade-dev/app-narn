/**
 * What the app says about a provider that NARN Freeway leaves out, and the way
 * to the key behind it. The server decides whether it does, see
 * `FreewayStatusProvider`.
 */
import type { TFunction } from 'i18next';
import type { FreewayStatusProvider } from '@zercade-dev/narn-shared';
import { goToVaultSetup } from './auth-redirect.js';
import { providerName } from './simple-provider.js';
import { vaultEditorOpenEvent, type VaultEditorOpenDetail } from './vault-events.js';

export type { FreewayStatusProvider };

/** The clause after "Left out:", or undefined where the panel shows a plain state (`no-key`, `locked`, `off`). */
export function leftOutReason(t: TFunction, provider: FreewayStatusProvider): string | undefined {
  if (provider.disabled) return undefined;
  const name = providerName(provider.providerKey);
  switch (provider.leftOut) {
    case 'instance-no-key':
      return t('config:freeway.leftOut.instanceNoKey');
    case 'instance-off':
      return t('config:freeway.leftOut.instanceOff');
    case 'instance-gone':
      return t('config:freeway.leftOut.instanceGone');
    case 'own-key-elsewhere':
      return t('config:freeway.leftOut.ownKeyElsewhere');
    case 'billed':
      return provider.freeKeySuffix
        ? t('config:freeway.leftOut.billedSuffix', {
            provider: name,
            suffix: provider.freeKeySuffix,
          })
        : t('config:freeway.leftOut.billed');
    case 'rejected':
      return t('config:freeway.leftOut.rejected', { provider: name });
    default:
      return undefined;
  }
}

/**
 * Opens the vault page or the vault dialog at this key. The dialog then waits
 * for a new key, except with `showSaved`, for somebody who comes to see the mark
 * of a saved one. The page always shows both. `guided` keeps the guided first
 * run going there. The rest is for the dialog alone: nobody comes back from the page.
 */
export function openKey(
  keyName: string | undefined,
  cloud: boolean,
  { guided, ...how }: { guided?: boolean } & Omit<VaultEditorOpenDetail, 'focusKey'> = {},
): void {
  if (!cloud) {
    globalThis.dispatchEvent(vaultEditorOpenEvent({ focusKey: keyName, ...how }));
  } else if (keyName === undefined) {
    goToVaultSetup({ stay: true });
  } else {
    goToVaultSetup({ guided, key: keyName });
  }
}
