import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { cn } from '@/lib/utils';
import { leaveFor, somethingWouldBeLost } from '../../hooks/use-ask-before-leaving.js';
import { toast } from '../../lib/toast.js';
import { problemOf } from '../../lib/share-api.js';
import { closeSharedProject, useSharedProject } from '../../stores/shared-project-store.js';
import { useUiSettings } from '../../stores/ui-settings-store.js';
import { allProjectsPath, SharedFacts } from './SharedFrame.js';

const SOON_MS = 3 * 24 * 60 * 60_000;
const isSoon = (date: string): boolean => Date.parse(date) - Date.now() < SOON_MS;

/** On top of the app in a shared project: whose it is, what it is for, the way out. */
export function SharedProjectBar() {
  const { t } = useTranslation('shared');
  const shared = useSharedProject((s) => s.shared);
  const language = useUiSettings((s) => s.language);
  const [isAsking, setIsAsking] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  if (!shared) return null;
  const endsSoon = isSoon(shared.endsAt);

  const close = async (): Promise<void> => {
    setIsAsking(false);
    setIsClosing(true);
    try {
      await closeSharedProject();
      leaveFor(allProjectsPath(language));
    } catch (err) {
      setIsClosing(false);
      toast.error(t(problemOf(err)));
    }
  };
  return (
    <div
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-x-2 border-b border-border px-3 py-0.5 text-xs',
        endsSoon ? 'bg-amber-500/15 font-medium' : 'bg-muted/50 text-muted-foreground',
      )}
      data-testid="shared-project-bar"
      data-ends-soon={endsSoon}
    >
      <p className="mr-auto">
        <SharedFacts owner={shared.owner} endsAt={shared.endsAt} /> · {t('bar.byHand')}
      </p>
      {shared.signedIn && (
        <a
          href={`/login?continue=1&lang=${language}`}
          className={buttonVariants({ variant: 'ghost', size: 'xs' })}
        >
          {t('bar.toAccount')}
        </a>
      )}
      <Button
        variant="ghost"
        size="xs"
        disabled={isClosing}
        // The browser would only ask once the session is over, and staying would then
        // need the passphrase.
        onClick={() => (somethingWouldBeLost() ? setIsAsking(true) : void close())}
        data-testid="shared-close"
      >
        {t('bar.close')}
      </Button>
      <ConfirmSheet
        open={isAsking}
        onOpenChange={setIsAsking}
        title={t('bar.unsavedTitle')}
        description={t('bar.unsavedBody')}
        confirmLabel={t('bar.close')}
        cancelLabel={t('saved.cancel')}
        confirmTestId="shared-close-confirm"
        onConfirm={() => void close()}
      />
    </div>
  );
}
