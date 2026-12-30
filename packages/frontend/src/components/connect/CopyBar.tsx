import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cloud } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { useViewStore } from '../../stores/view-store.js';
import { useWebState } from '../../stores/web-connection-store.js';
import { ConflictsDialog } from './ConflictsDialog.js';
import { copyStatus } from './copy-status.js';

const LOOK_EVERY_MS = 5_000;

function Bar({ projectId }: { readonly projectId: string }) {
  const { t } = useTranslation('connect');
  const setView = useViewStore((s) => s.setView);
  const state = useWebState({ ask: false, everyMs: LOOK_EVERY_MS });
  const [showsConflicts, setShowsConflicts] = useState(false);
  const copy = state?.copies.find((one) => one.projectId === projectId);
  const refreshProjects = useProjectStore((s) => s.refreshProjects);
  const syncedAt = copy?.syncedAt;
  useEffect(() => {
    if (syncedAt === undefined) return;
    // A sync can change the project, and which languages the person may write.
    void refreshProjects(true);
    // Nobody should type over a text that somebody else has just replaced. Without an
    // answer, the next look brings the rows.
    useStringStore
      .getState()
      .refreshChangedEntries(projectId)
      .catch(() => {});
  }, [syncedAt, refreshProjects, projectId]);
  if (!copy) return null;
  const { problem, conflicts, link } = copy;
  const canApprove = state?.connection?.key.permissions.includes('review') ?? true;
  const needsKey = problem === 'not-connected' || problem === 'key-refused';
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-x-2 border-b border-border bg-muted/50 px-3 py-0.5 text-xs text-muted-foreground"
      data-testid="copy-bar"
    >
      <p className="mr-auto">
        <Cloud className="mr-1.5 inline size-3.5 align-text-bottom" aria-hidden />
        {t('webCopy.about')}
        {!canApprove && ` ${t('webCopy.cannotApprove')}`}
      </p>
      <p
        role="status"
        className={cn(problem && 'font-medium text-foreground')}
        data-testid="copy-status"
      >
        {copyStatus(copy, t)}
      </p>
      {needsKey && (
        <Button
          variant="outline"
          size="xs"
          onClick={() => setView('connect')}
          data-testid="copy-connect"
        >
          {t('webCopy.connect')}
        </Button>
      )}
      {conflicts > 0 && (
        <Button size="xs" onClick={() => setShowsConflicts(true)} data-testid="copy-conflicts">
          {t('conflicts.open', { count: conflicts })}
        </Button>
      )}
      <a
        href={link}
        target="_blank"
        rel="noreferrer"
        className={buttonVariants({ variant: 'ghost', size: 'xs' })}
        data-testid="copy-open-web"
      >
        {t('webCopy.openInWeb')}
      </a>
      {showsConflicts && (
        <ConflictsDialog projectId={projectId} onClose={() => setShowsConflicts(false)} />
      )}
    </div>
  );
}

/** On top of a project that is a copy: what that means, and whether the two are in sync. */
export function CopyBar() {
  const projectId = useProjectStore((s) => s.activeProjectId);
  const isCopy = useProjectStore((s) => accessFor(s, s.activeProjectId).isCopy ?? false);
  const isOpen = useViewStore((s) => s.view === 'project');
  return projectId && isCopy && isOpen ? <Bar key={projectId} projectId={projectId} /> : null;
}
