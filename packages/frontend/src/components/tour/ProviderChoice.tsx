import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useLinkedKeys } from '../../hooks/use-linked-keys.js';
import {
  chooseProvider,
  effectiveProviderOf,
  routingGroupsOf,
  type ProviderChoiceResult,
  type ProviderTarget,
} from '../../lib/provider-choice.js';
import {
  isBilledKey,
  isFreeKeyProvider,
  ownProviderChoices,
  providerKeyUrl,
  providerName,
  runningKey,
} from '../../lib/simple-provider.js';
import { getErrorMessage } from '../../lib/utils.js';
import { toast } from '@/lib/toast';
import { useVaultStore } from '../../stores/vault-store.js';
import { accessFor, useProjectStore } from '../../stores/project-store.js';

interface ProviderChoiceProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cloud offers key-only providers; GitHub Copilot is local-only. */
  cloud: boolean;
  /**
   * The choice was written (`chooseProvider`). `vaultKey` is the key the
   * provider reads, so the caller can ask for it when `result` is `needs-key`.
   */
  onChosen: (choice: {
    base: string;
    vaultKey: string | undefined;
    result: ProviderChoiceResult;
  }) => void;
  /**
   * A provider with a free tier was picked: the caller asks for its key and
   * NARN Freeway translates with it, instead of the provider alone. Not called if
   * its saved key is billed: Freeway doesn't use that one, so it is a choice like
   * any other paid provider.
   */
  onFreeTier?: (base: string) => void;
}

/**
 * The guide's "Use my own provider": the providers a key alone is enough for.
 * A thin wrapper over `chooseProvider`, the same write the project's provider
 * card makes, applied to the active project when it is the person's own.
 */
export function ProviderChoice({
  open,
  onOpenChange,
  cloud,
  onChosen,
  onFreeTier,
}: ProviderChoiceProps) {
  const { t } = useTranslation('guide-tour');
  const { t: tConfig } = useTranslation('config');
  const [busy, setBusy] = useState(false);
  // The active project, when it is the person's own to change.
  const ownedProjectId = useProjectStore((s) => {
    const project = s.projects.find((p) => p.id === s.activeProjectId);
    return project && accessFor(s, project.id).role === 'owner' ? project.id : null;
  });
  const target: ProviderTarget | null =
    ownedProjectId === null ? null : { kind: 'project', projectId: ownedProjectId };
  // Routing built in Advanced is never overwritten.
  const routingKept = useProjectStore((s) => {
    const project = s.projects.find((p) => p.id === s.activeProjectId);
    if (!project) return false;
    const groups = routingGroupsOf(
      project.routingRules,
      project.routingRuleGroups,
      project.activeRoutingRuleGroupId,
    );
    return effectiveProviderOf(groups).kind === 'custom';
  });

  const keys = useVaultStore((s) => s.keys);
  const keyInfo = useVaultStore((s) => s.keyInfo);
  const linkedKeys = useLinkedKeys();
  const keyOf = (base: string) => runningKey(base, linkedKeys, keys);
  const hasBilledKey = (base: string) => {
    const key = keyOf(base);
    return key !== undefined && keys.includes(key) && isBilledKey(key, keyInfo);
  };

  const choose = (base: string) => {
    if (onFreeTier && isFreeKeyProvider(base) && !hasBilledKey(base)) {
      onFreeTier(base);
      return;
    }
    setBusy(true);
    void chooseProvider(base, target)
      .then((result) => onChosen({ base, vaultKey: keyOf(base), result }))
      .catch((err: unknown) =>
        toast.error(
          t('providerChoice.failed', {
            provider: providerName(base),
            message: getErrorMessage(err),
          }),
        ),
      )
      .finally(() => setBusy(false));
  };

  const choices = ownProviderChoices(cloud);
  const paid = choices.filter((base) => !isFreeKeyProvider(base));
  const free = choices.filter((base) => isFreeKeyProvider(base));
  // Select the provider (a key is already at hand), or make a key on its site first.
  const button = (base: string) => (
    <li key={base} className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        className="min-w-0 flex-1 justify-start"
        data-testid={`provider-choice-${base}`}
        // Whether a key is billed isn't known before, and the click depends on it.
        disabled={busy || linkedKeys === undefined}
        aria-describedby={hasBilledKey(base) ? `provider-choice-cost-${base}` : undefined}
        onClick={() => choose(base)}
      >
        {providerName(base)}
      </Button>
      <a
        href={providerKeyUrl(base)}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'shrink-0')}
        data-testid={`provider-choice-get-key-${base}`}
        aria-label={t('providerChoice.getKeyAria', { provider: providerName(base) })}
      >
        {t('providerChoice.getKey')}
        <ExternalLink className="size-3.5" aria-hidden="true" />
      </a>
      {hasBilledKey(base) && (
        <p
          id={`provider-choice-cost-${base}`}
          className="basis-full text-xs text-status-warn"
          data-testid={`provider-choice-cost-${base}`}
        >
          {tConfig('providerCard.paidNote', { provider: providerName(base) })}
        </p>
      )}
    </li>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent data-testid="provider-choice" data-tour="provider-choice">
        <SheetHeader>
          <SheetTitle>{t('providerChoice.title')}</SheetTitle>
          <SheetDescription>{t('providerChoice.description')}</SheetDescription>
          {routingKept && (
            <p className="text-sm text-muted-foreground" data-testid="provider-choice-routing-kept">
              {t('providerChoice.existingRouting')}
            </p>
          )}
        </SheetHeader>
        <div className="flex flex-col gap-4 overflow-y-auto px-4">
          <div className="flex flex-col gap-2" data-testid="provider-choice-free">
            <p className="text-sm text-muted-foreground">{t('providerChoice.freeHeading')}</p>
            <ul className="flex flex-col gap-2">{free.map(button)}</ul>
          </div>
          <div className="flex flex-col gap-2" data-testid="provider-choice-paid">
            <p className="text-sm text-muted-foreground">{t('providerChoice.paidHeading')}</p>
            <ul className="flex flex-col gap-2">{paid.map(button)}</ul>
          </div>
        </div>
        <SheetFooter>
          <Button
            variant="outline"
            data-testid="provider-choice-cancel"
            onClick={() => onOpenChange(false)}
          >
            {t('providerChoice.cancel')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
