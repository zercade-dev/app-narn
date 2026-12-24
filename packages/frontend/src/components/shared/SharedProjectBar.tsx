import { useTranslation } from 'react-i18next';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { toast } from '../../lib/toast.js';
import { problemOf } from '../../lib/share-api.js';
import { closeSharedProject, useSharedProject } from '../../stores/shared-project-store.js';
import { useUiSettings } from '../../stores/ui-settings-store.js';
import { allProjectsPath, SharedFacts } from './SharedFrame.js';

const SOON_MS = 3 * 24 * 60 * 60_000;
const isSoon = (date: string): boolean => Date.parse(date) - Date.now() < SOON_MS;

/** On top of the app in a shared project: whose it is, how long it lasts, the way out. */
export function SharedProjectBar() {
  const { t } = useTranslation('shared');
  const shared = useSharedProject((s) => s.shared);
  const language = useUiSettings((s) => s.language);
  if (!shared) return null;
  const endsSoon = isSoon(shared.endsAt);
  const close = () =>
    closeSharedProject().then(
      () => globalThis.location.assign(allProjectsPath(language)),
      (err: unknown) => toast.error(t(problemOf(err))),
    );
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
        <SharedFacts owner={shared.owner} endsAt={shared.endsAt} />
      </p>
      {shared.signedIn && (
        <a href={`/?lang=${language}`} className={buttonVariants({ variant: 'ghost', size: 'xs' })}>
          {t('bar.toAccount')}
        </a>
      )}
      <Button variant="ghost" size="xs" onClick={() => void close()} data-testid="shared-close">
        {t('bar.close')}
      </Button>
    </div>
  );
}
