import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { WebCopyState } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { readWebState, releaseCopy } from '../../lib/web-connection.js';
import { useProjectStore } from '../../stores/project-store.js';
import { useWebConnection } from '../../stores/web-connection-store.js';
import { useWebRequest } from './use-web-request.js';

interface StopSyncSheetProps {
  readonly copy: WebCopyState;
  readonly name: string;
  readonly onClose: () => void;
}

/** Asks what becomes of a copy that is no longer synced. */
export function StopSyncSheet({ copy, name, onClose }: StopSyncSheetProps) {
  const { t } = useTranslation('connect');
  const loadProjects = useProjectStore((s) => s.fetchProjects);
  const forgetProject = useProjectStore((s) => s.forgetProject);
  const load = useWebConnection((s) => s.load);
  const show = useWebConnection((s) => s.show);
  const { send, isBusy, problem } = useWebRequest();
  const { projectId, unsent, conflicts } = copy;

  // What is shown can be from before an agent's last save.
  useEffect(() => void load(), [load]);

  /** Whether more would be lost than the warnings say. They change then, and nothing else happens. */
  const wouldLoseMore = async (keep: boolean): Promise<boolean> => {
    const state = await readWebState(false);
    show(state);
    const now = state.copies.find((c) => c.projectId === projectId);
    return !!now && ((!keep && now.unsent > unsent) || now.conflicts > conflicts);
  };

  const stop = async (keep: boolean): Promise<void> => {
    let isDone = false;
    await send(async () => {
      if (await wouldLoseMore(keep)) return;
      await releaseCopy(projectId, { keep });
      isDone = true;
    });
    await load();
    if (isDone && !keep) forgetProject(projectId);
    void loadProjects();
    if (isDone) onClose();
  };

  return (
    <Sheet open onOpenChange={onClose}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t('stop.title', { name })}</SheetTitle>
          <SheetDescription>{t('stop.body')}</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4">
          {unsent > 0 && (
            <p role="alert" className="font-medium" data-testid="stop-sync-unsent">
              {t('stop.unsent', { count: unsent })}
            </p>
          )}
          {conflicts > 0 && (
            <p role="alert" className="font-medium" data-testid="stop-sync-conflicts">
              {t('stop.conflicts', { count: conflicts })}
            </p>
          )}
          {problem && (
            <p role="alert" className="text-destructive">
              {problem}
            </p>
          )}
        </div>
        <SheetFooter className="mt-4 flex gap-2">
          <Button variant="outline" onClick={onClose} data-testid="stop-sync-cancel">
            {t('common:cancel')}
          </Button>
          <Button
            variant="outline"
            disabled={isBusy}
            onClick={() => void stop(true)}
            data-testid="stop-sync-keep"
          >
            {t('stop.keep')}
          </Button>
          <Button
            variant="destructive"
            disabled={isBusy}
            onClick={() => void stop(false)}
            data-testid="stop-sync-delete"
          >
            {t('stop.delete')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
