import { useTranslation } from 'react-i18next';
import { FREEWAY_MODULE_ID } from '@zercade-dev/narn-shared';
import type { FreewayStatus } from '../../hooks/use-freeway-usable.js';
import { leftOutReason } from '../../lib/freeway-left-out.js';
import { providerName } from '../../lib/simple-provider.js';

/**
 * Under the choice of a provider: why NARN Freeway, while it is chosen, can't use
 * the key that is there. It goes in the same `space-y-1.5` as the choice.
 */
export function FreewayLeftOutNote({
  moduleId,
  freeway,
}: Readonly<{ moduleId: string; freeway: FreewayStatus }>): React.JSX.Element {
  const { t } = useTranslation('config');
  const leftOut =
    moduleId === FREEWAY_MODULE_ID && freeway.loaded && !freeway.usable
      ? freeway.leftOut
      : undefined;
  const reason = leftOut && leftOutReason(t, leftOut);
  return (
    // Always there, since a screen reader only reads out what changes inside.
    // Empty, it takes no room: the margins around it collapse.
    <div role="status">
      {leftOut && reason && (
        <p className="text-xs text-status-warn" data-testid="freeway-left-out-note">
          {t('config:freeway.leftOut.dialog', {
            provider: providerName(leftOut.moduleId),
            reason,
          })}
        </p>
      )}
    </div>
  );
}
